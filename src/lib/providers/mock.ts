import { createHash } from 'node:crypto';
import type { IpCompanyProvider, IpResolution, Verdict } from './types';

const COMPANIES: Array<[string, string]> = [
  ['Azienda Esempio S.r.l.', 'azienda-esempio.example'],
  ['Meccanica Demo S.p.A.', 'meccanica-demo.example'],
  ['Studio Fittizio Associati', 'studio-fittizio.example'],
  ['Logistica Prova S.r.l.', 'logistica-prova.example'],
  ['Ceramiche Finte S.r.l.', 'ceramiche-finte.example'],
];
const ISPS = ['Operatore Fisso Esempio', 'Rete Domestica Demo'];
const MOBILES = ['Mobile Esempio', 'Telefonia Demo'];

/** Fornitore finto e deterministico: stesso IP, stesso esito. Nessuna rete, nessuna chiave. */
export class MockProvider implements IpCompanyProvider {
  name = 'mock';

  costOf(): number {
    return 0;
  }

  async resolve(ip: string): Promise<IpResolution> {
    const h = createHash('sha256').update(ip).digest();
    const roll = (h[0] ?? 0) % 100;
    const pick = <T>(arr: T[]): T => arr[(h[1] ?? 0) % arr.length] as T;
    let verdict: Verdict;
    if (roll < 12) verdict = 'company';
    else if (roll < 62) verdict = 'isp';
    else if (roll < 80) verdict = 'mobile';
    else if (roll < 86) verdict = 'hosting';
    else if (roll < 90) verdict = 'vpn';
    else verdict = 'unknown';

    const base = { country: 'IT', raw: { mock: true } };
    if (verdict === 'company') {
      const [name, domain] = pick(COMPANIES);
      return { ...base, verdict, companyName: name, operatorName: null, domain, confidence: 0.6 + ((h[2] ?? 0) % 35) / 100 };
    }
    if (verdict === 'isp' || verdict === 'mobile') {
      const operator = verdict === 'isp' ? pick(ISPS) : pick(MOBILES);
      return { ...base, verdict, companyName: null, operatorName: operator, domain: null, confidence: 0.9 };
    }
    return { ...base, verdict, companyName: null, operatorName: null, domain: null, confidence: null };
  }
}
