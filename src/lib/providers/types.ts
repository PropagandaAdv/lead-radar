export type Verdict = 'company' | 'isp' | 'mobile' | 'hosting' | 'vpn' | 'unknown';

export interface IpResolution {
  verdict: Verdict;
  /** Nome dell'azienda: valorizzato solo se verdict === 'company'. */
  companyName: string | null;
  /** Nome dell'operatore di rete: campo distinto dal nome azienda. */
  operatorName: string | null;
  domain: string | null;
  country: string | null;
  confidence: number | null; // 0-1
  raw: unknown;
}

export interface IpCompanyProvider {
  name: string;
  /** Costo in USD di una chiamata con questo esito (per tetto di spesa e consumi). */
  costOf(result: IpResolution): number;
  resolve(ip: string): Promise<IpResolution>;
}
