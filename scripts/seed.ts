// Crea (o mostra) il sito di prova. Ferma il server di sviluppo prima: il database locale ha un solo processo.
import { getDb } from '../src/lib/db';

const [name = 'Sito di prova', ...domains] = process.argv.slice(2);
const db = await getDb();
const existing = await db.query<{ site_key: string }>('select site_key from sites limit 1');
if (existing.rows[0]) {
  console.log('Sito già presente. site key:', existing.rows[0].site_key);
} else {
  const { randomBytes } = await import('node:crypto');
  const key = 'sk_' + randomBytes(12).toString('hex');
  await db.query('insert into sites (site_key, name, domains) values ($1,$2,$3)', [key, name, domains.length ? domains : ['localhost']]);
  console.log('Sito creato. site key:', key);
}
process.exit(0);
