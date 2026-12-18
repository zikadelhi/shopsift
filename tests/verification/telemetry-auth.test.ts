/**
 * VERIFICATION B — Telemetry auth.
 *
 * Compares the headers `sendBatch` (extension/src/core/telemetry.ts) actually
 * sends against what `authenticateInstall` (backend _shared/wiring.ts, used by
 * functions/events/index.ts) requires.
 *
 * B1: a Request carrying EXACTLY the sendBatch headers fails authentication.
 * B2: CONTROL — a Request carrying x-install-id/x-install-token authenticates.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authenticateInstall } from '../../backend/supabase/functions/_shared/wiring.ts';
import { sha256Hex } from '../../backend/supabase/functions/_shared/hash.ts';

const EVENTS_URL = 'https://verify.supabase.co/functions/v1/events';
const INSTALL_ID = '3f7a1c2e-9b4d-4e5f-8a6b-1c2d3e4f5a6b';
const INSTALL_TOKEN = 'b'.repeat(64);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('B. telemetry auth: sendBatch headers vs events/index.ts requirement', () => {
  it('B1. sendBatch headers (Content-Type, apikey, Authorization) are REJECTED by authenticateInstall', async () => {
    // Exact header set from telemetry.ts sendBatch():
    //   'Content-Type': 'application/json', apikey: anonKey,
    //   Authorization: `Bearer ${anonKey}`   — no x-install-id / x-install-token.
    const request = new Request(EVENTS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: 'anon-key',
        Authorization: 'Bearer anon-key',
      },
      body: JSON.stringify({ events: [] }),
    });

    expect(await authenticateInstall(request)).toBeNull();
  });

  it('B2. CONTROL — x-install-id + x-install-token headers authenticate against the token hash', async () => {
    vi.stubGlobal('Deno', {
      env: {
        get: (name: string) =>
          ({
            SUPABASE_URL: 'https://verify.supabase.co',
            SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
          })[name],
      },
    });
    const tokenHash = await sha256Hex(INSTALL_TOKEN);
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(JSON.stringify([{ token_hash: tokenHash }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );

    const request = new Request(EVENTS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: 'anon-key',
        Authorization: 'Bearer anon-key',
        'x-install-id': INSTALL_ID,
        'x-install-token': INSTALL_TOKEN,
      },
      body: JSON.stringify({ events: [] }),
    });

    expect(await authenticateInstall(request)).toBe(INSTALL_ID);
  });
});