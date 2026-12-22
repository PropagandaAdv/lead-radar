export const env = {
  get databaseUrl() { return process.env.DATABASE_URL || ''; },
  get ipHmacSecret() {
    const s = process.env.IP_HMAC_SECRET;
    if (s) return s;
    if (process.env.NODE_ENV === 'production') throw new Error('IP_HMAC_SECRET mancante');
    return 'dev-only-insecure-secret';
  },
  get workerSecret() { return process.env.WORKER_SECRET || ''; },
  get adminPassword() { return process.env.ADMIN_PASSWORD || ''; },
  get provider() { return process.env.IP_PROVIDER || 'mock'; },
  get visitorSignalsKey() { return process.env.VISITORSIGNALS_API_KEY || ''; },
  get costPerFoundUsd() { return Number(process.env.PROVIDER_COST_PER_FOUND_USD ?? '0.07'); },
  get monthlySpendCapUsd() { return Number(process.env.MONTHLY_SPEND_CAP_USD ?? '50'); },
  get trustProxyHeaders() { return process.env.TRUST_PROXY_HEADERS === 'true'; },
  get onVercel() { return Boolean(process.env.VERCEL); },
};
