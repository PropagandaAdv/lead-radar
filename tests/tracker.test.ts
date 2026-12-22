// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const src = readFileSync('public/t.js', 'utf8');

function load() {
  const script = document.createElement('script');
  script.src = 'https://hub.example/t.js';
  script.setAttribute('data-site', 'sk_test_12345678');
  Object.defineProperty(document, 'currentScript', { value: script, configurable: true });
  new Function(src)();
}

describe('tracker', () => {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
  const beacon = vi.fn(() => true);

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchMock.mockClear(); beacon.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    delete (window as { visitorHub?: unknown }).visitorHub;
    sessionStorage.clear(); localStorage.clear();
    history.replaceState(null, '', '/pagina?segreto=1&utm_source=newsletter');
  });

  it('è sotto 5 KB gzip', () => {
    expect(gzipSync(src).length).toBeLessThan(5 * 1024);
  });

  it('prima del consenso non invia nulla e non scrive sul dispositivo', () => {
    load();
    expect(window.visitorHub).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });

  it('consent(false) non invia nulla', () => {
    load();
    window.visitorHub.consent(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it('dopo il consenso invia il percorso senza query string, tenendo solo le UTM', () => {
    load();
    window.visitorHub.consent(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    const body = JSON.parse(init.body);
    expect(body.u).toBe('/pagina');
    expect(JSON.stringify(body)).not.toContain('segreto');
    expect(body.m).toEqual({ utm_source: 'newsletter' });
  });

  it('revocare il consenso cancella l’identificativo locale', () => {
    load();
    window.visitorHub.consent(true);
    expect(sessionStorage.length).toBe(1);
    window.visitorHub.consent(false);
    expect(sessionStorage.length).toBe(0);
  });

  it('un errore interno non rompe la pagina', () => {
    vi.stubGlobal('fetch', () => { throw new Error('boom'); });
    load();
    expect(() => window.visitorHub.consent(true)).not.toThrow();
  });
});

declare global {
  interface Window { visitorHub: { consent(v: boolean): void } }
}
