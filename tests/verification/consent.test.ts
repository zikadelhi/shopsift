/**
 * VERIFICATION D — Consent state.
 *
 * D1: what does the client do when the server (anon REST, subject to RLS)
 *     returns no rows for the install? (expected: consent stays UNKNOWN)
 * D2 (control): server row with consent_research=true  -> isConsentGranted() === true
 * D3 (control): server row with consent_research=false -> isConsentGranted() === false
 *
 * Static evidence (RLS policies, column default, setConsentState call sites,
 * absence of consent UI) is quoted in VERIFICATION_REPORT.md section D.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const INSTALL_ID = '3f7a1c2e-9b4d-4e5f-8a6b-1c2d3e4f5a6b';

type TelemetryModule = typeof import('../../extension/src/core/telemetry.ts');

async function importFresh(): Promise<TelemetryModule> {
  vi.resetModules();
  return import('../../extension/src/core/telemetry.ts');
}

function stubServerRows(rows: unknown): void {
  vi.stubGlobal(
    'fetch',
    async () => new Response(JSON.stringify(rows), { status: 200 }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('D. consent: setConsentFromServer behaviour', () => {
  it('D1. empty server result (RLS blocks anon read) leaves consent UNKNOWN', async () => {
    const telemetry = await importFresh();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://verify.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    stubServerRows([]); // what anon RLS returns when no policy allows SELECT on installs

    await telemetry.setConsentFromServer(INSTALL_ID);

    expect(telemetry.isConsentGranted()).toBeUndefined();
  });

  it('D2 (control). server row consent_research=true -> granted', async () => {
    const telemetry = await importFresh();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://verify.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    stubServerRows([{ consent_research: true }]);

    await telemetry.setConsentFromServer(INSTALL_ID);

    expect(telemetry.isConsentGranted()).toBe(true);
  });

  it('D3 (control). server row consent_research=false -> revoked', async () => {
    const telemetry = await importFresh();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://verify.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    stubServerRows([{ consent_research: false }]);

    await telemetry.setConsentFromServer(INSTALL_ID);

    expect(telemetry.isConsentGranted()).toBe(false);
  });
});