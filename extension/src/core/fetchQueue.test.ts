import { describe, expect, it, vi } from 'vitest';
import { createFetchQueue } from './fetchQueue';
import type { ProductSpecs, RawProductPage, Tile } from './types';

const specs: ProductSpecs = {
  productId: 'B0TEST1234',
  store: 'amazon.co.uk',
  title: 'Example product',
  specs: [],
  pageHash: 'a'.repeat(64),
  extractedAt: '2025-01-01T00:00:00.000Z',
};

describe('visible-product fetch queue', () => {
  it('uses cached specifications without fetching a product page', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const onVerified = vi.fn();
    const queue = createFetchQueue({
      origin: 'https://www.amazon.co.uk',
      lookup: vi.fn().mockResolvedValue({
        cached: true,
        specs,
        mismatches: [],
      }),
      parsePage: vi.fn(),
      readCaptchaCooldownUntil: vi.fn().mockResolvedValue(0),
      writeCaptchaCooldownUntil: vi.fn(),
      onVerified,
      onUnverified: vi.fn(),
      onStatus: vi.fn(),
      fetcher,
    });

    queue.enqueue(makeTile());
    await vi.waitFor(() => expect(onVerified).toHaveBeenCalledOnce());

    expect(fetcher).not.toHaveBeenCalled();
    expect(onVerified).toHaveBeenCalledWith(makeTile(), specs, []);
  });

  it('does not pace cache hits but spaces product-page fetch starts', async () => {
    vi.useFakeTimers();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(() =>
        Promise.resolve(new Response('<html></html>', { status: 200 })),
      );
    const lookup = vi
      .fn()
      .mockResolvedValueOnce({ cached: true, specs, mismatches: [] })
      .mockResolvedValue({ cached: false, specs, mismatches: [] });
    const queue = createFetchQueue({
      origin: 'https://www.amazon.co.uk',
      lookup,
      parsePage: vi.fn().mockResolvedValue({
        productId: 'B0TEST1234',
        store: 'amazon.co.uk',
        title: 'Example product',
        bullets: [],
        rows: [],
        pageHash: 'b'.repeat(64),
      }),
      readCaptchaCooldownUntil: vi.fn().mockResolvedValue(0),
      writeCaptchaCooldownUntil: vi.fn(),
      onVerified: vi.fn(),
      onUnverified: vi.fn(),
      onStatus: vi.fn(),
      fetcher,
    });

    try {
      queue.enqueue(makeTile());
      queue.enqueue(makeTile('B0TEST5678'));
      queue.enqueue(makeTile('B0TEST9012'));
      await vi.advanceTimersByTimeAsync(0);
      expect(fetcher).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(699);
      expect(fetcher).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      queue.cancel();
      vi.useRealTimers();
    }
  });

  it('fetches same-origin product pages with credentials after a cache miss', async () => {
    const page = {
      productId: 'B0TEST1234',
      store: 'amazon.co.uk' as const,
      title: 'Example product',
      bullets: [],
      rows: [],
      pageHash: 'b'.repeat(64),
    };
    const lookup = vi
      .fn()
      .mockResolvedValueOnce({ cached: false })
      .mockResolvedValueOnce({
        cached: false,
        specs,
        mismatches: [],
      });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('<html></html>', { status: 200 }));
    const parsePage = vi.fn().mockResolvedValue(page);
    const onVerified = vi.fn();
    const queue = createFetchQueue({
      origin: 'https://www.amazon.co.uk',
      lookup,
      parsePage,
      readCaptchaCooldownUntil: vi.fn().mockResolvedValue(0),
      writeCaptchaCooldownUntil: vi.fn(),
      onVerified,
      onUnverified: vi.fn(),
      onStatus: vi.fn(),
      fetcher,
      minStartSpacingMs: 0,
    });

    queue.enqueue(makeTile());
    await vi.waitFor(() => expect(onVerified).toHaveBeenCalledOnce());

    expect(String(fetcher.mock.calls[0]?.[0])).toBe(
      'https://www.amazon.co.uk/dp/B0TEST1234',
    );
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      credentials: 'include',
      redirect: 'follow',
    });
    expect(parsePage).toHaveBeenCalledOnce();
    expect(parsePage.mock.calls[0]?.[0].nodeType).toBe(9);
    expect(parsePage.mock.calls[0]?.[1]).toEqual(makeTile());
    expect(lookup).toHaveBeenNthCalledWith(
      2,
      makeTile(),
      page,
      expect.any(AbortSignal),
    );
  });

  it('pauses queued work for ten minutes when a CAPTCHA page is returned', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('<form action="/errors/validateCaptcha"></form>', {
        status: 200,
      }),
    );
    const writeCooldown = vi.fn();
    const onUnverified = vi.fn();
    const queue = createFetchQueue({
      origin: 'https://www.amazon.co.uk',
      lookup: vi.fn().mockResolvedValue({ cached: false }),
      parsePage: vi.fn(),
      readCaptchaCooldownUntil: vi.fn().mockResolvedValue(0),
      writeCaptchaCooldownUntil: writeCooldown,
      onVerified: vi.fn(),
      onUnverified,
      onStatus: vi.fn(),
      fetcher,
    });

    queue.enqueue(makeTile());
    queue.enqueue(makeTile('B0TEST5678'));
    await vi.waitFor(() => expect(onUnverified).toHaveBeenCalledTimes(2));

    expect(writeCooldown).toHaveBeenCalledWith(expect.any(Number));
    expect(fetcher).toHaveBeenCalledOnce();
    expect(onUnverified).toHaveBeenCalledWith(makeTile(), 'CAPTCHA detected');
    expect(onUnverified).toHaveBeenCalledWith(
      makeTile('B0TEST5678'),
      'CAPTCHA cooldown',
    );
  });

  it('stops at the per-search product-page fetch limit', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('<html></html>', { status: 200 }));
    const lookup = vi.fn(
      async (_tile: Tile, page: RawProductPage | undefined) =>
        page ? { cached: false, specs, mismatches: [] } : { cached: false },
    );
    const onUnverified = vi.fn();
    const queue = createFetchQueue({
      origin: 'https://www.amazon.co.uk',
      lookup,
      parsePage: vi.fn().mockResolvedValue({
        productId: 'B0TEST1234',
        store: 'amazon.co.uk',
        title: 'Example product',
        bullets: [],
        rows: [],
        pageHash: 'b'.repeat(64),
      }),
      readCaptchaCooldownUntil: vi.fn().mockResolvedValue(0),
      writeCaptchaCooldownUntil: vi.fn(),
      onVerified: vi.fn(),
      onUnverified,
      onStatus: vi.fn(),
      fetcher,
      minStartSpacingMs: 0,
      maxProductPageFetches: 1,
    });

    queue.enqueue(makeTile());
    queue.enqueue(makeTile('B0TEST5678'));
    await vi.waitFor(() => expect(onUnverified).toHaveBeenCalledOnce());

    expect(fetcher).toHaveBeenCalledOnce();
    expect(onUnverified).toHaveBeenCalledWith(
      makeTile('B0TEST5678'),
      'Per-search product page fetch limit reached',
    );
  });

  it('limits uncached searches to five serial product-page requests by default', async () => {
    let activeRequests = 0;
    let maxActiveRequests = 0;
    const fetcher = vi.fn<typeof fetch>(() => {
      activeRequests += 1;
      maxActiveRequests = Math.max(maxActiveRequests, activeRequests);
      return new Promise((resolve) => {
        setTimeout(() => {
          activeRequests -= 1;
          resolve(new Response('<html></html>', { status: 200 }));
        }, 0);
      });
    });
    const lookup = vi.fn(
      async (_tile: Tile, page: RawProductPage | undefined) =>
        page ? { cached: false, specs, mismatches: [] } : { cached: false },
    );
    const onUnverified = vi.fn();
    const queue = createFetchQueue({
      origin: 'https://www.amazon.co.uk',
      lookup,
      parsePage: vi.fn().mockResolvedValue({
        productId: 'B0TEST1234',
        store: 'amazon.co.uk',
        title: 'Example product',
        bullets: [],
        rows: [],
        pageHash: 'b'.repeat(64),
      }),
      readCaptchaCooldownUntil: vi.fn().mockResolvedValue(0),
      writeCaptchaCooldownUntil: vi.fn(),
      onVerified: vi.fn(),
      onUnverified,
      onStatus: vi.fn(),
      fetcher,
      minStartSpacingMs: 0,
    });

    for (let index = 0; index < 6; index += 1) {
      queue.enqueue(makeTile(`B0TEST000${index}`));
    }

    try {
      await vi.waitFor(() => expect(onUnverified).toHaveBeenCalledOnce());
      expect(fetcher).toHaveBeenCalledTimes(5);
      expect(maxActiveRequests).toBe(1);
      expect(onUnverified).toHaveBeenCalledWith(
        makeTile('B0TEST0005'),
        'Per-search product page fetch limit reached',
      );
    } finally {
      queue.cancel();
    }
  });

  it('only checks deferred products in explicit batches of at most five', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(
        async () => new Response('<html></html>', { status: 200 }),
      );
    const onStatus = vi.fn();
    const queue = createFetchQueue({
      origin: 'https://www.amazon.co.uk',
      lookup: vi.fn(async (_tile, page) =>
        page ? { cached: false, specs, mismatches: [] } : { cached: false },
      ),
      parsePage: vi.fn().mockResolvedValue({
        productId: 'B0TEST1234',
        store: 'amazon.co.uk',
        title: 'Example product',
        bullets: [],
        rows: [],
        pageHash: 'b'.repeat(64),
      }),
      readCaptchaCooldownUntil: vi.fn().mockResolvedValue(0),
      writeCaptchaCooldownUntil: vi.fn(),
      onVerified: vi.fn(),
      onUnverified: vi.fn(),
      onStatus,
      fetcher,
      minStartSpacingMs: 0,
      maxProductPageFetches: 1,
    });
    try {
      for (let index = 0; index < 8; index += 1) {
        queue.enqueue(makeTile(`B0TEST000${index}`));
      }
      await vi.waitFor(() =>
        expect(onStatus).toHaveBeenLastCalledWith({
          loading: 0,
          verified: 1,
          unverified: 7,
          deferred: 7,
        }),
      );
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(queue.checkMore()).toHaveLength(5);
      expect(queue.checkMore()).toHaveLength(0);
      await vi.waitFor(() =>
        expect(onStatus).toHaveBeenLastCalledWith({
          loading: 0,
          verified: 6,
          unverified: 2,
          deferred: 2,
        }),
      );
      expect(fetcher).toHaveBeenCalledTimes(6);
      expect(queue.checkMore()).toHaveLength(2);
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(8));
    } finally {
      queue.cancel();
    }
  });

  it('stops an explicitly requested batch when Amazon returns a CAPTCHA', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('<html></html>', { status: 200 }))
      .mockResolvedValueOnce(
        new Response('<form action="/errors/validateCaptcha"></form>', {
          status: 200,
        }),
      );
    const onStatus = vi.fn();
    const onUnverified = vi.fn();
    const queue = createFetchQueue({
      origin: 'https://www.amazon.co.uk',
      lookup: vi.fn(async (_tile, page) =>
        page ? { cached: false, specs, mismatches: [] } : { cached: false },
      ),
      parsePage: vi.fn().mockResolvedValue({
        productId: 'B0TEST1234',
        store: 'amazon.co.uk',
        title: 'Example product',
        bullets: [],
        rows: [],
        pageHash: 'b'.repeat(64),
      }),
      readCaptchaCooldownUntil: vi.fn().mockResolvedValue(0),
      writeCaptchaCooldownUntil: vi.fn(),
      onVerified: vi.fn(),
      onUnverified,
      onStatus,
      fetcher,
      minStartSpacingMs: 0,
      maxProductPageFetches: 1,
    });
    try {
      for (let index = 0; index < 8; index += 1) {
        queue.enqueue(makeTile(`B0TEST000${index}`));
      }
      await vi.waitFor(() =>
        expect(onStatus).toHaveBeenLastCalledWith({
          loading: 0,
          verified: 1,
          unverified: 7,
          deferred: 7,
        }),
      );
      expect(queue.checkMore()).toHaveLength(5);
      await vi.waitFor(() =>
        expect(onUnverified).toHaveBeenCalledWith(
          makeTile('B0TEST0002'),
          'CAPTCHA cooldown',
        ),
      );
      expect(fetcher).toHaveBeenCalledTimes(2);
      await vi.waitFor(() =>
        expect(onStatus).toHaveBeenLastCalledWith({
          loading: 0,
          verified: 1,
          unverified: 7,
          deferred: 2,
        }),
      );
      expect(queue.checkMore()).toHaveLength(0);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      queue.cancel();
    }
  });
});

function makeTile(productId = 'B0TEST1234'): Tile {
  return {
    productId,
    store: 'amazon.co.uk',
    url: `https://www.amazon.co.uk/dp/${productId}`,
    title: 'Example product',
    priceMinor: null,
    currency: 'GBP',
    rating: null,
    reviewCount: null,
    position: 1,
    sponsored: false,
  };
}
