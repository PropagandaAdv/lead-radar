import type { Db } from './db';
import type { IpCompanyProvider, IpResolution } from './providers/types';
import { env } from './env';

const CACHE_DAYS = 30;
const STALE_LOCK_MINUTES = 5;

interface JobRow { id: number; type: string; payload: { visitId?: string }; attempts: number; max_attempts: number }
interface VisitRow {
  id: string; status: string; ip_hmac: string | null; ip_plain: string | null; is_bot: boolean;
  excluded_ips: string[];
}

export interface WorkerSummary { claimed: number; done: number; retried: number; failed: number; maintenance: Record<string, number> }

function statusFor(r: IpResolution): 'identified' | 'operator' | 'unknown' {
  // Un'azienda esiste solo con verdict "company" E un nome. Operatori e reti mobili non diventano mai aziende.
  if (r.verdict === 'company' && r.companyName) return 'identified';
  if (r.verdict === 'isp' || r.verdict === 'mobile' || r.verdict === 'hosting' || r.verdict === 'vpn') return 'operator';
  return 'unknown';
}

async function applyResolution(db: Db, visitId: string, provider: string, r: IpResolution) {
  const status = statusFor(r);
  const isCompany = status === 'identified';
  await db.query(
    `update visits set ip_plain = null, ip_plain_expires_at = null, status = $2, verdict = $3,
       company_name = $4, operator_name = $5, company_domain = $6, country = $7, confidence = $8,
       provider = $9, resolved_at = now() where id = $1`,
    [visitId, status, r.verdict, isCompany ? r.companyName : null, isCompany ? null : r.operatorName, isCompany ? r.domain : null, r.country, r.confidence, provider],
  );
}

async function clearIp(db: Db, visitId: string, status: string, reason: string) {
  await db.query(
    `update visits set ip_plain = null, ip_plain_expires_at = null, status = $2, skip_reason = $3 where id = $1`,
    [visitId, status, reason],
  );
}

async function monthlySpend(db: Db, provider: string): Promise<number> {
  const r = await db.query<{ s: string }>(
    `select coalesce(sum(cost_usd),0)::text as s from provider_usage
     where provider = $1 and called_at >= date_trunc('month', now() at time zone 'utc')`,
    [provider],
  );
  return Number(r.rows[0]?.s ?? 0);
}

async function identify(db: Db, provider: IpCompanyProvider, visitId: string): Promise<void> {
  const v = (
    await db.query<VisitRow>(
      `select v.id, v.status, v.ip_hmac, v.ip_plain, v.is_bot, s.excluded_ips
       from visits v join sites s on s.id = v.site_id where v.id = $1`,
      [visitId],
    )
  ).rows[0];
  if (!v || v.status !== 'pending') return; // idempotente
  if (v.is_bot) return clearIp(db, v.id, 'skipped', 'bot');
  if (!v.ip_plain || !v.ip_hmac) return clearIp(db, v.id, 'skipped', 'no_ip');
  if (v.excluded_ips.includes(v.ip_plain)) return clearIp(db, v.id, 'skipped', 'excluded_ip');

  const cached = (
    await db.query<{ verdict: IpResolution['verdict']; company_name: string | null; operator_name: string | null; domain: string | null; country: string | null; confidence: number | null; raw: unknown }>(
      `select verdict, company_name, operator_name, domain, country, confidence, raw from ip_resolutions
       where ip_hmac = $1 and provider = $2 and expires_at > now()`,
      [v.ip_hmac, provider.name],
    )
  ).rows[0];
  if (cached) {
    await applyResolution(db, v.id, provider.name, {
      verdict: cached.verdict, companyName: cached.company_name, operatorName: cached.operator_name,
      domain: cached.domain, country: cached.country, confidence: cached.confidence, raw: cached.raw,
    });
    return;
  }

  // Tetto di spesa: la raccolta continua, l'arricchimento si ferma.
  if ((await monthlySpend(db, provider.name)) >= env.monthlySpendCapUsd) {
    return clearIp(db, v.id, 'budget_stopped', 'monthly_cap');
  }

  const result = await provider.resolve(v.ip_plain); // se lancia, il job viene ritentato
  const cost = provider.costOf(result);
  await db.query('insert into provider_usage (provider, found, cost_usd) values ($1,$2,$3)', [provider.name, result.verdict === 'company', cost]);
  await db.query(
    `insert into ip_resolutions (ip_hmac, provider, verdict, company_name, operator_name, domain, country, confidence, raw, expires_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9, now() + make_interval(days => $10))
     on conflict (ip_hmac) do update set provider = excluded.provider, verdict = excluded.verdict,
       company_name = excluded.company_name, operator_name = excluded.operator_name, domain = excluded.domain,
       country = excluded.country, confidence = excluded.confidence, raw = excluded.raw,
       fetched_at = now(), expires_at = excluded.expires_at`,
    [v.ip_hmac, provider.name, result.verdict, result.companyName, result.operatorName, result.domain, result.country, result.confidence, JSON.stringify(result.raw), CACHE_DAYS],
  );
  await applyResolution(db, v.id, provider.name, result);
}

export async function maintenance(db: Db): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  // IP in chiaro: mai oltre 24 ore. Le visite ancora in attesa diventano "failed", ma non spariscono.
  const expired = await db.query(
    `update visits set ip_plain = null, ip_plain_expires_at = null,
       status = case when status = 'pending' then 'failed' else status end,
       skip_reason = case when status = 'pending' then 'ip_expired' else skip_reason end
     where ip_plain is not null and ip_plain_expires_at < now() returning id`,
  );
  out.ip_plain_cleared = expired.rows.length;
  const old = await db.query(
    `delete from visits v using sites s where v.site_id = s.id
       and v.started_at < now() - make_interval(days => s.retention_days) returning v.id`,
  );
  out.visits_deleted = old.rows.length;
  out.cache_deleted = (await db.query('delete from ip_resolutions where expires_at < now() returning ip_hmac')).rows.length;
  out.jobs_deleted = (await db.query(`delete from jobs where status in ('done','failed') and created_at < now() - interval '7 days' returning id`)).rows.length;
  return out;
}

export async function runWorker(db: Db, provider: IpCompanyProvider, limit = 25): Promise<WorkerSummary> {
  const summary: WorkerSummary = { claimed: 0, done: 0, retried: 0, failed: 0, maintenance: {} };
  // I lavori bloccati da un worker morto tornano in coda.
  await db.query(
    `update jobs set status = 'queued' where status = 'running' and locked_at < now() - make_interval(mins => $1)`,
    [STALE_LOCK_MINUTES],
  );
  const claimed = await db.query<JobRow>(
    `update jobs set status = 'running', locked_at = now(), attempts = attempts + 1
     where id in (select id from jobs where status = 'queued' and run_at <= now() order by run_at limit $1 for update skip locked)
     returning id, type, payload, attempts, max_attempts`,
    [limit],
  );
  summary.claimed = claimed.rows.length;
  for (const job of claimed.rows) {
    try {
      if (job.type === 'identify_visit' && job.payload.visitId) await identify(db, provider, job.payload.visitId);
      await db.query(`update jobs set status = 'done', last_error = null where id = $1`, [job.id]);
      summary.done++;
    } catch (err) {
      const msg = (err instanceof Error ? err.message : 'errore').slice(0, 300); // mai l'IP nei messaggi
      if (job.attempts >= job.max_attempts) {
        await db.query(`update jobs set status = 'failed', last_error = $2 where id = $1`, [job.id, msg]);
        if (job.payload.visitId) await clearIp(db, job.payload.visitId, 'failed', 'provider_error');
        summary.failed++;
      } else {
        // Attesa crescente: 2, 4, 8, 16... minuti.
        await db.query(
          `update jobs set status = 'queued', last_error = $2, run_at = now() + make_interval(mins => $3) where id = $1`,
          [job.id, msg, 2 ** job.attempts],
        );
        summary.retried++;
      }
    }
  }
  summary.maintenance = await maintenance(db);
  return summary;
}
