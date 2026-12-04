import type { Store, Tile } from '../../core/types';
import { productHeading, productHeadingLink } from '../../core/productHeading';
import { isSponsoredTile } from './sponsored';
import { queueEvent, isConsentGranted } from '../../core/telemetry';

const SEARCH_TILE_SELECTOR =
  '[data-component-type="s-search-result"][data-asin]';

export interface SearchTileEntry {
  element: HTMLElement;
  tile: Tile | null;
}

export function parseSearchTiles(document: Document, hostname: string): Tile[] {
  const store = getStore(hostname);
  if (!store) return [];

  const start = performance.now();
  const tiles = Array.from(
    document.querySelectorAll<HTMLElement>(SEARCH_TILE_SELECTOR),
  )
    .map((element, index) => parseSearchTile(element, store, index + 1))
    .filter((tile): tile is Tile => tile !== null);
  const duration = Math.round(performance.now() - start);

  if (isConsentGranted()) {
    queueEvent({
      event: 'parse_health',
      at: new Date().toISOString(),
      props: {
        store,
        page_type: 'search',
        success: tiles.length > 0,
        duration_ms: duration,
        selector_count: tiles.length,
        hostname,
      },
    });
  }

  return tiles;
}

export function observeSearchTiles(
  document: Document,
  hostname: string,
  onNewTiles: (entries: SearchTileEntry[]) => void,
  debounceMs = 300,
): () => void {
  const view = document.defaultView;
  const root = document.querySelector('#search') ?? document.body;

  if (!view) {
    throw new Error('The Amazon document has no window to observe.');
  }
  if (!root) {
    throw new Error('The Amazon document has no search results container.');
  }

  const store = getStore(hostname);
  if (!store) throw new Error(`Unsupported Amazon store host: ${hostname}`);
  const processed = new WeakSet<Element>();
  let debounceTimer: number | undefined;

  const processUnseenTiles = () => {
    const entries = Array.from(
      root.querySelectorAll<HTMLElement>(SEARCH_TILE_SELECTOR),
    )
      .map((element, index): SearchTileEntry | null => {
        if (processed.has(element)) return null;

        processed.add(element);
        return {
          element,
          tile: parseSearchTile(element, store, index + 1),
        };
      })
      .filter((entry): entry is SearchTileEntry => entry !== null);

    onNewTiles(entries);
  };

  const observer = new view.MutationObserver(() => {
    if (debounceTimer !== undefined) view.clearTimeout(debounceTimer);
    debounceTimer = view.setTimeout(processUnseenTiles, debounceMs);
  });

  observer.observe(root, { childList: true, subtree: true });
  processUnseenTiles();

  return () => {
    observer.disconnect();
    if (debounceTimer !== undefined) view.clearTimeout(debounceTimer);
  };
}

function getStore(hostname: string): Store | null {
  if (hostname === 'www.amazon.co.uk' || hostname === 'amazon.co.uk')
    return 'amazon.co.uk';
  if (hostname === 'www.amazon.com' || hostname === 'amazon.com')
    return 'amazon.com';
  if (hostname === 'www.amazon.de' || hostname === 'amazon.de')
    return 'amazon.de';
  return null;
}

function parseSearchTile(
  element: HTMLElement,
  store: Store,
  position: number,
): Tile | null {
  const productId = element.dataset.asin?.trim();
  const mainLink = productHeadingLink(element);
  const title = mainLink
    ? productHeading(element, mainLink)?.textContent?.trim()
    : undefined;

  if (!productId || !title || !mainLink) return null;

  return {
    productId,
    store,
    title,
    url: `https://${store}/dp/${encodeURIComponent(productId)}`,
    priceMinor: parsePriceMinor(
      element.querySelector('.a-price[data-a-color="base"] .a-offscreen')
        ?.textContent ??
        element.querySelector('.a-price .a-offscreen')?.textContent,
      store,
    ),
    currency:
      store === 'amazon.co.uk' ? 'GBP' : store === 'amazon.de' ? 'EUR' : 'USD',
    rating: parseRating(
      element.querySelector('.a-icon-alt')?.textContent ??
        element
          .querySelector('[aria-label*="out of 5"]')
          ?.getAttribute('aria-label'),
    ),
    reviewCount: parseReviewCount(
      element.querySelector('a[href*="customerReviews"] .a-size-base')
        ?.textContent ??
        element.querySelector('.s-underline-text')?.textContent,
    ),
    position,
    sponsored: isSponsoredTile(element),
  };
}

function parsePriceMinor(
  priceText: string | null | undefined,
  store: Store,
): number | null {
  if (!priceText) return null;

  if (store === 'amazon.de') {
    const match = priceText.match(/([\d.]+)(?:,(\d{1,2}))?\s*€/);
    if (!match) return null;

    const major = Number(match[1].replaceAll('.', ''));
    const minor = Number((match[2] ?? '').padEnd(2, '0'));
    const amount = major * 100 + minor;
    return Number.isSafeInteger(amount) ? amount : null;
  }

  const symbol = store === 'amazon.co.uk' ? '£' : '$';
  const symbolIndex = priceText.indexOf(symbol);
  if (symbolIndex < 0) return null;

  const match = priceText
    .slice(symbolIndex + symbol.length)
    .match(/^\s*([\d,]+)(?:\.(\d{1,2}))?/);
  if (!match) return null;

  const major = Number(match[1].replaceAll(',', ''));
  const minor = Number((match[2] ?? '').padEnd(2, '0'));
  const amount = major * 100 + minor;

  return Number.isSafeInteger(amount) ? amount : null;
}

function parseRating(ratingText: string | null | undefined): number | null {
  if (!ratingText) return null;

  const match = ratingText.match(/([0-5](?:[.,]\d+)?)/);
  if (!match) return null;

  const rating = Number(match[1].replace(',', '.'));
  return Number.isFinite(rating) && rating <= 5 ? rating : null;
}

function parseReviewCount(
  reviewText: string | null | undefined,
): number | null {
  if (!reviewText) return null;

  const match = reviewText.match(/([\d,.]+)\s*([kKmM])?/);
  if (!match) return null;

  const count = Number(match[1].replaceAll(',', ''));
  const multiplier =
    match[2]?.toLowerCase() === 'm'
      ? 1_000_000
      : match[2]?.toLowerCase() === 'k'
        ? 1_000
        : 1;
  const total = Math.round(count * multiplier);

  return Number.isSafeInteger(total) ? total : null;
}
