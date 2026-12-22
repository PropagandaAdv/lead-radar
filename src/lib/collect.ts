import { z } from 'zod';
import type { Db } from './db';
import { hmacIp, isPublicIp } from './ip';
import { isBotUserAgent } from './bots';

export const CollectBody = z.object({
  s: z.string().min(8).max(64),
  v: z.string().min(8).max(64),
  p: z.string().min(1).max(64),
  e: z.enum(['pv', 'hb', 'end']),
  u: z.string().max(2048),
  t: z.string().max(300).optional(),
  r: z.string().max(2048).optional(),
  a: z.number().int().min(0).max(86_400).optional(),
  m: z.record(z.string(), z.string().max(200)).optional(),
});
export type CollectPayload = z.infer<typeof CollectBody>;

export const VISIT_TIMEOUT_MINUTES = 30;

/** Solo il percorso: mai query string né hash. */
export function cleanPath(u: string): string {
  try {
    return new URL(u, 'http://x.invalid').pathname.slice(0, 500) || '/';
  } catch {
    return '/';
  }
}

export function cleanReferrer(r?: string): string | null {
  if (!r) return null;
  try {
    const url = new URL(r);
    return (url.origin + url.pathname).slice(0, 500);
  } catch {
    return null;
  }
}

export function cleanUtm(m?: Record<string, string>): Record<string, string> | null {
  if (!m) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(m)) {
    if (/^utm_(source|medium|campaign|term|content)$/.test(k)) out[k] = v.slice(0, 200);
  }
  return Object.keys(out).length ? out : null;
}

export function originAllowed(domains: string[], origin: string | null): boolean {
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  return domains.some((d) => {
    const dom = d.toLowerCase();
    return host === dom || host.endsWith(`.${dom}`);
  });
}

interface SiteRow {
  id: string;
  domains: string[];
  excluded_ips: string[];
}

export interface CollectInput {
  /** Origin o, in mancanza, origine ricavata dal Referer. */
  origin: string | null;
  ip: string | null;
  userAgent: string | null;
}

export type CollectResult = { status: 204 | 403 | 404 };

export async function handleCollect(db: Db, input: CollectInput, body: CollectPayload): Promise<CollectResult> {
  const site = (await db.query<SiteRow>('select id, domains, excluded_ips from sites where site_key = $1', [body.s])).rows[0];
  if (!site) return { status: 404 };
  if (!originAllowed(site.domains, input.origin)) return { status: 403 };

  // Bot noti e IP interni: nessun dato salvato.
  if (isBotUserAgent(input.userAgent)) return { status: 204 };
  if (input.ip && site.excluded_ips.includes(input.ip)) return { status: 204 };

  const path = cleanPath(body.u);
  let visit = (
    await db.query<{ id: string }>(
      `select id from visits where site_id = $1 and client_vid = $2
         and last_seen_at > now() - make_interval(mins => $3) order by last_seen_at desc limit 1`,
      [site.id, body.v, VISIT_TIMEOUT_MINUTES],
    )
  ).rows[0];

  if (!visit) {
    const publicIp = input.ip && isPublicIp(input.ip) ? input.ip : null;
    const created = await db.query<{ id: string }>(
      `insert into visits (site_id, client_vid, referrer, utm, landing_path, ip_hmac, ip_plain, ip_plain_expires_at, status, skip_reason)
       values ($1,$2,$3,$4,$5,$6,$7, case when $7::text is null then null else now() + interval '24 hours' end, $8, $9)
       returning id`,
      [
        site.id, body.v, cleanReferrer(body.r), JSON.stringify(cleanUtm(body.m)), path,
        input.ip ? hmacIp(input.ip) : null, publicIp,
        publicIp ? 'pending' : 'skipped', publicIp ? null : 'no_public_ip',
      ],
    );
    visit = created.rows[0] as { id: string };
    if (publicIp) await db.query(`insert into jobs (type, payload) values ('identify_visit', $1)`, [JSON.stringify({ visitId: visit.id })]);
  }

  // Idempotente: il tempo attivo è cumulativo per pagina, vale il massimo ricevuto.
  await db.query(
    `insert into pageviews (visit_id, client_pid, path, title, active_seconds)
     values ($1,$2,$3,$4,$5)
     on conflict (visit_id, client_pid) do update
       set active_seconds = greatest(pageviews.active_seconds, excluded.active_seconds)`,
    [visit.id, body.p, path, body.t?.slice(0, 300) ?? null, body.a ?? 0],
  );
  await db.query(
    `update visits set last_seen_at = now(),
       active_seconds = (select coalesce(sum(active_seconds),0) from pageviews where visit_id = $1)
     where id = $1`,
    [visit.id],
  );
  return { status: 204 };
}
