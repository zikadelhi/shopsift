// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- The tested backend helper uses Deno globals.
/// <reference path="../../../backend/types.d.ts" />
import { afterEach, describe, expect, it, vi } from 'vitest';
import { supabaseRest } from '../../../backend/supabase/functions/_shared/wiring';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Supabase REST response handling', () => {
  it('returns a representation from a 201 response', async () => {
    mockEnvironment();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify([{ title: 'Test' }]), { status: 201 }),
        ),
    );

    await expect(
      supabaseRest('/rest/v1/product_specs', { method: 'POST' }),
    ).resolves.toEqual([{ title: 'Test' }]);
  });

  it.each([201, 204])('handles an empty %i response', async (status) => {
    mockEnvironment();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status })),
    );

    await expect(
      supabaseRest('/rest/v1/installs', { method: 'POST' }),
    ).resolves.toBeNull();
  });
});

function mockEnvironment() {
  vi.stubGlobal('Deno', {
    env: {
      get: (name: string) =>
        name === 'SUPABASE_URL' ? 'https://example.test' : 'test-key',
    },
  });
}
