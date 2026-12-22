import { beforeEach, describe, expect, it } from 'vitest';
import { freshTestDb, type Db } from '@/lib/db';
import { handleCollect, type CollectPayload } from '@/lib/collect';
import { runWorker } from '@/lib/worker';
import { getStats } from '@/lib/stats';
import { mapVisitorSignals } from '@/lib/providers/visitorsignals';
import { MockProvider } from '@/lib/providers/mock';
import type { IpCompanyProvider, IpResolution } from '@/lib/providers/types';

const UA = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const ORIGIN = 'https://www.cliente.example';
const IP_A = '151.1.1.1', IP_B = '151.2.2.2';

let db: Db;
let siteId: string;

const payload = (o: Partial<CollectPayload> = {}): CollectPayload => ({ s: 'sk_test_12345678', v: 'visitor-0001', p: 'p1', e: 'pv', u: '/servizi', ...o });
const collect = (ip: string | null, o: Partial<CollectPayload> = {}, ua: string | null = UA, origin: string | null = ORIGIN) =>
  handleCollect(db, { origin, ip, userAgent: ua }, payload(o));

class Stub implements IpCompanyProvider {
  name = 'stub'; calls = 0; fail = false;
  constructor(private map: Record<string, Partial<IpResolution>> = {}) {}
  costOf(r: IpResolution) { return r.verdict === 'company' ? 0.07 : 0; }
  async resolve(ip: string): Promise<IpResolution> {
    this.calls++;
    if (this.fail) throw new Error('fornitore non risponde');
    return { verdict: 'unknown', companyName: null, operatorName: null, domain: null, country: 'IT', confidence: null, raw: {}, ...this.map[ip] };
  }
}
const company = (name: string, domain: string): Partial<IpResolution> => ({ verdict: 'company', companyName: name, domain, confidence: 0.9 });

beforeEach(async () => {
  db = await freshTestDb();
  siteId = (await db.query<{ id: string }>(`insert into sites (site_key, name, domains, excluded_ips) values ('sk_test_12345678','Test','{cliente.example}','{151.9.9.9}') returning id`)).rows[0]!.id;
});

describe('raccolta', () => {
  it('rifiuta sito sconosciuto e dominio non autorizzato', async () => {
    expect((await collect(IP_A, { s: 'sk_sconosciuta' })).status).toBe(404);
    expect((await collect(IP_A, {}, UA, 'https://altro.example')).status).toBe(403);
    expect((await collect(IP_A, {}, UA, null)).status).toBe(403);
  });
  it('accetta sottodomini del dominio autorizzato', async () => {
    expect((await collect(IP_A, {}, UA, 'https://shop.cliente.example')).status).toBe(204);
  });
  it('ignora bot noti e IP esclusi', async () => {
    await collect(IP_A, {}, 'Googlebot/2.1');
    await collect('151.9.9.9');
    expect((await db.query('select 1 from visits')).rows).toHaveLength(0);
  });
  it('una visita da IP privato o assente non genera lavoro di identificazione', async () => {
    await collect('10.0.0.5');
    await collect(null, { v: 'visitor-0002' });
    expect((await db.query('select 1 from jobs')).rows).toHaveLength(0);
    expect((await db.query(`select 1 from visits where status = 'skipped'`)).rows).toHaveLength(2);
  });
  it('non salva query string e tiene le UTM', async () => {
    await collect(IP_A, { u: '/servizi?email=a@b.it&utm_source=x', m: { utm_source: 'newsletter', altro: 'no' } });
    const v = (await db.query<{ utm: unknown; landing_path: string }>('select utm, landing_path from visits')).rows[0]!;
    expect(v.landing_path).toBe('/servizi');
    expect(v.utm).toEqual({ utm_source: 'newsletter' });
  });
  it('il tempo attivo è cumulativo e idempotente; dopo 30 minuti inizia una nuova visita', async () => {
    await collect(IP_A, { e: 'hb', a: 40 });
    await collect(IP_A, { e: 'hb', a: 25 }); // arrivo fuori ordine: vale il massimo
    expect((await db.query<{ active_seconds: number }>('select active_seconds from visits')).rows[0]?.active_seconds).toBe(40);
    await db.query(`update visits set last_seen_at = now() - interval '31 minutes'`);
    await collect(IP_A, { p: 'p2' });
    expect((await db.query('select 1 from visits')).rows).toHaveLength(2);
  });
  it('nessun IP in chiaro nella coda', async () => {
    await collect(IP_A);
    const jobs = (await db.query<{ payload: unknown }>('select payload from jobs')).rows;
    expect(JSON.stringify(jobs)).not.toContain(IP_A);
  });
});

describe('da IP ad azienda', () => {
  it('un operatore non genera mai un’azienda, nemmeno se il fornitore sbaglia e dà un nome', async () => {
    await collect(IP_A);
    await runWorker(db, new Stub({ [IP_A]: { verdict: 'isp', companyName: 'Telecom Esempio', operatorName: 'Telecom Esempio' } }));
    const v = (await db.query<{ status: string; company_name: string | null; operator_name: string | null }>('select status, company_name, operator_name from visits')).rows[0]!;
    expect(v.status).toBe('operator');
    expect(v.company_name).toBeNull();
    expect(v.operator_name).toBe('Telecom Esempio');
  });
  it('verdict company senza nome resta non identificata', async () => {
    await collect(IP_A);
    await runWorker(db, new Stub({ [IP_A]: { verdict: 'company', companyName: null } }));
    expect((await db.query<{ status: string }>('select status from visits')).rows[0]?.status).toBe('unknown');
  });
  it('due IP diversi della stessa azienda contano una sola azienda', async () => {
    await collect(IP_A, { v: 'visitor-0001' });
    await collect(IP_B, { v: 'visitor-0002' });
    await runWorker(db, new Stub({ [IP_A]: company('Azienda Esempio S.r.l.', 'azienda-esempio.example'), [IP_B]: company('Azienda Esempio Srl', 'azienda-esempio.example') }));
    const s = await getStats(db);
    expect(s.identified).toBe(2);
    expect(s.distinctCompanies).toBe(1);
  });
  it('azzera l’IP in chiaro dopo l’identificazione e usa la cache per lo stesso IP', async () => {
    const p = new Stub({ [IP_A]: company('Azienda Esempio S.r.l.', 'azienda-esempio.example') });
    await collect(IP_A, { v: 'visitor-0001' });
    await runWorker(db, p);
    await collect(IP_A, { v: 'visitor-0002' });
    await runWorker(db, p);
    expect(p.calls).toBe(1);
    expect((await db.query('select 1 from visits where ip_plain is not null')).rows).toHaveLength(0);
    const dump = JSON.stringify((await db.query('select * from ip_resolutions')).rows) + JSON.stringify((await db.query('select * from jobs')).rows);
    expect(dump).not.toContain(IP_A);
  });
  it('se il fornitore non risponde la visita non si perde e il lavoro viene ritentato', async () => {
    const p = new Stub({ [IP_A]: company('Azienda Esempio S.r.l.', 'azienda-esempio.example') });
    p.fail = true;
    await collect(IP_A);
    const r1 = await runWorker(db, p);
    expect(r1.retried).toBe(1);
    expect((await db.query<{ status: string; ip_plain: string | null }>('select status, ip_plain from visits')).rows[0]).toMatchObject({ status: 'pending', ip_plain: IP_A });
    p.fail = false;
    await db.query(`update jobs set run_at = now()`); // salta l'attesa
    await runWorker(db, p);
    expect((await db.query<{ status: string }>('select status from visits')).rows[0]?.status).toBe('identified');
  });
  it('dopo i tentativi massimi la visita resta, senza IP in chiaro', async () => {
    const p = new Stub(); p.fail = true;
    await collect(IP_A);
    await db.query('update jobs set max_attempts = 1');
    const r = await runWorker(db, p);
    expect(r.failed).toBe(1);
    expect((await db.query<{ status: string; ip_plain: string | null }>('select status, ip_plain from visits')).rows[0]).toMatchObject({ status: 'failed', ip_plain: null });
  });
  it('al tetto di spesa le chiamate a pagamento si fermano ma la visita resta', async () => {
    process.env.MONTHLY_SPEND_CAP_USD = '0.05';
    try {
      await db.query(`insert into provider_usage (provider, found, cost_usd) values ('stub', true, 0.07)`);
      const p = new Stub({ [IP_A]: company('Azienda Esempio S.r.l.', 'azienda-esempio.example') });
      await collect(IP_A);
      await runWorker(db, p);
      expect(p.calls).toBe(0);
      expect((await db.query<{ status: string }>('select status from visits')).rows[0]?.status).toBe('budget_stopped');
    } finally { delete process.env.MONTHLY_SPEND_CAP_USD; }
  });
  it('la manutenzione cancella gli IP in chiaro oltre 24 ore', async () => {
    await collect(IP_A);
    await db.query(`update visits set ip_plain_expires_at = now() - interval '1 minute'`);
    await db.query(`update jobs set status = 'done'`);
    await runWorker(db, new Stub());
    expect((await db.query<{ status: string; ip_plain: string | null }>('select status, ip_plain from visits')).rows[0]).toMatchObject({ status: 'failed', ip_plain: null });
  });
  it('la conservazione elimina le visite oltre il limite del sito', async () => {
    await collect(IP_A);
    await db.query(`update visits set started_at = now() - interval '200 days'`);
    await runWorker(db, new Stub());
    expect((await db.query('select 1 from visits')).rows).toHaveLength(0);
  });
});

describe('adapter VisitorSignals', () => {
  const ip = '17.253.144.10';
  it('azienda: nome e dominio solo con verdict company su rete business', () => {
    const r = mapVisitorSignals({ ok: true, data: { verdict: 'company', network_class: 'business', company: { name: 'Apple Inc.', domain: 'apple.com' }, confidence: 0.95, country: 'US', ip } }, ip);
    expect(r).toMatchObject({ verdict: 'company', companyName: 'Apple Inc.', domain: 'apple.com', confidence: 0.95 });
    expect(JSON.stringify(r.raw)).not.toContain(ip);
  });
  it('rete di operatore: il nome va nel campo operatore, mai in quello azienda', () => {
    for (const cls of ['isp', 'mobile', 'hosting', 'vpn', 'tor']) {
      const r = mapVisitorSignals({ ok: true, data: { verdict: 'company', network_class: cls, company: { name: 'Rete X', domain: 'x.example' } } }, ip);
      expect(r.companyName, cls).toBeNull();
      expect(r.operatorName, cls).toBe('Rete X');
      expect(r.verdict, cls).toBe(cls === 'tor' ? 'vpn' : cls);
    }
  });
  it('low_confidence, non_business, unidentified e risposte malformate restano unknown', () => {
    for (const v of ['low_confidence', 'non_business', 'unidentified'])
      expect(mapVisitorSignals({ ok: true, data: { verdict: v, company: { name: 'Qualcuno', domain: 'q.example' } } }, ip)).toMatchObject({ verdict: 'unknown', companyName: null });
    for (const bad of [null, {}, { ok: false }, 'testo', { ok: true, data: { verdict: 7 } }])
      expect(mapVisitorSignals(bad, ip)).toMatchObject({ verdict: 'unknown', companyName: null });
  });
});

describe('MockProvider', () => {
  it('è deterministico, usa solo domini .example e rispetta la regola operatori', async () => {
    const m = new MockProvider();
    for (let i = 1; i < 200; i++) {
      const ip = `151.${i}.3.4`;
      const a = await m.resolve(ip), b = await m.resolve(ip);
      expect(a).toEqual(b);
      if (a.verdict !== 'company') expect(a.companyName).toBeNull();
      else expect(a.domain).toMatch(/\.example$/);
    }
  });
});
