// Finestra scorrevole in memoria, per istanza. Su serverless è un freno di base, non una garanzia globale:
// in Fase 1 si sposta su Postgres/Redis condiviso.
const hits = new Map<string, number[]>();

export function allow(key: string, limit = 120, windowMs = 60_000, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 50_000) hits.clear();
  return true;
}
