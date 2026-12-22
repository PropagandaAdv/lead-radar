import { getDb } from '@/lib/db';
import { getSample, getStats } from '@/lib/stats';

export const dynamic = 'force-dynamic';

const pct = (v: number | null) => (v === null ? 'n.d.' : `${(v * 100).toFixed(1)}%`);
const usd = (v: number | null) => (v === null ? 'n.d.' : `${v.toFixed(2)} $`);

export default async function Results() {
  const db = await getDb();
  const [s, sample] = await Promise.all([getStats(db), getSample(db, 30)]);
  const mockOnly = s.provider.length > 0 && s.provider.every((p) => p === 'mock');

  return (
    <>
      <h1>Risultati di validazione</h1>
      {mockOnly && (
        <p className="note" role="note">Dati prodotti dal fornitore finto: non rappresentano visite reali né costi reali.</p>
      )}
      {s.totalVisits === 0 ? (
        <p className="empty">Nessuna visita ancora. Installa il tracker e dai il consenso per vedere i primi dati.</p>
      ) : (
        <>
          <section aria-label="Indicatori" className="cards">
            <div className="card"><div className="n">{s.totalVisits}</div><div className="l">Visite totali</div></div>
            <div className="card"><div className="n">{pct(s.identifiedRate)}</div><div className="l">Identificate come azienda ({s.identified})</div></div>
            <div className="card"><div className="n">{pct(s.operatorRate)}</div><div className="l">Operatori, reti mobili, VPN, hosting ({s.operator})</div></div>
            <div className="card"><div className="n">{s.distinctCompanies}</div><div className="l">Aziende distinte</div></div>
            <div className="card"><div className="n">{usd(s.costPerCompanyUsd)}</div><div className="l">Costo per azienda identificata (spesa {usd(s.spendUsd)})</div></div>
          </section>
          <p>Non identificate: {s.unknown} · in attesa: {s.pending} · fermate dal tetto di spesa: {s.budgetStopped} · fallite: {s.failed} · escluse (IP non pubblico): {s.skipped}</p>

          <h2>Campione da controllare a mano ({sample.length})</h2>
          {sample.length === 0 ? (
            <p className="empty">Nessuna azienda identificata nel periodo.</p>
          ) : (
            <div className="scroll">
              <table>
                <caption className="sr-only">Aziende identificate, in ordine casuale</caption>
                <thead><tr><th scope="col">Azienda</th><th scope="col">Dominio</th><th scope="col">Affidabilità</th><th scope="col">Fonte</th><th scope="col">Visite</th><th scope="col">Pagine</th></tr></thead>
                <tbody>
                  {sample.map((r) => (
                    <tr key={`${r.company_name}|${r.company_domain}`}>
                      <td>{r.company_name}</td><td>{r.company_domain ?? '—'}</td>
                      <td>{r.confidence === null ? 'n.d.' : r.confidence.toFixed(2)}</td>
                      <td>{r.provider}, {new Date(r.first_seen).toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' })}</td>
                      <td>{r.visits}</td><td>{(r.pages ?? []).join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
