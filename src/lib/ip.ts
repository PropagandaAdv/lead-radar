import { isIP } from 'node:net';
import { createHmac } from 'node:crypto';
import { env } from './env';

function expandV6(ip: string): number[] | null {
  const [head = '', tail] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const missing = 8 - h.length - t.length;
  if (tail === undefined ? h.length !== 8 : missing < 1) return null;
  const parts = tail === undefined ? h : [...h, ...Array(missing).fill('0'), ...t];
  const nums = parts.map((p) => parseInt(p, 16));
  return nums.some((n) => Number.isNaN(n)) ? null : nums;
}

/** Restituisce l'IP in forma canonica, o null se non valido. Gli IPv4-mapped diventano IPv4. */
export function normalizeIp(raw: string): string | null {
  let v = raw.trim();
  if (!v || v.length > 64) return null;
  const withPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(v);
  if (withPort?.[1]) v = withPort[1];
  const bracket = /^\[(.+)\](?::\d+)?$/.exec(v);
  if (bracket?.[1]) v = bracket[1];
  v = v.split('%')[0] ?? '';
  const kind = isIP(v);
  if (!kind) return null;
  if (kind === 4) return v;
  let canon: string;
  try {
    canon = new URL(`http://[${v}]`).hostname.slice(1, -1).toLowerCase();
  } catch {
    return null;
  }
  const w = expandV6(canon);
  if (w && w.slice(0, 5).every((x) => x === 0) && w[5] === 0xffff) {
    const a = w[6] ?? 0, b = w[7] ?? 0;
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return canon;
}

function v4num(s: string): number {
  return s.split('.').reduce((acc, o) => acc * 256 + Number(o), 0);
}

function inV4(ip: string, base: string, bits: number): boolean {
  const size = 2 ** (32 - bits);
  return Math.floor(v4num(ip) / size) === Math.floor(v4num(base) / size);
}

const V4_NON_PUBLIC: Array<[string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

/** Vero solo per indirizzi instradabili pubblicamente. Input già normalizzato. */
export function isPublicIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return !V4_NON_PUBLIC.some(([b, bits]) => inV4(ip, b, bits));
  if (kind === 6) {
    const w = expandV6(ip);
    if (!w) return false;
    const first = w[0] ?? 0;
    if (w.every((x) => x === 0)) return false; // ::
    if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return false; // ::1
    if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7
    if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10
    if ((first & 0xff00) === 0xff00) return false; // ff00::/8
    if (first === 0x2001 && w[1] === 0x0db8) return false; // documentazione
    return true;
  }
  return false;
}

type HeaderGetter = { get(name: string): string | null };

/** IP del client solo da header attendibili. Senza fiducia esplicita ritorna null. */
export function clientIpFromHeaders(h: HeaderGetter): string | null {
  let candidate: string | null = null;
  if (env.onVercel) {
    candidate = h.get('x-vercel-forwarded-for') ?? h.get('x-real-ip');
  } else if (env.trustProxyHeaders) {
    candidate = h.get('x-real-ip') ?? h.get('x-forwarded-for');
  }
  if (!candidate) return null;
  return normalizeIp(candidate.split(',')[0] ?? '');
}

export function hmacIp(ip: string): string {
  return createHmac('sha256', env.ipHmacSecret).update(ip).digest('hex');
}
