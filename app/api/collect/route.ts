import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { CollectBody, handleCollect } from '@/lib/collect';
import { clientIpFromHeaders } from '@/lib/ip';
import { allow } from '@/lib/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 4096;

function headers(origin: string | null): HeadersInit {
  return {
    ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function originOf(req: Request): string | null {
  const o = req.headers.get('origin');
  if (o && o !== 'null') return o;
  const ref = req.headers.get('referer');
  if (!ref) return null;
  try {
    return new URL(ref).origin;
  } catch {
    return null;
  }
}

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: headers(req.headers.get('origin')) });
}

export async function POST(req: Request) {
  const origin = originOf(req);
  const h = headers(origin);
  const ip = clientIpFromHeaders(req.headers);
  if (!allow(`${ip ?? 'noip'}|${origin ?? ''}`)) return new NextResponse(null, { status: 429, headers: h });

  const text = await req.text();
  if (text.length > MAX_BODY) return new NextResponse(null, { status: 413, headers: h });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400, headers: h });
  }
  const body = CollectBody.safeParse(json);
  if (!body.success) return new NextResponse(null, { status: 400, headers: h });

  try {
    const res = await handleCollect(await getDb(), { origin, ip, userAgent: req.headers.get('user-agent') }, body.data);
    return new NextResponse(null, { status: res.status, headers: h });
  } catch {
    // Mai l'IP né il payload nei log.
    console.error('collect: errore interno');
    return new NextResponse(null, { status: 500, headers: h });
  }
}
