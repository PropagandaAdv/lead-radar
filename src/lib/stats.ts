import type { Db } from './db';

export interface Stats {
  totalVisits: number;
  identified: number;
  operator: number;
  unknown: number;
  pending: number;
  skipped: number;
  budgetStopped: number;
  failed: number;
  identifiedRate: number | null;
  operatorRate: number | null;
  distinctCompanies: number;
  spendUsd: number;
  costPerCompanyUsd: number | null;
  provider: string[];
}

export interface SampleRow {
  company_name: string; company_domain: string | null; confidence: number | null;
  provider: string; country: string | null; first_seen: Date; visits: number; pages: string[];
}

export async function getStats(db: Db, siteId?: string): Promise<Stats> {
  const f = siteId ? 'and site_id = $1' : '';
  const p = siteId ? [siteId] : [];
  const c = (
    await db.query<Record<string, string>>(
      `select count(*) filter (where status <> 'skipped')::text total,
         count(*) filter (where status = 'identified')::text identified,
         count(*) filter (where status = 'operator')::text operator,
         count(*) filter (where status = 'unknown')::text unknown,
         count(*) filter (where status = 'pending')::text pending,
         count(*) filter (where status = 'skipped')::text skipped,
         count(*) filter (where status = 'budget_stopped')::text budget_stopped,
         count(*) filter (where status = 'failed')::text failed,
         count(distinct coalesce(company_domain, lower(company_name))) filter (where status = 'identified')::text companies
       from visits where is_bot = false ${f}`,
      p,
    )
  ).rows[0] as Record<string, string>;
  const spend = Number(
    (await db.query<{ s: string }>('select coalesce(sum(cost_usd),0)::text s from provider_usage')).rows[0]?.s ?? 0,
  );
  const providers = (await db.query<{ provider: string }>('select distinct provider from provider_usage union select distinct provider from visits where provider is not null')).rows.map((r) => r.provider);
  const n = (k: string) => Number(c[k] ?? 0);
  const total = n('total');
  const companies = n('companies');
  return {
    totalVisits: total, identified: n('identified'), operator: n('operator'), unknown: n('unknown'),
    pending: n('pending'), skipped: n('skipped'), budgetStopped: n('budget_stopped'), failed: n('failed'),
    identifiedRate: total ? n('identified') / total : null,
    operatorRate: total ? n('operator') / total : null,
    distinctCompanies: companies, spendUsd: spend,
    costPerCompanyUsd: companies ? spend / companies : null,
    provider: providers,
  };
}

/** Campione casuale di aziende identificate, da controllare a mano. */
export async function getSample(db: Db, size = 30): Promise<SampleRow[]> {
  return (
    await db.query<SampleRow>(
      `select v.company_name, v.company_domain, max(v.confidence) confidence, max(v.provider) provider, max(v.country) country,
              min(v.started_at) first_seen, count(*)::int visits,
              (array_agg(distinct pv.path))[1:3] pages
       from visits v left join pageviews pv on pv.visit_id = v.id
       where v.status = 'identified' and v.is_bot = false
       group by v.company_name, v.company_domain
       order by random() limit $1`,
      [size],
    )
  ).rows;
}
