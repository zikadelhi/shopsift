/**
 * VERIFICATION A — Extract contract.
 *
 * Runs the REAL extract-handler (backend/supabase/functions/_shared/extract-handler.ts)
 * with injected dependencies and feeds its actual Response body through the REAL
 * client path (extractProduct in extension/src/core/api.ts, which parses with the
 * non-exported `extractResponseSchema`).
 *
 * Expected on current code: the two "empty" server shapes fail client validation
 * (ApiError "ShopSift API returned an invalid extraction response."), while the
 * cached/created shape parses fine.
 */
import { describe, expect, it } from 'vitest';
import {
  createExtractHandler,
  type StoredExtraction,
} from '../../backend/supabase/functions/_shared/extract-handler.ts';
import { pageHash } from '../../backend/supabase/functions/_shared/hash.ts';
import { productSpecsSchema } from '../../backend/supabase/functions/_shared/schemas.ts';
import { ApiError, extractProduct } from '../../extension/src/core/api.ts';

const SUPABASE_URL = 'https://verify.supabase.co';
const ANON_KEY = 'anon-key';
const CREDENTIALS = {
  installId: '3f7a1c2e-9b4d-4e5f-8a6b-1c2d3e4f5a6b',
  installToken: 'a'.repeat(64),
};

async function makePage() {
  const page = {
    productId: 'B0VERIFY01',
    store: 'amazon.co.uk' as const,
    title: 'Verify Test TV 55"',
    bullets: ['Mini-LED panel', 'Dolby Vision'],
    rows: [{ key: 'Display type', value: 'Mini-LED' }],
    pageHash: '',
  };
  return { ...page, pageHash: await pageHash(page) };
}

function handlerWith(overrides: {
  cached?: StoredExtraction | null;
  extract?: { output: unknown; cacheable: boolean };
}) {
  return createExtractHandler({
    authenticate: async () => CREDENTIALS.installId,
    consumeRateLimit: async () => true,
    getCached: async () => overrides.cached ?? null,
    extract: async () => overrides.extract ?? { output: { specs: [], mismatches: [] }, cacheable: false },
    save: async (_store, _productId, page, output) => ({
      title: page.title,
      bullets: page.bullets,
      specs: output.specs,
      mismatches: output.mismatches,
      pageHash: page.pageHash,
      extractedAt: new Date().toISOString(),
    }),
  });
}

// extractProduct retries, so each fetch must hand back a FRESH Response body.
function freshResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function post(handler: ReturnType<typeof createExtractHandler>, body: unknown) {
  const response = await handler(
    new Request(`${SUPABASE_URL}/functions/v1/extract`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: ANON_KEY,
        Authorization: `Bearer ${ANON_KEY}`,
        'x-install-id': CREDENTIALS.installId,
        'x-install-token': CREDENTIALS.installToken,
      },
      body: JSON.stringify(body),
    }),
  );
  return { response, payload: (await response.json()) as Record<string, unknown> };
}

describe('A. extract contract: server response vs client zod schema', () => {
  it('A1. cache-miss WITHOUT page returns {cached:false, specs:[], mismatches:[]} — documents the server shape', async () => {
    const page = await makePage();
    const { payload } = await post(handlerWith({}), {
      store: page.store,
      productId: page.productId,
    });
    expect(payload).toEqual({ cached: false, specs: [], mismatches: [] });
  });

  it('A2. client extractProduct ACCEPTS the A1 server response (fails on current code)', async () => {
    const page = await makePage();
    const handler = handlerWith({});
    const { response, payload } = await post(handler, {
      store: page.store,
      productId: page.productId,
    });

    const result = await extractProduct(
      { store: page.store, productId: page.productId },
      CREDENTIALS,
      {
        supabaseUrl: SUPABASE_URL,
        anonKey: ANON_KEY,
        fetcher: async () => freshResponse(payload),
      },
    );
    expect(result.cached).toBe(false);
  });

  it('A3. cache-miss WITH uncacheable model output returns specs/mismatches as ARRAYS (server shape)', async () => {
    const page = await makePage();
    const { payload } = await post(
      handlerWith({
        extract: {
          output: {
            specs: [
              { key: 'Display type', value: 'Mini-LED', sourceQuote: 'Mini-LED panel' },
            ],
            mismatches: [],
          },
          cacheable: false,
        },
      }),
      { store: page.store, productId: page.productId, page },
    );
    expect(payload).toEqual({
      cached: false,
      specs: [{ key: 'Display type', value: 'Mini-LED', sourceQuote: 'Mini-LED panel' }],
      mismatches: [],
    });

    // The client expects `specs` to be a ProductSpecs OBJECT. Show the zod error
    // using the structurally identical (exported) backend productSpecsSchema,
    // since the client copy is module-private.
    const parsed = productSpecsSchema.safeParse(payload.specs);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({
      code: 'invalid_type',
      expected: 'object',
      received: 'array',
    });
  });

  it('A4. CONTROL — cached extraction (full ProductSpecs object) parses on the client (passes on current code)', async () => {
    const page = await makePage();
    const handler = handlerWith({
      cached: {
        title: page.title,
        bullets: page.bullets,
        specs: [
          { key: 'Display type', value: 'Mini-LED', sourceQuote: 'Mini-LED panel' },
        ],
        mismatches: [],
        pageHash: page.pageHash,
        extractedAt: new Date().toISOString(),
      },
    });
    const { response, payload } = await post(handler, {
      store: page.store,
      productId: page.productId,
      page,
    });

    const result = await extractProduct(
      { store: page.store, productId: page.productId, page },
      CREDENTIALS,
      {
        supabaseUrl: SUPABASE_URL,
        anonKey: ANON_KEY,
        fetcher: async () => freshResponse(payload),
      },
    );
    expect(result.cached).toBe(true);
    expect(result.specs?.specs).toHaveLength(1);
  });

  it('A5. client error message surfaced by extractProduct on the empty shape', async () => {
    const page = await makePage();
    const handler = handlerWith({});
    const { payload } = await post(handler, {
      store: page.store,
      productId: page.productId,
    });

    // extractProduct retries once, then rethrows the LAST error; the zod failure
    // is carried as `cause` (api.ts ~line 270 throws, ~line 314 wraps).
    let caught: unknown;
    try {
      await extractProduct(
        { store: page.store, productId: page.productId },
        CREDENTIALS,
        {
          supabaseUrl: SUPABASE_URL,
          anonKey: ANON_KEY,
          fetcher: async () => freshResponse(payload),
        },
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).cause).toBeInstanceOf(ApiError);
    expect((caught as ApiError).cause?.message).toBe(
      'ShopSift API returned an invalid extraction response.',
    );
  });
});