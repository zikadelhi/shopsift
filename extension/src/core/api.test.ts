import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractProduct,
  matchProducts,
  requestTimeoutForUrl,
  sendChatTurn,
} from './api';

const credentials = {
  installId: '00000000-0000-4000-8000-000000000001',
  installToken: 'a'.repeat(64),
};
const request = {
  store: 'amazon.co.uk' as const,
  productId: 'TEST0001',
};
const apiOptions = {
  supabaseUrl: 'https://api.example.test',
  anonKey: 'public-key',
};
const chatRequest = {
  chatId: '10000000-0000-4000-8000-000000000001',
  productType: 'tv',
  messages: [
    {
      role: 'user' as const,
      content: 'A TV for a bright living room',
      at: '2026-01-01T00:00:00.000Z',
    },
  ],
  criteria: [],
};

afterEach(() => {
  vi.useRealTimers();
});

describe('ShopSift extraction API client', () => {
  it('uses the long local timeout and the short hosted timeout', () => {
    expect(requestTimeoutForUrl('http://127.0.0.1:54321')).toBe(120_000);
    expect(requestTimeoutForUrl('http://host.docker.internal:54321')).toBe(
      120_000,
    );
    expect(requestTimeoutForUrl('https://api.example.test')).toBe(10_000);
  });

  it('batches local matching requests into at most three products', async () => {
    const criterion = {
      id: 'induction',
      label: 'Induction compatible',
      attribute: 'induction_compatible',
      type: 'boolean' as const,
      operator: '=' as const,
      value: true,
      importance: 'must' as const,
      ticked: true,
    };
    const hash = 'a'.repeat(64);
    const matchRequest = {
      store: 'amazon.co.uk' as const,
      items: Array.from({ length: 4 }, (_, index) => ({
        productId: `B00000000${index}`,
        pageHash: 'b'.repeat(64),
      })),
      criteria: [{ hash, criterion }],
    };
    const fetcher = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as typeof matchRequest;
      return new Response(
        JSON.stringify({
          matches: body.items.map(({ productId }) => ({
            productId,
            matches: {
              [hash]: {
                criterionHash: hash,
                status: 'yes',
                confidence: 0.9,
                evidence: 'Induction compatible',
              },
            },
          })),
        }),
        { status: 200 },
      );
    });

    const result = await matchProducts(matchRequest, credentials, {
      supabaseUrl: 'http://127.0.0.1:54321',
      anonKey: 'public-key',
      timeoutMs: 1_000,
      fetcher,
    });

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      fetcher.mock.calls.map(([, init]) => {
        const body = JSON.parse(String(init?.body)) as typeof matchRequest;
        return body.items.length;
      }),
    ).toEqual([3, 1]);
    expect(result.matches).toHaveLength(4);
  });

  it('retries malformed 200 match JSON and preserves the error if it repeats', async () => {
    const hash = 'a'.repeat(64);
    const matchRequest = {
      store: 'amazon.co.uk' as const,
      items: [{ productId: 'B000000001', pageHash: 'b'.repeat(64) }],
      criteria: [
        {
          hash,
          criterion: {
            id: 'induction',
            label: 'Induction compatible',
            attribute: 'induction_compatible',
            type: 'boolean' as const,
            operator: '=' as const,
            value: true,
            importance: 'must' as const,
            ticked: true,
          },
        },
      ],
    };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('<html>', { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            matches: [
              {
                productId: 'B000000001',
                matches: {
                  [hash]: {
                    criterionHash: hash,
                    status: 'yes',
                    confidence: 1,
                    evidence: 'Induction compatible',
                  },
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );

    await expect(
      matchProducts(matchRequest, credentials, { ...apiOptions, fetcher }),
    ).resolves.toMatchObject({
      matches: [{ productId: 'B000000001' }],
    });
    expect(fetcher).toHaveBeenCalledTimes(2);

    const invalidFetcher = vi.fn<typeof fetch>(
      async () =>
        new Response('<html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
    );
    await expect(
      matchProducts(matchRequest, credentials, {
        ...apiOptions,
        fetcher: invalidFetcher,
      }),
    ).rejects.toThrow(
      'ShopSift API returned invalid JSON (200; text/html; 6 bytes).',
    );
    expect(invalidFetcher).toHaveBeenCalledTimes(2);
  });

  it('does not call the match API when there are no criteria', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(
      matchProducts(
        {
          store: 'amazon.co.uk',
          items: [{ productId: 'B000000001', pageHash: 'b'.repeat(64) }],
          criteria: [],
        },
        credentials,
        { ...apiOptions, fetcher },
      ),
    ).resolves.toEqual({
      matches: [{ productId: 'B000000001', matches: {} }],
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  describe('ShopSift chat API client', () => {
    it('sends an authenticated chat turn and validates its response', async () => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            reply: 'How large is the room?',
            criteria: [],
            productType: 'tv',
            quota: { used: 1, limit: 30 },
          }),
          { status: 200 },
        ),
      );

      await expect(
        sendChatTurn(chatRequest, credentials, { ...apiOptions, fetcher }),
      ).resolves.toMatchObject({
        reply: 'How large is the room?',
        productType: 'tv',
        quota: { used: 1, limit: 30 },
      });

      const [url, init] = fetcher.mock.calls[0] ?? [];
      expect(url).toBe('https://api.example.test/functions/v1/chat');
      expect(new Headers(init?.headers).get('x-install-id')).toBe(
        credentials.installId,
      );
      expect(JSON.parse(String(init?.body))).toEqual(chatRequest);
    });

    it('turns the monthly quota response into a soft-fallback error', async () => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: 'Monthly chat allowance reached',
            quota: { used: 30, limit: 30 },
          }),
          { status: 402 },
        ),
      );

      await expect(
        sendChatTurn(chatRequest, credentials, { ...apiOptions, fetcher }),
      ).rejects.toMatchObject({ name: 'ChatQuotaError', used: 30, limit: 30 });
    });
  });

  it('sends install credentials and accepts a valid cache-miss response', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ cached: false }), { status: 200 }),
      );

    await expect(
      extractProduct(request, credentials, { ...apiOptions, fetcher }),
    ).resolves.toEqual({ cached: false });

    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe('https://api.example.test/functions/v1/extract');
    const headers = new Headers(init?.headers);
    expect(headers.get('x-install-id')).toBe(credentials.installId);
    expect(headers.get('x-install-token')).toBe(credentials.installToken);
    expect(headers.get('apikey')).toBe('public-key');
  });

  it('allows hosted product requests to finish after 10 seconds', async () => {
    vi.useFakeTimers();
    const hash = 'a'.repeat(64);
    const fetcher = vi.fn<typeof fetch>(
      (input, init) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            const body = String(input).endsWith('/extract')
              ? { cached: false }
              : {
                  matches: [
                    {
                      productId: 'TEST0001',
                      matches: {
                        [hash]: {
                          criterionHash: hash,
                          status: 'yes',
                          confidence: 1,
                          evidence: '750 ml',
                        },
                      },
                    },
                  ],
                };
            resolve(new Response(JSON.stringify(body), { status: 200 }));
          }, 16_600);
          init?.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(new DOMException('Aborted', 'AbortError'));
            },
            { once: true },
          );
        }),
    );
    const extraction = extractProduct(request, credentials, {
      ...apiOptions,
      fetcher,
    });
    const matching = matchProducts(
      {
        store: request.store,
        items: [{ productId: request.productId, pageHash: 'b'.repeat(64) }],
        criteria: [
          {
            hash,
            criterion: {
              id: 'capacity',
              label: 'Capacity',
              attribute: 'capacity',
              type: 'number',
              operator: '>=',
              value: 500,
              importance: 'must',
              ticked: true,
            },
          },
        ],
      },
      credentials,
      { ...apiOptions, fetcher },
    );
    const results = Promise.allSettled([extraction, matching]);
    await vi.advanceTimersByTimeAsync(16_600);
    expect(await results).toMatchObject([
      { status: 'fulfilled', value: { cached: false } },
      { status: 'fulfilled', value: { matches: [{ productId: 'TEST0001' }] } },
    ]);
  });

  it('retries one transient network failure', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Network unavailable'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ cached: false }), { status: 200 }),
      );

    await expect(
      extractProduct(request, credentials, { ...apiOptions, fetcher }),
    ).resolves.toEqual({ cached: false });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('retries a successful extraction response with malformed JSON', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('<html>', { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ cached: false }), { status: 200 }),
      );

    await expect(
      extractProduct(request, credentials, { ...apiOptions, fetcher }),
    ).resolves.toEqual({ cached: false });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not retry a rate-limit response', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
        status: 429,
      }),
    );

    await expect(
      extractProduct(request, credentials, { ...apiOptions, fetcher }),
    ).rejects.toMatchObject({ status: 429 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('cancels the in-flight request without retrying when the caller aborts', async () => {
    const fetcher = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise((_, reject) => {
          const signal = init?.signal;
          const rejectIfAborted = () =>
            reject(new DOMException('Aborted', 'AbortError'));
          if (signal?.aborted) {
            rejectIfAborted();
            return;
          }
          signal?.addEventListener('abort', rejectIfAborted, { once: true });
        }),
    );
    const controller = new AbortController();
    const pending = extractProduct(request, credentials, {
      ...apiOptions,
      fetcher,
      signal: controller.signal,
    });

    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    controller.abort();
    await expect(pending).rejects.toThrow(
      'ShopSift API request was cancelled.',
    );
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('keeps the total request within its timeout when an attempt times out', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        }),
    );

    const pending = extractProduct(request, credentials, {
      ...apiOptions,
      timeoutMs: 10,
      fetcher,
    });
    const failure = expect(pending).rejects.toThrow(
      'ShopSift API request timed out after 10 ms.',
    );
    await vi.advanceTimersByTimeAsync(20);
    await failure;

    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
