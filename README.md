# visitor-hub: Fase 0 (validazione)

Tracker, raccolta, un fornitore reale (VisitorSignals Data Hub) e una pagina con i risultati, su un solo sito.
Stato: **bozza di lavoro**. Auth, RLS, API v1, dashboard e arricchimento italiano sono nelle fasi successive.

## Avvio locale, senza chiavi a pagamento
```bash
npm install
cp .env.example .env.local        # IP_PROVIDER=mock, DATABASE_URL vuoto: Postgres incorporato in .data/
npx tsx scripts/seed.ts "Sito di prova" localhost   # stampa la site key; fermare prima il server
TRUST_PROXY_HEADERS=true npm run dev
```
In locale l'IP del client arriva solo se `TRUST_PROXY_HEADERS=true`; senza, le visite risultano "IP non pubblico" e non vengono identificate.
Il worker non gira da solo in locale: `npm run worker` chiama `/api/worker` (richiede `WORKER_SECRET` se impostato).

## Installazione del tracker
```html
<script async src="https://DOMINIO/t.js" data-site="SITE_KEY"></script>
```
Il tracker non invia nulla e non scrive nulla sul dispositivo finché non viene chiamato `visitorHub.consent(true)`.
`visitorHub.consent(false)` lo ferma e cancella l'identificativo di sessione.

### Complianz (da verificare su un'installazione reale)
Non ho potuto testare l'integrazione con un sito Complianz. Lo schema previsto è chiamare
`visitorHub.consent(true)` quando la categoria "statistiche" risulta accettata e `consent(false)` quando viene revocata.
Prima di usarlo in produzione va verificato quale evento o funzione di Complianz espone lo stato (ad esempio `cmplz_has_consent`)
e va deciso con il consulente privacy se il tracker rientra in "statistiche" o in "marketing".

## Produzione
- Variabili d'ambiente: vedi `.env.example`. `DATABASE_URL` punta al Postgres di Supabase. Le migrazioni in `migrations/` si applicano da sole al primo avvio.
- Worker: chiamare `GET /api/worker` con `Authorization: Bearer $WORKER_SECRET` ogni minuto circa (Vercel Cron su piano Pro, oppure `pg_cron` + `pg_net` su Supabase; la disponibilità di `pg_net` su tutti i piani non è confermata dalla documentazione letta).
- `GET /results` è protetta da `ADMIN_PASSWORD` (autenticazione Basic, solo Fase 0).
- Rapporto: `npm run report` scrive `docs/validazione.md` dal database (fermare prima il server in locale).

## Limiti noti della Fase 0
- Rate limit in memoria, per istanza.
- Una visita nuova creata da due richieste simultanee può duplicarsi (nessun blocco transazionale).
- `IP_PROVIDER=visitorsignals`: mappatura scritta sulla documentazione pubblica; non è mai stata eseguita con una chiave reale. Costo per chiamata prudenziale (0,07 $), perché non è chiaro se si somma al piano.
- IP esclusi per sito: solo corrispondenza esatta, niente CIDR.
- Tracker verificato solo in jsdom, non ancora in un browser reale (Playwright è previsto con la Fase 1).
