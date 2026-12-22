import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { getDb } from '@/lib/db';
import { getProvider } from '@/lib/providers';
import { runWorker } from '@/lib/worker';
import { env } from '@/lib/env';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = env.workerSecret;
  if (!secret) return process.env.NODE_ENV !== 'production';
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const summary = await runWorker(await getDb(), getProvider());
  return NextResponse.json(summary);
}

export const GET = run; // cron di Vercel usa GET
export const POST = run;
