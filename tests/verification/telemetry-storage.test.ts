/**
 * VERIFICATION B(client) + C — Telemetry batching.
 *
 * C1: does `queueEvent` persist the event to the `shopsiftTelemetryBatch`
 *     storage key that `flush()` (the 30 s timer) reads?
 * C2: does the 30 s timer flush actually SEND a queued event?
 * C3: what headers does the real `sendBatch` fetch carry? (B client side —
 *     compared against what events/index.ts requires, see telemetry-auth.test.ts)
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, __resetBrowserStorage } from './mocks/wxt-browser.ts';

const INSTALL_ID = '3f7a1c2e-9b4d-4e5f-8a6b-1c2d3e4f5a6b';
const BATCH_KEY = 'shopsiftTelemetryBatch';

type TelemetryModule = typeof import('../../extension/src/core/telemetry.ts');

async function importFresh(): Promise<TelemetryModule> {
  vi.resetModules();
  return import('../../extension/src/core/telemetry.ts');
}

function makeEvent() {
  return {
    event: 'search_viewed' as const,
    at: new Date().toISOString(),
    props: { store: 'amazon.co.uk' },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  __resetBrowserStorage();
});

describe('C. telemetry storage: queueEvent vs flush()', () => {
  it('C1. queueEvent persists the event under "shopsiftTelemetryBatch" (fails on current code)', async () => {
    const telemetry = await importFresh();
    __resetBrowserStorage();

    telemetry.queueEvent(makeEvent());
    // Give any async persistence a chance to land.
    await new Promise((resolve) => setTimeout(resolve, 25));

    const stored = await browser.storage.local.get(BATCH_KEY);
    expect(stored[BATCH_KEY]).toBeDefined();
    expect(stored[BATCH_KEY]).toHaveLength(1);
  });

  it('C2. the 30 s timer flush SENDS the queued event (fails on current code)', async () => {
    vi.useFakeTimers();
    const telemetry = await importFresh();
    __resetBrowserStorage();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://verify.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    telemetry.setInstallId(INSTALL_ID);

    const captured: Array<{ url: unknown; init: RequestInit | undefined }> = [];
    vi.stubGlobal(
      'fetch',
      async (url: unknown, init: RequestInit | undefined) => {
        captured.push({ url, init });
        return new Response('{}', { status: 200 });
      },
    );

    telemetry.initTelemetry();
    await vi.advanceTimersByTimeAsync(0); // let initTelemetry's async load settle
    telemetry.queueEvent(makeEvent());

    await vi.advanceTimersByTimeAsync(30_000); // one flush interval

    expect(captured).toHaveLength(1);
    const body = JSON.parse(String(captured[0]?.init?.body));
    expect(body.events).toHaveLength(1);
  });

  it('C3. flushTelemetry sends the in-memory batch WITHOUT x-install-id/x-install-token (fails on current code)', async () => {
    const telemetry = await importFresh();
    __resetBrowserStorage();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://verify.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    telemetry.setInstallId(INSTALL_ID);

    const captured: Array<{ url: unknown; init: RequestInit | undefined }> = [];
    vi.stubGlobal(
      'fetch',
      async (url: unknown, init: RequestInit | undefined) => {
        captured.push({ url, init });
        return new Response('{}', { status: 200 });
      },
    );

    telemetry.queueEvent(makeEvent());
    await telemetry.flushTelemetry();

    expect(captured).toHaveLength(1);
    const headers = captured[0]?.init?.headers as Record<string, string>;
    expect(headers).toMatchObject({
      'Content-Type': 'application/json',
      apikey: 'anon-key',
      Authorization: 'Bearer anon-key',
    });
    // events/index.ts requires these (authenticateInstall in _shared/wiring.ts):
    expect(headers['x-install-id']).toBe(INSTALL_ID);
    expect(headers['x-install-token']).toBeDefined();
  });
});