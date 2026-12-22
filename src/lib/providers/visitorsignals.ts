import { z } from 'zod';
import type { IpCompanyProvider, IpResolution, Verdict } from './types';

// Specifica letta su https://visitorsignals.com/docs/hub (GET /api/hub/v1/ip/{ip}).
// I campi non documentati sono opzionali: se mancano o cambiano, l'esito degrada a "unknown", mai a una azienda inventata.
const Body = z.object({
  ok: z.boolean(),
  data: z
    .object({
      verdict: z.string().optional(),
      network_class: z.string().optional(),
      company: z.object({ name: z.string().nullish(), domain: z.string().nullish() }).nullish(),
      confidence: z.number().nullish(),
      country: z.string().nullish(),
    })
    .optional(),
});

const NON_COMPANY_CLASS: Record<string, Verdict> = {
  isp: 'isp',
  mobile: 'mobile',
  hosting: 'hosting',
  vpn: 'vpn',
  tor: 'vpn',
};

export function mapVisitorSignals(json: unknown, ip: string): IpResolution {
  const parsed = Body.safeParse(json);
  const empty: IpResolution = { verdict: 'unknown', companyName: null, operatorName: null, domain: null, country: null, confidence: null, raw: redact(json, ip) };
  if (!parsed.success || !parsed.data.ok || !parsed.data.data) return empty;
  const d = parsed.data.data;
  const cls = d.network_class ? NON_COMPANY_CLASS[d.network_class] : undefined;
  const name = d.company?.name?.trim() || null;
  const country = d.country ?? null;
  const confidence = d.confidence ?? null;
  // Un'azienda solo se il fornitore lo dice (verdict "company"), c'è un nome e la rete non è di un operatore.
  if (d.verdict === 'company' && name && !cls) {
    return { verdict: 'company', companyName: name, operatorName: null, domain: d.company?.domain ?? null, country, confidence, raw: redact(json, ip) };
  }
  if (cls) {
    // Il nome (se presente) è dell'operatore, non di un'azienda cliente.
    return { verdict: cls, companyName: null, operatorName: name, domain: null, country, confidence, raw: redact(json, ip) };
  }
  return { ...empty, country, confidence };
}

function redact(json: unknown, ip: string): unknown {
  return JSON.parse(JSON.stringify(json ?? null).split(ip).join('[ip]'));
}

export class VisitorSignalsProvider implements IpCompanyProvider {
  name = 'visitorsignals';

  constructor(
    private apiKey: string,
    private costPerFoundUsd: number,
    private fetchImpl: typeof fetch = fetch,
  ) {
    if (!apiKey) throw new Error('VISITORSIGNALS_API_KEY mancante');
  }

  /** Il fornitore addebita solo quando nomina un'azienda ("Charged only when a company is named"). */
  costOf(result: IpResolution): number {
    return result.verdict === 'company' ? this.costPerFoundUsd : 0;
  }

  async resolve(ip: string): Promise<IpResolution> {
    const res = await this.fetchImpl(`https://visitorsignals.com/api/hub/v1/ip/${encodeURIComponent(ip)}`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
      signal: AbortSignal.timeout(12_000),
    });
    // 402/429/5xx: errore da ritentare (la visita non si perde, il job viene riprovato con attesa crescente).
    if (!res.ok) throw new Error(`visitorsignals HTTP ${res.status}`);
    return mapVisitorSignals(await res.json(), ip);
  }
}
