import { describe, expect, it, vi } from 'vitest';
import {
  createExtractHandler,
  type ExtractDependencies,
  type StoredExtraction,
} from '../../../backend/supabase/functions/_shared/extract-handler';
import { pageHash } from '../../../backend/supabase/functions/_shared/hash';

const pageContent = {
  productId: 'B0TEST1234',
  store: 'amazon.co.uk' as const,
  title: 'Example television',
  bullets: ['4K resolution'],
  rows: [{ key: 'Screen size', value: '55 inches' }],
};

const extractedOutput = {
  specs: [
    {
      key: 'Screen size',
      value: '55',
      unit: 'inches',
      sourceQuote: 'Screen size: 55 inches',
    },
  ],
  mismatches: [],
};

describe('backend extract handler', () => {
  it('authenticates, validates the page hash, and persists valid extraction', async () => {
    const page = { ...pageContent, pageHash: await pageHash(pageContent) };
    const saved: StoredExtraction = {
      title: page.title,
      bullets: page.bullets,
      ...extractedOutput,
      pageHash: page.pageHash,
      extractedAt: '2025-01-01T00:00:00.000Z',
    };
    const deps = makeDependencies({
      extract: vi.fn().mockResolvedValue({
        output: extractedOutput,
        cacheable: true,
      }),
      save: vi.fn().mockResolvedValue(saved),
    });

    const response = await createExtractHandler(deps)(
      postRequest({
        store: page.store,
        productId: page.productId,
        page,
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      cached: false,
      specs: {
        productId: page.productId,
        store: page.store,
        title: page.title,
        specs: extractedOutput.specs,
        pageHash: page.pageHash,
        extractedAt: saved.extractedAt,
      },
      mismatches: [],
    });
    expect(deps.extract).toHaveBeenCalledOnce();
    expect(deps.save).toHaveBeenCalledOnce();
  });

  it('serves a cached extraction without invoking the model', async () => {
    const page = { ...pageContent, pageHash: await pageHash(pageContent) };
    const cached: StoredExtraction = {
      title: page.title,
      bullets: page.bullets,
      ...extractedOutput,
      pageHash: page.pageHash,
      extractedAt: '2025-01-01T00:00:00.000Z',
    };
    const deps = makeDependencies({
      getCached: vi.fn().mockResolvedValue(cached),
    });

    const response = await createExtractHandler(deps)(
      postRequest({
        store: page.store,
        productId: page.productId,
        page,
      }),
    );

    expect(response.status).toBe(200);
    expect((await response.json()).cached).toBe(true);
    expect(deps.extract).not.toHaveBeenCalled();
    expect(deps.save).not.toHaveBeenCalled();
  });

  it('rejects invalid install credentials before rate limiting or cache access', async () => {
    const deps = makeDependencies({
      authenticate: vi.fn().mockResolvedValue(null),
    });

    const response = await createExtractHandler(deps)(
      postRequest({
        store: pageContent.store,
        productId: pageContent.productId,
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
    expect(deps.consumeRateLimit).not.toHaveBeenCalled();
    expect(deps.getCached).not.toHaveBeenCalled();
  });

  it('rejects invalid hashes and rate-limited installs without calling the model', async () => {
    const validPageHash = await pageHash(pageContent);
    const limitedDeps = makeDependencies({
      consumeRateLimit: vi.fn().mockResolvedValue(false),
    });
    const handler = createExtractHandler(limitedDeps);

    const limited = await handler(
      postRequest({
        store: pageContent.store,
        productId: pageContent.productId,
      }),
    );
    expect(limited.status).toBe(429);

    const invalidHashValue =
      '0'.repeat(64) === validPageHash ? '1'.repeat(64) : '0'.repeat(64);
    const invalidHashDeps = makeDependencies();
    const invalidHash = await createExtractHandler(invalidHashDeps)(
      postRequest({
        store: pageContent.store,
        productId: pageContent.productId,
        page: { ...pageContent, pageHash: invalidHashValue },
      }),
    );
    expect(invalidHash.status).toBe(400);
    expect(limitedDeps.extract).not.toHaveBeenCalled();
    expect(invalidHashDeps.extract).not.toHaveBeenCalled();
    expect(invalidHashDeps.getCached).not.toHaveBeenCalled();
  });

  it('does not cache malformed model output', async () => {
    const page = { ...pageContent, pageHash: await pageHash(pageContent) };
    const deps = makeDependencies({
      extract: vi.fn().mockResolvedValue({
        output: { specs: [{ unsupported: true }], mismatches: [] },
        cacheable: true,
      }),
    });

    const response = await createExtractHandler(deps)(
      postRequest({
        store: page.store,
        productId: page.productId,
        page,
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ cached: false });
    expect(deps.save).not.toHaveBeenCalled();
  });
});

function makeDependencies(
  overrides: Partial<ExtractDependencies> = {},
): ExtractDependencies {
  return {
    authenticate: vi
      .fn()
      .mockResolvedValue('00000000-0000-4000-8000-000000000001'),
    consumeRateLimit: vi.fn().mockResolvedValue(true),
    getCached: vi.fn().mockResolvedValue(null),
    extract: vi.fn().mockResolvedValue({
      output: extractedOutput,
      cacheable: true,
    }),
    save: vi.fn(async (_store, _productId, page, output) => ({
      title: page.title,
      bullets: page.bullets,
      ...output,
      pageHash: page.pageHash,
      extractedAt: '2025-01-01T00:00:00.000Z',
    })),
    ...overrides,
  };
}

function postRequest(body: unknown): Request {
  return new Request('https://shopsift.test/functions/v1/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
