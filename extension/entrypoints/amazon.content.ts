import quietModeCss from '../assets/quiet-mode.css?inline';
import { applySponsoredTreatmentToDocument } from '../src/adapters/amazon/sponsored';
import {
  observeSearchTiles,
  type SearchTileEntry,
} from '../src/adapters/amazon/search';
import { parseProductPage } from '../src/adapters/amazon/product';
import {
  apiCredentialsSchema,
  extractProduct,
  matchProducts,
} from '../src/core/api';
import { advisorStorageSchemas } from '../src/core/advisor';
import { createFetchQueue } from '../src/core/fetchQueue';
import { createAdvisorCallout } from '../src/core/callout';
import { criterionHash } from '../src/core/hash';
import {
  adDisplayModeChangedMessageSchema,
  adDisplayModeSchema,
  checkMoreProductsMessageSchema,
  criteriaChangedMessageSchema,
  messageAckResponseSchema,
  openPanelResponseSchema,
  panelVisibilityChangedMessageSchema,
} from '../src/core/messages';
import {
  buildScoreBreakdown,
  hasUnverifiedMustHave,
  MATCH_CONFIDENCE_MIN,
  matchPriceCriterion,
  score,
} from '../src/core/scoring';
import { renderProductAnnotations } from '../src/core/productAnnotations';
import {
  findMissingCriterionMatches,
  matchCacheKey,
} from '../src/core/matchingCache';
import { browser } from 'wxt/browser';
import type {
  CriteriaSet,
  CriterionMatch,
  Mismatch,
  ProductMatch,
  ProductSpecs,
  Score,
  Tile,
} from '../src/core/types';
import type { AdDisplayMode } from '../src/core/messages';

const CAPTCHA_COOLDOWN_KEY = 'amazonCaptchaCooldownUntil';
const CALLOUT_DISMISSED_KEY = 'calloutDismissedByUser';

export default defineContentScript({
  matches: [
    'https://www.amazon.co.uk/s*',
    'https://www.amazon.com/s*',
    'https://www.amazon.de/s*',
  ],
  main(ctx) {
    injectStyles();

    let adDisplayMode: AdDisplayMode = 'mark';
    let receivedAdDisplayModeMessage = false;
    let paused = false;
    let disposed = false;
    let calloutChecked = false;
    let stopObserving: (() => void) | undefined;
    const tileByElement = new WeakMap<Element, Tile>();
    const tileElementsByKey = new Map<string, Set<HTMLElement>>();
    const extractionResults = new Map<
      string,
      { tile: Tile; specs: ProductSpecs; mismatches: Mismatch[] }
    >();
    const matchCache = new Map<string, CriterionMatch>();
    const matchAttemptedKeys = new Set<string>();
    const pendingExtractionKeys = new Set<string>();
    const pendingMatchKeys = new Set<string>();
    const matchErrors = new Set<string>();
    const extractionErrors = new Map<string, string>();
    let activeCriteriaSet: CriteriaSet | null = null;
    let criteriaLoadRevision = 0;
    let scoreRevision = 0;
    let scoreRefreshRequested = false;
    let scoreRefreshRunning = false;

    const connectedElements = (key: string) =>
      [...(tileElementsByKey.get(key) ?? [])].filter(
        (element) => element.isConnected,
      );

    const renderTile = (
      key: string,
      criteria: CriteriaSet['criteria'],
      hashes: Map<string, string>,
    ) => {
      const extraction = extractionResults.get(key);
      if (paused) return null;
      const tile =
        extraction?.tile ??
        [...(tileElementsByKey.get(key) ?? [])]
          .map((element) => tileByElement.get(element))
          .find((entry): entry is Tile => entry !== undefined);
      if (!tile) return null;

      const matches: Record<string, CriterionMatch> = {};
      for (const criterion of criteria) {
        const hash = hashes.get(criterion.id);
        const match = hash
          ? matchCache.get(
              matchCacheKey(tile, extraction?.specs.pageHash ?? '', hash),
            )
          : undefined;
        if (match) matches[match.criterionHash] = match;
      }
      const productMatch: ProductMatch = {
        productId: tile.productId,
        matches,
      };
      const productScore: Score = score(
        tile.productId,
        criteria,
        productMatch,
        hashes,
      );
      const tickedCriteria = criteria.filter((criterion) => criterion.ticked);
      const mustHaveUnverified = hasUnverifiedMustHave(
        criteria,
        productMatch,
        hashes,
      );
      const tooltip = tickedCriteria.length
        ? matchErrors.has(key)
          ? 'The match service could not be reached. Listing scores remain unverified.'
          : tickedCriteria
              .map((criterion) => {
                const hash = hashes.get(criterion.id);
                const match = hash
                  ? matchCache.get(
                      matchCacheKey(
                        tile,
                        extraction?.specs.pageHash ?? '',
                        hash,
                      ),
                    )
                  : undefined;
                const verifiedMatch =
                  match && match.confidence >= MATCH_CONFIDENCE_MIN
                    ? match
                    : undefined;
                const status = verifiedMatch?.status ?? 'unknown';
                return `${criterion.label}: ${status}${
                  verifiedMatch?.evidence
                    ? ` — “${verifiedMatch.evidence}”`
                    : ''
                }`;
              })
              .join('\n')
        : '';
      const mismatches = extraction?.mismatches ?? [];
      const isLoading =
        pendingExtractionKeys.has(key) || pendingMatchKeys.has(key);
      const unverifiedReason =
        !extraction && extractionErrors.has(key)
          ? describeExtractionFailure(extractionErrors.get(key) ?? '')
          : undefined;
      const statusReason = isLoading
        ? 'Checking product specifications'
        : matchErrors.has(key)
          ? 'The match service could not be reached. Listing scores remain unverified.'
          : !extraction
            ? (unverifiedReason ??
              extractionErrors.get(key) ??
              'Specs unverified')
            : null;
      const scoreBreakdown = tickedCriteria.length
        ? buildScoreBreakdown(criteria, productMatch, hashes, {
            specsAvailable: Boolean(extraction),
            loading: isLoading,
            matchUnavailable: matchErrors.has(key),
            statusReason,
          })
        : undefined;

      for (const element of connectedElements(key)) {
        renderProductAnnotations(element, {
          hasTickedCriteria: tickedCriteria.length > 0,
          loading: isLoading,
          score: extraction ? productScore : null,
          mustHaveUnverified,
          unverifiedReason,
          tooltip: extraction
            ? tooltip
            : isLoading
              ? 'Checking product specifications'
              : (extractionErrors.get(key) ?? 'Specs unverified'),
          scoreBreakdown,
          mismatches,
        });
      }
      return extraction ? productScore : null;
    };

    const TILE_BATCH_MS = 50;

    const renderAllTiles = async (
      criteria: CriteriaSet['criteria'],
      hashes: Map<string, string>,
      revision: number,
    ): Promise<Score[]> => {
      const scores: Score[] = [];
      const keys = [...tileElementsByKey.keys()];
      let start = performance.now();
      for (let i = 0; i < keys.length; i++) {
        if (revision !== scoreRevision || disposed || paused) break;
        const key = keys[i];
        if (connectedElements(key).length === 0) continue;
        const productScore = renderTile(key, criteria, hashes);
        if (productScore) scores.push(productScore);
        if (performance.now() - start >= TILE_BATCH_MS) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          start = performance.now();
        }
      }
      return scores;
    };

    const runScorePass = async (revision: number): Promise<void> => {
      const criteriaSet = activeCriteriaSet;
      if (!criteriaSet || paused) return;

      const hashEntries = await Promise.all(
        criteriaSet.criteria.map(
          async (criterion) =>
            [criterion.id, await criterionHash(criterion)] as const,
        ),
      );
      const hashes = new Map(hashEntries);
      if (disposed || paused || ctx.isInvalid || revision !== scoreRevision)
        return;

      const products = [...extractionResults.values()].filter(
        ({ tile }) =>
          connectedElements(`${tile.store}/${tile.productId}`).length > 0,
      );
      const groups = new Map<
        string,
        {
          items: Array<{ productId: string; pageHash: string }>;
          criteria: Array<{
            hash: string;
            criterion: CriteriaSet['criteria'][number];
          }>;
          keys: string[];
        }
      >();

      for (const { tile, specs } of products) {
        for (const criterion of criteriaSet.criteria) {
          if (!criterion.ticked) continue;
          const hash = hashes.get(criterion.id);
          if (!hash) continue;
          const cacheKey = matchCacheKey(tile, specs.pageHash, hash);
          if (matchCache.has(cacheKey)) continue;
          const priceMatch = matchPriceCriterion(tile, criterion, hash);
          if (priceMatch) matchCache.set(cacheKey, priceMatch);
        }

        const missing = findMissingCriterionMatches(
          tile,
          specs.pageHash,
          criteriaSet.criteria,
          hashes,
          matchCache,
          matchAttemptedKeys,
        );
        if (missing.length === 0) continue;

        const groupKey = missing.map(({ hash }) => hash).join(',');
        const group = groups.get(groupKey) ?? {
          items: [],
          criteria: missing,
          keys: [],
        };
        group.items.push({
          productId: tile.productId,
          pageHash: specs.pageHash,
        });
        group.keys.push(`${tile.store}/${tile.productId}`);
        groups.set(groupKey, group);
      }

      for (const group of groups.values()) {
        for (const key of group.keys) pendingMatchKeys.add(key);
      }
      await renderAllTiles(criteriaSet.criteria, hashes, revision);
      if (disposed || paused || ctx.isInvalid || revision !== scoreRevision)
        return;

      for (const group of groups.values()) {
        try {
          if (disposed || paused || ctx.isInvalid) return;
          const stored = await browser.storage.local.get('install');
          const credentials = apiCredentialsSchema.parse(stored.install);
          const firstProduct = products.find(
            ({ tile }) => tile.productId === group.items[0]?.productId,
          );
          if (!firstProduct) {
            throw new Error('A product selected for matching is unavailable.');
          }
          for (const { tile, specs } of products) {
            if (!group.keys.includes(`${tile.store}/${tile.productId}`)) {
              continue;
            }
            for (const { hash } of group.criteria) {
              matchAttemptedKeys.add(matchCacheKey(tile, specs.pageHash, hash));
            }
          }
          const response = await matchProducts(
            {
              store: firstProduct.tile.store,
              items: group.items,
              criteria: group.criteria,
            },
            credentials,
          );
          for (const productMatch of response.matches) {
            const product = products.find(
              ({ tile }) => tile.productId === productMatch.productId,
            );
            if (!product) continue;
            for (const match of Object.values(productMatch.matches)) {
              matchCache.set(
                matchCacheKey(
                  product.tile,
                  product.specs.pageHash,
                  match.criterionHash,
                ),
                match,
              );
            }
            matchErrors.delete(
              `${product.tile.store}/${product.tile.productId}`,
            );
          }
        } catch (error) {
          if (ctx.isInvalid) return;
          console.error('[ShopSift] Could not match visible listings.', error);
          for (const key of group.keys) matchErrors.add(key);
        } finally {
          for (const key of group.keys) pendingMatchKeys.delete(key);
        }
      }

      if (disposed || paused || ctx.isInvalid || revision !== scoreRevision)
        return;
      const renderedScores = await renderAllTiles(
        criteriaSet.criteria,
        hashes,
        revision,
      );
      if (disposed || paused || ctx.isInvalid || revision !== scoreRevision)
        return;
      const scores = criteriaSet.criteria.some((criterion) => criterion.ticked)
        ? renderedScores
        : [];
      void browser.runtime
        .sendMessage({ type: 'SCORES_UPDATED', scores })
        .then((response) => {
          const parsed = messageAckResponseSchema.safeParse(response);
          if (!parsed.success || !parsed.data.ok) {
            throw new Error('The background did not forward listing scores.');
          }
        })
        .catch((error: unknown) => {
          if (ctx.isInvalid) return;
          console.error('[ShopSift] Could not report listing scores.', error);
        });
    };

    const refreshScores = () => {
      if (paused || disposed) return;
      scoreRevision += 1;
      scoreRefreshRequested = true;
      if (scoreRefreshRunning) return;
      scoreRefreshRunning = true;
      void (async () => {
        try {
          while (scoreRefreshRequested) {
            scoreRefreshRequested = false;
            const revision = scoreRevision;
            try {
              await runScorePass(revision);
            } catch (error) {
              if (ctx.isInvalid) return;
              console.error(
                '[ShopSift] Could not calculate listing scores.',
                error,
              );
            }
          }
        } finally {
          scoreRefreshRunning = false;
          if (scoreRefreshRequested) refreshScores();
        }
      })();
    };

    const loadSavedCriteria = async () => {
      const revision = ++criteriaLoadRevision;
      const stored = await browser.storage.local.get([
        'activeProductType',
        'criteriaByType',
      ]);
      const criteriaByType = advisorStorageSchemas.criteriaByType.parse(
        stored.criteriaByType ?? {},
      );
      if (
        stored.activeProductType !== undefined &&
        stored.activeProductType !== null &&
        (typeof stored.activeProductType !== 'string' ||
          !stored.activeProductType.trim())
      ) {
        throw new Error('Saved advisor category is invalid.');
      }
      if (disposed || revision !== criteriaLoadRevision) return;
      const productType = stored.activeProductType;
      activeCriteriaSet =
        typeof productType === 'string'
          ? (criteriaByType[productType] ?? null)
          : null;
      refreshScores();
    };

    const refreshSavedCriteria = () => {
      void loadSavedCriteria().catch((error: unknown) => {
        if (ctx.isInvalid) return;
        console.error(
          '[ShopSift] Could not load saved listing criteria.',
          error,
        );
      });
    };
    const handleCriteriaStorageChange: Parameters<
      typeof browser.storage.onChanged.addListener
    >[0] = (changes, area) => {
      if (
        area === 'local' &&
        (changes.criteriaByType || changes.activeProductType)
      ) {
        refreshSavedCriteria();
      }
    };
    browser.storage.onChanged.addListener(handleCriteriaStorageChange);
    refreshSavedCriteria();

    const queue = createFetchQueue({
      origin: location.origin,
      async lookup(tile, page, signal) {
        const stored = await browser.storage.local.get('install');
        const credentials = apiCredentialsSchema.parse(stored.install);
        return extractProduct(
          {
            store: tile.store,
            productId: tile.productId,
            ...(page ? { page } : {}),
          },
          credentials,
          { signal },
        );
      },
      parsePage: (pageDocument, tile) =>
        parseProductPage(pageDocument, tile.productId, tile.store),
      async readCaptchaCooldownUntil() {
        const stored = await browser.storage.local.get(CAPTCHA_COOLDOWN_KEY);
        const cooldown = stored[CAPTCHA_COOLDOWN_KEY];
        return typeof cooldown === 'number' ? cooldown : 0;
      },
      async writeCaptchaCooldownUntil(until) {
        await browser.storage.local.set({
          [CAPTCHA_COOLDOWN_KEY]: until,
        });
      },
      onVerified(tile, specs, mismatches) {
        const key = `${tile.store}/${tile.productId}`;
        extractionResults.set(key, {
          tile,
          specs,
          mismatches,
        });
        extractionErrors.delete(key);
        pendingExtractionKeys.delete(key);
        renderTile(key, activeCriteriaSet?.criteria ?? [], new Map());
        refreshScores();
        console.info('[ShopSift] Product specifications verified.', {
          productId: tile.productId,
          specsCount: specs.specs.length,
          mismatchesCount: mismatches.length,
        });
      },
      onUnverified(tile, reason) {
        const key = `${tile.store}/${tile.productId}`;
        pendingExtractionKeys.delete(key);
        extractionErrors.set(key, reason);
        renderTile(key, activeCriteriaSet?.criteria ?? [], new Map());
        console.info('[ShopSift] Product specifications unverified.', {
          productId: tile.productId,
          reason,
        });
      },
      onStatus(status) {
        if (disposed || ctx.isInvalid) return;
        void browser.runtime
          .sendMessage({ type: 'SPECS_PROGRESS', ...status })
          .then((response) => {
            const parsed = messageAckResponseSchema.safeParse(response);
            if (!parsed.success || !parsed.data.ok) {
              throw new Error('The background did not save extraction status.');
            }
          })
          .catch((error: unknown) => {
            if (ctx.isInvalid) return;
            console.error(
              '[ShopSift] Could not update extraction progress.',
              error,
            );
          });
      },
    });
    const visibleProducts =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(
            (entries) => {
              if (ctx.isInvalid || paused) return;
              for (const entry of entries) {
                if (!entry.isIntersecting || entry.intersectionRatio < 0.5) {
                  continue;
                }
                const tile = tileByElement.get(entry.target);
                if (tile) {
                  const key = `${tile.store}/${tile.productId}`;
                  pendingExtractionKeys.add(key);
                  renderTile(key, activeCriteriaSet?.criteria ?? [], new Map());
                  queue.enqueue(tile);
                }
                visibleProducts?.unobserve(entry.target);
              }
            },
            { threshold: 0.5, rootMargin: '200px' },
          );

    const processEntries = (entries: SearchTileEntry[]) => {
      if (paused || disposed) return;
      try {
        showFirstRunCallout();
        applySponsoredTreatmentToDocument(document, adDisplayMode);
        if (entries.length === 0) return;
        console.info(
          '[ShopSift] Search tiles',
          entries.flatMap(({ tile }) => (tile ? [tile] : [])),
        );
        for (const { element, tile } of entries) {
          if (!tile || tile.sponsored || !visibleProducts) continue;
          tileByElement.set(element, tile);
          const key = `${tile.store}/${tile.productId}`;
          const elements = tileElementsByKey.get(key) ?? new Set<HTMLElement>();
          elements.add(element);
          tileElementsByKey.set(key, elements);
          visibleProducts.observe(element);
        }
        if (activeCriteriaSet) refreshScores();
      } catch (error) {
        console.error('[ShopSift] Could not process search tiles.', error);
      }
    };

    const startObserving = () => {
      if (disposed || paused || stopObserving) return;

      try {
        stopObserving = observeSearchTiles(
          document,
          location.hostname,
          processEntries,
        );
      } catch (error) {
        console.error(
          '[ShopSift] Could not observe Amazon search tiles.',
          error,
        );
      }
    };

    const clearPageChanges = () => {
      document
        .querySelectorAll<HTMLElement>(
          '.shopsift-dimmed, .shopsift-ad-removed, .shopsift-mismatch, .shopsift-score-anchor',
        )
        .forEach((element) =>
          element.classList.remove(
            'shopsift-dimmed',
            'shopsift-ad-removed',
            'shopsift-mismatch',
            'shopsift-score-anchor',
          ),
        );
      document
        .querySelectorAll<HTMLElement>(
          '[data-shopsift-callout], [data-shopsift-ad-chip], [data-shopsift-product-annotation], .shopsift-fit-badge, .shopsift-mismatch-chip, style[data-shopsift-styles="true"]',
        )
        .forEach((element) => element.remove());
    };

    const setPageVisibility = (visible: boolean) => {
      if (disposed) return;
      if (visible) {
        document
          .querySelectorAll('[data-shopsift-callout]')
          .forEach((callout) => callout.remove());
      }
      if (paused === !visible) return;
      paused = !visible;
      scoreRevision += 1;
      if (!visible) {
        stopObserving?.();
        stopObserving = undefined;
        visibleProducts?.disconnect();
        clearPageChanges();
        return;
      }

      injectStyles();
      applySponsoredTreatmentToDocument(document, adDisplayMode);
      for (const elements of tileElementsByKey.values()) {
        for (const element of elements) {
          if (element.isConnected) visibleProducts?.observe(element);
        }
      }
      startObserving();
      refreshScores();
    };

    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (checkMoreProductsMessageSchema.safeParse(message).success) {
        if (paused || disposed) {
          sendResponse({ ok: false });
          return;
        }
        const tiles = queue.checkMore();
        for (const tile of tiles) {
          const key = `${tile.store}/${tile.productId}`;
          extractionErrors.delete(key);
          pendingExtractionKeys.add(key);
          renderTile(key, activeCriteriaSet?.criteria ?? [], new Map());
        }
        sendResponse({ ok: tiles.length > 0 });
        return;
      }
      const visibility = panelVisibilityChangedMessageSchema.safeParse(message);
      if (visibility.success) {
        setPageVisibility(visibility.data.visible);
        return;
      }

      const criteria = criteriaChangedMessageSchema.safeParse(message);
      if (criteria.success) {
        activeCriteriaSet = criteria.data.set;
        refreshScores();
        return;
      }

      const parsed = adDisplayModeChangedMessageSchema.safeParse(message);
      if (!parsed.success) return;

      receivedAdDisplayModeMessage = true;
      adDisplayMode = parsed.data.mode;
      try {
        if (!paused) {
          applySponsoredTreatmentToDocument(document, adDisplayMode);
        }
      } catch (error) {
        console.error(
          '[ShopSift] Could not update sponsored listing display.',
          error,
        );
      }
    });

    function showFirstRunCallout(): void {
      if (
        paused ||
        calloutChecked ||
        document.querySelector('[data-shopsift-callout]')
      ) {
        return;
      }
      calloutChecked = true;

      void browser.storage.local
        .get(CALLOUT_DISMISSED_KEY)
        .then((stored) => {
          if (stored[CALLOUT_DISMISSED_KEY] === true || disposed || paused)
            return;
          const callout = createAdvisorCallout(document, {
            async openPanel() {
              const response = await browser.runtime.sendMessage({
                type: 'OPEN_PANEL',
              });
              const parsed = openPanelResponseSchema.safeParse(response);
              return parsed.success && parsed.data.ok;
            },
            async dismiss() {
              await browser.storage.local.set({
                [CALLOUT_DISMISSED_KEY]: true,
              });
            },
          });
          const results = document.querySelector('#search');
          if (results) {
            results.prepend(callout);
          } else {
            (document.body ?? document.documentElement).prepend(callout);
          }
        })
        .catch((error: unknown) => {
          if (ctx.isInvalid) return;
          console.error(
            '[ShopSift] Could not show the advisor callout.',
            error,
          );
        });
    }

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      if (ctx.isValid) {
        browser.storage.onChanged.removeListener(handleCriteriaStorageChange);
      }
      visibleProducts?.disconnect();
      stopObserving?.();
      queue.cancel();
    };
    ctx.onInvalidated(dispose);
    window.addEventListener('pagehide', dispose, { once: true });

    void browser.storage.sync
      .get('adDisplayMode')
      .then((stored) => {
        if (
          !receivedAdDisplayModeMessage &&
          stored.adDisplayMode !== undefined
        ) {
          adDisplayMode = adDisplayModeSchema.parse(stored.adDisplayMode);
        }
        startObserving();
      })
      .catch((error: unknown) => {
        if (ctx.isInvalid) return;
        console.error(
          '[ShopSift] Could not read the sponsored listing display setting.',
          error,
        );
        startObserving();
      });
  },
});

function injectStyles(): void {
  if (document.querySelector('style[data-shopsift-styles="true"]')) return;

  const style = document.createElement('style');
  style.dataset.shopsiftStyles = 'true';
  style.textContent = quietModeCss;
  (document.head ?? document.documentElement).append(style);
}

function describeExtractionFailure(reason: string): string {
  switch (reason) {
    case 'Per-search product page fetch limit reached':
      return 'Check limit reached. Open ShopSift settings to check more.';
    case 'CAPTCHA detected':
    case 'CAPTCHA cooldown':
      return 'Amazon requested verification; checks are paused.';
    default:
      return 'Product details could not be verified.';
  }
}
