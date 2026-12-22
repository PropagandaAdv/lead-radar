import { afterEach, describe, expect, it } from 'vitest';
import { clientIpFromHeaders, hmacIp, isPublicIp, normalizeIp } from '@/lib/ip';

describe('normalizeIp', () => {
  it('accetta IPv4 e IPv6, con porta o parentesi', () => {
    expect(normalizeIp('8.8.8.8')).toBe('8.8.8.8');
    expect(normalizeIp('8.8.8.8:443')).toBe('8.8.8.8');
    expect(normalizeIp('[2606:4700:4700::1111]:443')).toBe('2606:4700:4700::1111');
    expect(normalizeIp('2606:4700:4700:0:0:0:0:1111')).toBe('2606:4700:4700::1111');
  });
  it('converte gli IPv4-mapped', () => {
    expect(normalizeIp('::ffff:8.8.8.8')).toBe('8.8.8.8');
  });
  it('rifiuta valori non validi', () => {
    for (const bad of ['', 'abc', '999.1.1.1', '1.2.3', '<script>']) expect(normalizeIp(bad)).toBeNull();
  });
});

describe('isPublicIp', () => {
  it('esclude reti private, loopback, link-local, documentazione', () => {
    for (const ip of ['10.1.2.3', '127.0.0.1', '192.168.1.5', '172.20.0.1', '169.254.1.1', '100.64.0.1', '192.0.2.10', '::1', 'fc00::1', 'fe80::1', '2001:db8::1'])
      expect(isPublicIp(ip), ip).toBe(false);
  });
  it('accetta indirizzi pubblici', () => {
    for (const ip of ['8.8.8.8', '151.1.1.1', '172.32.0.1', '2606:4700:4700::1111']) expect(isPublicIp(ip), ip).toBe(true);
  });
});

describe('clientIpFromHeaders', () => {
  afterEach(() => { delete process.env.TRUST_PROXY_HEADERS; delete process.env.VERCEL; });
  const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });

  it('senza header attendibili non ricava nulla (anti-spoofing)', () => {
    expect(clientIpFromHeaders(h({ 'x-forwarded-for': '8.8.8.8' }))).toBeNull();
  });
  it('con proxy attendibile usa x-forwarded-for', () => {
    process.env.TRUST_PROXY_HEADERS = 'true';
    expect(clientIpFromHeaders(h({ 'x-forwarded-for': '8.8.4.4, 10.0.0.1' }))).toBe('8.8.4.4');
  });
  it('su Vercel usa x-vercel-forwarded-for', () => {
    process.env.VERCEL = '1';
    expect(clientIpFromHeaders(h({ 'x-vercel-forwarded-for': '2606:4700:4700::1111' }))).toBe('2606:4700:4700::1111');
  });
});

describe('hmacIp', () => {
  it('è deterministico e non contiene l’IP', () => {
    expect(hmacIp('8.8.8.8')).toBe(hmacIp('8.8.8.8'));
    expect(hmacIp('8.8.8.8')).not.toContain('8.8.8.8');
    expect(hmacIp('8.8.8.8')).not.toBe(hmacIp('8.8.4.4'));
  });
});
