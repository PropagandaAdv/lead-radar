// Genera docs/validazione.md dai dati nel database. Ferma il server di sviluppo prima di lanciarlo.
import { writeFileSync } from 'node:fs';
import { getDb } from '../src/lib/db';
import { getSample, getStats } from '../src/lib/stats';

const db = await getDb();
const [s, sample] = await Promise.all([getStats(db), getSample(db, 30)]);
const pct = (v: number | null) => (v === null ? 'n.d.' : `${(v * 100).toFixed(1)}%`);
const mock = s.provider.length > 0 && s.provider.every((p) => p === 'mock');
const rows = sample.map((r, i) => `| ${i + 1} | ${r.company_name} | ${r.company_domain ?? '—'} | ${r.confidence?.toFixed(2) ?? 'n.d.'} | ${r.provider} | | |`).join('\n');
const md = `# Validazione Fase 0

Generato il ${new Date().toISOString()} (UTC).
${mock ? '\n> **Attenzione:** dati prodotti dal fornitore finto. Non sono visite né costi reali.\n' : ''}
| Metrica | Valore |
|---|---|
| Visite totali (escluse IP non pubblici e bot) | ${s.totalVisits} |
| Identificate come azienda | ${s.identified} (${pct(s.identifiedRate)}) |
| Operatori, reti mobili, VPN, hosting | ${s.operator} (${pct(s.operatorRate)}) |
| Non identificate | ${s.unknown} |
| Fermate dal tetto di spesa | ${s.budgetStopped} |
| Aziende distinte | ${s.distinctCompanies} |
| Spesa fornitore | ${s.spendUsd.toFixed(2)} $ |
| Costo per azienda identificata | ${s.costPerCompanyUsd === null ? 'n.d.' : s.costPerCompanyUsd.toFixed(2) + ' $'} |

## Campione da controllare a mano

Per ogni riga indica se l'azienda è plausibile per il sito (sì/no/dubbio) e note.

| # | Azienda | Dominio | Affidabilità | Fonte | Corretta? | Note |
|---|---|---|---|---|---|---|
${rows || '| | nessuna azienda identificata | | | | | |'}
`;
writeFileSync('docs/validazione.md', md);
console.log('Scritto docs/validazione.md');
process.exit(0);
