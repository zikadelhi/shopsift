/**
 * VERIFICATION H — alert-checker missing await.
 *
 * `checkNoEvents()` (alert-checker/index.ts:103) does:
 *     if (!shouldAlert('no_events', store)) continue;
 * `shouldAlert` is async (line 35) -> `!Promise` is always false -> the dedup
 * guard never fires. This test drives the REAL Deno.serve handler with a stubbed
 * Deno + fetch and counts the alerts it inserts.
 *
 * Scenario: an active 'no_events' alert already exists for every store (the dedup
 * query returns rows, so a correct `await shouldAlert(...)` would skip), and the
 * events table has no rows (so the count check passes). Correct behaviour: 0
 * inserts. Current behaviour: 3 inserts (one per store).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

type AlertHandler = (request: Request) => Promise<Response>;

interface FetchCall {
  url: string;
  method: string;
  body?: string;
}

async function importHandler(): Promise<AlertHandler> {
  vi.resetModules();
  let handler: AlertHandler | undefined;
  vi.stubGlobal('Deno', {
    env: {
      get: (name: string) =>
        ({
          SUPABASE_URL: 'https://verify.supabase.co',
          SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
        })[name],
    },
    serve: (h: AlertHandler) => {
      handler = h;
    },
  });
  await import('../../backend/supabase/functions/alert-checker/index.ts');
  if (!handler) throw new Error('Deno.serve handler was not captured');
  return handler;
}

function stubFetch(calls: FetchCall[]): void {
  vi.stubGlobal(
    'fetch',
    async (url: string, init: RequestInit | undefined) => {
      const method = init?.method ?? 'GET';
      calls.push({ url: String(url), method, body: init?.body as string | undefined });
      if (method === 'POST') {
        return new Response(null, { status: 201 }); // insertAlert
      }
      if (url.includes('backoffice_alerts?')) {
        // Dedup query: an active alert already exists -> shouldAlert() === false
        return new Response(JSON.stringify([{ id: 'existing-active-alert' }]), { status: 200 });
      }
      return new Response('[]', { status: 200 }); // counts / views -> empty
    },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('H. alert-checker: missing await on shouldAlert', () => {
  it('inserts no_events alerts even when dedup says one is active (fails on current code)', async () => {
    const handler = await importHandler();
    const calls: FetchCall[] = [];
    stubFetch(calls);

    const response = await handler(
      new Request('https://verify.supabase.co/functions/v1/alert-checker', {
        method: 'GET',
      }),
    );
    expect(response.status).toBe(200);

    const inserts = calls.filter(
      (c) => c.method === 'POST' && c.url.includes('/rest/v1/backoffice_alerts'),
    );
    // Correct behaviour: dedup query returned rows -> shouldAlert() false -> skip.
    expect(inserts).toHaveLength(0);
  });
});