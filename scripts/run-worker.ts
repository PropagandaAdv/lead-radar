// Chiama l'endpoint del worker (utile in locale dove non gira il cron).
const base = process.env.BASE_URL ?? 'http://localhost:3000';
const res = await fetch(`${base}/api/worker`, { headers: { Authorization: `Bearer ${process.env.WORKER_SECRET ?? ''}` } });
console.log(res.status, await res.text());
export {};
