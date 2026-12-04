import type { ExtractResponse } from './api';
import { queueEvent } from './telemetry';
import type { Mismatch, ProductSpecs, RawProductPage, Tile } from './types';

const MAX_CONCURRENT_JOBS = 1;
const MIN_START_SPACING_MS = 700;
const MAX_PRODUCT_PAGE_FETCHES = 5;
const CAPTCHA_COOLDOWN_MS = 10 * 60 * 1000;

export interface FetchQueueStatus {
  loading: number;
  verified: number;
  unverified: number;
  deferred: number;
}

export interface FetchQueueOptions {
  origin: string;
  lookup(
    tile: Tile,
    page: RawProductPage | undefined,
    signal: AbortSignal,
  ): Promise<ExtractResponse>;
  parsePage(document: Document, tile: Tile): Promise<RawProductPage>;
  readCaptchaCooldownUntil(): Promise<number>;
  writeCaptchaCooldownUntil(until: number): Promise<void>;
  onVerified(tile: Tile, specs: ProductSpecs, mismatches: Mismatch[]): void;
  onUnverified(tile: Tile, reason: string): void;
  onStatus(status: FetchQueueStatus): void;
  fetcher?: typeof fetch;
  now?: () => number;
  minStartSpacingMs?: number;
  maxProductPageFetches?: number;
}

export interface FetchQueue {
  enqueue(tile: Tile): void;
  checkMore(): Tile[];
  cancel(): void;
}

export function createFetchQueue(options: FetchQueueOptions): FetchQueue {
  const pending: Tile[] = [];
  const queuedKeys = new Set<string>();
  const completedKeys = new Set<string>();
  const active = new Map<AbortController, Tile>();
  const now = options.now ?? Date.now;
  const fetcher = options.fetcher ?? fetch;
  const minStartSpacingMs = options.minStartSpacingMs ?? MIN_START_SPACING_MS;
  let maxProductPageFetches =
    options.maxProductPageFetches ?? MAX_PRODUCT_PAGE_FETCHES;
  const deferred = new Map<string, Tile>();
  let pageFetchCount = 0;
  let verified = 0;
  let unverified = 0;
  let lastPageFetchStartedAt = Number.NEGATIVE_INFINITY;
  let cooldownUntil = 0;
  let pageFetchGate = Promise.resolve();
  let cancelled = false;

  const status = (): FetchQueueStatus => ({
    loading: pending.length + active.size,
    verified,
    unverified,
    deferred: deferred.size,
  });

  const notifyStatus = () => {
    try {
      options.onStatus(status());
    } catch (error) {
      console.error('[ShopSift] Could not report extraction progress.', error);
    }
  };

  const markUnverified = (tile: Tile, reason: string) => {
    const key = tileKey(tile);
    if (completedKeys.has(key)) return;
    completedKeys.add(key);
    unverified += 1;
    try {
      options.onUnverified(tile, reason);
    } catch (error) {
      console.error(
        '[ShopSift] Could not report an unverified product.',
        error,
      );
    }
    notifyStatus();
  };

  const markVerified = (
    tile: Tile,
    specs: ProductSpecs,
    mismatches: Mismatch[],
  ) => {
    const key = tileKey(tile);
    if (completedKeys.has(key)) return;
    options.onVerified(tile, specs, mismatches);
    completedKeys.add(key);
    verified += 1;
    notifyStatus();
  };

  const activateCaptchaCooldown = async (captchaTile: Tile) => {
    cooldownUntil = now() + CAPTCHA_COOLDOWN_MS;
    try {
      await options.writeCaptchaCooldownUntil(cooldownUntil);
    } catch (error) {
      console.error(
        '[ShopSift] Could not persist the CAPTCHA cooldown.',
        error,
      );
    }

    // Send extension_health event for CAPTCHA detection
    queueEvent({
      event: 'extension_health',
      at: new Date().toISOString(),
      props: {
        action: 'captcha_detected',
        store: captchaTile.store,
        productId: captchaTile.productId,
        cooldownMs: CAPTCHA_COOLDOWN_MS,
      },
    });

    markUnverified(captchaTile, 'CAPTCHA detected');
    pending.splice(0).forEach((tile) => {
      markUnverified(tile, 'CAPTCHA cooldown');
    });
    for (const [controller, tile] of active) {
      if (tileKey(tile) !== tileKey(captchaTile)) {
        markUnverified(tile, 'CAPTCHA cooldown');
      }
      controller.abort();
    }
    notifyStatus();
  };

  const currentCooldownUntil = async (): Promise<number> => {
    if (cooldownUntil > now()) return cooldownUntil;
    const storedUntil = await options.readCaptchaCooldownUntil();
    cooldownUntil = Number.isFinite(storedUntil) ? storedUntil : 0;
    return cooldownUntil;
  };

  const processTile = async (
    tile: Tile,
    signal: AbortSignal,
  ): Promise<void> => {
    const storedCooldown = await currentCooldownUntil();
    if (signal.aborted || cancelled) return;
    if (storedCooldown > now()) {
      markUnverified(tile, 'CAPTCHA cooldown');
      return;
    }

    const cached = await options.lookup(tile, undefined, signal);
    if (signal.aborted || cancelled) return;
    if (cached.cached && cached.specs && cached.mismatches) {
      markVerified(tile, cached.specs, cached.mismatches);
      return;
    }

    if (pageFetchCount >= maxProductPageFetches) {
      // Send extension_health event for fetch limit
      queueEvent({
        event: 'extension_health',
        at: new Date().toISOString(),
        props: {
          action: 'fetch_limit_reached',
          store: tile.store,
          productId: tile.productId,
          pageFetchCount,
          maxProductPageFetches,
        },
      });
      deferred.set(tileKey(tile), tile);
      markUnverified(tile, 'Per-search product page fetch limit reached');
      return;
    }
    const pageFetch = await fetchProductPage(tile, signal);
    if (!pageFetch) return;
    const response = await pageFetch.response;
    if (signal.aborted || cancelled) return;

    const html = await response.text();
    const productDocument = new DOMParser().parseFromString(html, 'text/html');
    if (isCaptchaResponse(response.url || pageFetch.url, productDocument)) {
      await activateCaptchaCooldown(tile);
      return;
    }
    if (!response.ok) {
      throw new Error(`Amazon product fetch failed (${response.status}).`);
    }

    const page = await options.parsePage(productDocument, tile);
    if (signal.aborted || cancelled) return;
    const extracted = await options.lookup(tile, page, signal);
    if (signal.aborted || cancelled) return;
    if (!extracted.specs || !extracted.mismatches) {
      markUnverified(tile, 'Product specifications are unavailable');
      return;
    }
    markVerified(tile, extracted.specs, extracted.mismatches);
  };

  const fetchProductPage = async (
    tile: Tile,
    signal: AbortSignal,
  ): Promise<{ response: Promise<Response>; url: string } | null> => {
    let releaseGate = () => {};
    const previousGate = pageFetchGate;
    pageFetchGate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    await previousGate;

    try {
      const delay = Math.max(
        0,
        minStartSpacingMs - (now() - lastPageFetchStartedAt),
      );
      if (delay > 0) {
        const completed = await waitForDelay(delay, signal);
        if (!completed) return null;
      }
      if (signal.aborted || cancelled) return null;
      if (pageFetchCount >= maxProductPageFetches) {
        // Send extension_health event for fetch limit
        queueEvent({
          event: 'extension_health',
          at: new Date().toISOString(),
          props: {
            action: 'fetch_limit_reached',
            store: tile.store,
            productId: tile.productId,
            pageFetchCount,
            maxProductPageFetches,
          },
        });
        markUnverified(tile, 'Per-search product page fetch limit reached');
        return null;
      }

      pageFetchCount += 1;
      lastPageFetchStartedAt = now();
      const productUrl = new URL(
        `/dp/${encodeURIComponent(tile.productId)}`,
        options.origin,
      );
      return {
        response: fetcher(productUrl, {
          credentials: 'include',
          redirect: 'follow',
          signal,
        }),
        url: productUrl.href,
      };
    } finally {
      releaseGate();
    }
  };

  const drain = () => {
    if (cancelled || pending.length === 0) return;
    if (active.size >= MAX_CONCURRENT_JOBS) return;

    const tile = pending.shift();
    if (!tile) return;

    const controller = new AbortController();
    active.set(controller, tile);
    notifyStatus();

    void processTile(tile, controller.signal)
      .catch((error: unknown) => {
        if (controller.signal.aborted || cancelled) return;
        console.error('[ShopSift] Product extraction failed.', error);
        // Send parse_failure event
        queueEvent({
          event: 'parse_failure',
          at: new Date().toISOString(),
          props: {
            action: 'product_fetch',
            store: tile.store,
            productId: tile.productId,
            error: error instanceof Error ? error.message : String(error),
          },
        });
        markUnverified(tile, 'Product specifications are unavailable');
      })
      .finally(() => {
        active.delete(controller);
        notifyStatus();
        drain();
      });

    drain();
  };

  return {
    enqueue(tile) {
      const key = tileKey(tile);
      if (cancelled || queuedKeys.has(key)) return;
      queuedKeys.add(key);
      pending.push(tile);
      notifyStatus();
      drain();
    },
    checkMore() {
      if (
        cancelled ||
        active.size > 0 ||
        pending.length > 0 ||
        cooldownUntil > now()
      )
        return [];
      const tiles = [...deferred.values()].slice(0, MAX_PRODUCT_PAGE_FETCHES);
      maxProductPageFetches += tiles.length;
      for (const tile of tiles) {
        const key = tileKey(tile);
        deferred.delete(key);
        completedKeys.delete(key);
        queuedKeys.delete(key);
        unverified -= 1;
        queuedKeys.add(key);
        pending.push(tile);
      }
      notifyStatus();
      drain();
      return tiles;
    },
    cancel() {
      cancelled = true;
      pending.length = 0;
      for (const controller of active.keys()) controller.abort();
      notifyStatus();
    },
  };
}

function isCaptchaResponse(url: string, document: Document): boolean {
  if (/\/errors\/validatecaptcha(?:[/?#]|$)/i.test(url)) return true;
  return Array.from(document.forms).some((form) =>
    /validatecaptcha/i.test(form.action),
  );
}

function tileKey(tile: Tile): string {
  return `${tile.store}/${tile.productId}`;
}

function waitForDelay(delayMs: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve(true);
    }, delayMs);
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      resolve(false);
    };
    signal.addEventListener('abort', abort, { once: true });
  });
}
