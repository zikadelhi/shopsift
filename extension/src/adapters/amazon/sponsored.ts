import { productHeadingLink } from '../../core/productHeading';
import type { AdDisplayMode } from '../../core/messages';

const SPONSORED_LABEL_SELECTOR = [
  '.puis-sponsored-label-text',
  '.s-sponsored-label-text',
  '.s-label-popover-default',
  '[data-component-type="s-sponsored-label-marker"]',
  '[aria-label="Sponsored"]',
  '[data-a-popover]',
].join(',');

const SPONSORED_WIDGET_SELECTOR = [
  '.AdHolder',
  '[data-component-type^="sp-sponsored"]',
  '[data-cel-widget*="sp-sponsored"]',
  '[data-ad-block="true"]',
].join(',');

const SPONSORED_DISCLOSURE_SELECTOR =
  'button[aria-label*="sponsored" i], [role="button"][aria-label*="sponsored" i]';
const SPONSORED_RECOMMENDATION_HEADING = 'Inspired by similar searches';
const MAX_SPONSORED_WIDGET_CARDS = 8;
const SEARCH_TILE_SELECTOR =
  '[data-component-type="s-search-result"][data-asin]';

export function isSponsoredTile(tile: HTMLElement): boolean {
  if (
    tile.matches(SPONSORED_WIDGET_SELECTOR) ||
    tile.closest(SPONSORED_WIDGET_SELECTOR)
  ) {
    return true;
  }
  if (
    isSponsoredRecommendationSection(tile) ||
    isSponsoredCarouselSection(tile)
  ) {
    return true;
  }

  const mainLink = productHeadingLink(tile);
  const href = mainLink?.getAttribute('href')?.toLowerCase() ?? '';
  if (href.includes('/sspa/') || href.includes('sp_csd')) return true;

  const hasSponsoredLabel = Array.from(
    tile.querySelectorAll<HTMLElement>(SPONSORED_LABEL_SELECTOR),
  ).some(
    (label) =>
      isSponsoredDisclosureLabel(label),
  );
  if (hasSponsoredLabel) return true;

  return findSponsoredBlock(tile) !== null;
}

function findSponsoredBlock(tile: HTMLElement): HTMLElement | null {
  let ancestor = tile.parentElement;
  while (ancestor) {
    if (ancestor.matches(SPONSORED_WIDGET_SELECTOR)) return ancestor;
    if (ancestor.id === 'search') break;
    if (
      isSponsoredRecommendationSection(ancestor, tile) ||
      isSponsoredCarouselSection(ancestor, tile)
    ) {
      return ancestor;
    }
    ancestor = ancestor.parentElement;
  }

  return null;
}

function isSponsoredRecommendationSection(
  section: HTMLElement,
  excludedTile?: HTMLElement,
): boolean {
  if (section.id === 'search') return false;
  if (!hasSponsoredRecommendationHeading(section, excludedTile)) return false;
  if (!hasSponsoredDisclosure(section, excludedTile)) return false;
  if (hasNarrowYourSearchHeading(section)) return false;

  return hasBoundedProductSet(section);
}

function isSponsoredCarouselSection(
  section: HTMLElement,
  excludedTile?: HTMLElement,
): boolean {
  if (section.id === 'search') return false;
  if (!hasSponsoredHeading(section, excludedTile)) return false;
  if (!hasSponsoredDisclosure(section, excludedTile)) return false;
  if (hasNarrowYourSearchHeading(section)) return false;
  if (section.querySelector(SEARCH_TILE_SELECTOR)) return false;
  if (!section.querySelector('.a-carousel')) return false;

  return hasBoundedProductSet(section);
}

function hasBoundedProductSet(section: HTMLElement): boolean {
  const productCards = Array.from(section.querySelectorAll<HTMLElement>(
    '.a-carousel-card, [data-asin], .s-result-item',
  ));
  const productAsins = new Set<string>();
  let anonymousCards = 0;
  for (const card of productCards) {
    const asin =
      card.getAttribute('data-asin') ??
      card.querySelector<HTMLElement>('[data-asin]')?.getAttribute('data-asin');
    if (asin) {
      productAsins.add(asin);
      continue;
    }

    if (
      !card.querySelector('.a-carousel-card, [data-asin], .s-result-item')
    ) {
      anonymousCards += 1;
    }
  }
  const productCount = productAsins.size + anonymousCards;

  return (
    productCount > 0 && productCount <= MAX_SPONSORED_WIDGET_CARDS
  );
}

function hasSponsoredHeading(
  section: HTMLElement,
  excludedTile?: HTMLElement,
): boolean {
  return Array.from(
    section.querySelectorAll<HTMLElement>('h1, h2, h3, [role="heading"]'),
  ).some((heading) => {
    const text = heading.textContent?.trim() ?? '';
    return (
      !excludedTile?.contains(heading) &&
      text.length > 0 &&
      text.toLowerCase() !== 'narrow your search'
    );
  });
}

function hasSponsoredRecommendationHeading(
  section: HTMLElement,
  excludedTile?: HTMLElement,
): boolean {
  return Array.from(
    section.querySelectorAll<HTMLElement>('h2, h3, [role="heading"]'),
  ).some(
    (heading) =>
      !excludedTile?.contains(heading) &&
      heading.textContent?.trim() === SPONSORED_RECOMMENDATION_HEADING,
  );
}

function hasNarrowYourSearchHeading(section: HTMLElement): boolean {
  return Array.from(
    section.querySelectorAll<HTMLElement>('h2, h3, [role="heading"]'),
  ).some(
    (heading) =>
      heading.textContent?.trim().toLowerCase() === 'narrow your search',
  );
}

function hasSponsoredDisclosure(
  section: HTMLElement,
  excludedTile?: HTMLElement,
): boolean {
  return (
    Array.from(
      section.querySelectorAll<HTMLElement>(SPONSORED_DISCLOSURE_SELECTOR),
    ).some((disclosure) => !excludedTile?.contains(disclosure)) ||
    Array.from(
      section.querySelectorAll<HTMLElement>(SPONSORED_LABEL_SELECTOR),
    ).some((label) => {
      if (excludedTile?.contains(label)) return false;
      return isSponsoredDisclosureLabel(label);
    })
  );
}

function isSponsoredDisclosureLabel(element: HTMLElement): boolean {
  const label =
    element.getAttribute('aria-label')?.trim() ??
    element.textContent?.trim() ??
    '';
  return (
    /^Sponsored(?:\s*\(\d+\))?$/i.test(label) ||
    /^Gesponsert(?:\s*\(\d+\))?$/i.test(label)
  );
}

export function applySponsoredTreatment(
  tiles: Iterable<HTMLElement>,
  mode: AdDisplayMode,
): void {
  const processedBlocks = new Set<HTMLElement>();
  for (const tile of tiles) {
    if (!isSponsoredTile(tile)) {
      clearSponsoredTreatment(tile);
      continue;
    }

    const block =
      tile.matches(SPONSORED_WIDGET_SELECTOR) ||
      isSponsoredRecommendationSection(tile) ||
      isSponsoredCarouselSection(tile)
      ? null
      : findSponsoredBlock(tile);
    const target = block ?? tile;
    if (processedBlocks.has(target)) continue;
    processedBlocks.add(target);

    if (block) {
      for (const nestedTile of block.querySelectorAll<HTMLElement>(
        '[data-component-type="s-search-result"][data-asin]',
      )) {
        clearSponsoredTreatment(nestedTile);
      }
    }

    const chip = Array.from(target.children).find((child) =>
      child.hasAttribute('data-shopsift-ad-chip'),
    );
    if (mode === 'remove') {
      target.classList.add('shopsift-ad-removed');
      target.classList.remove('shopsift-dimmed');
      chip?.remove();
      continue;
    }

    target.classList.remove('shopsift-ad-removed');
    target.classList.add('shopsift-dimmed');
    if (chip) continue;

    const badge = target.ownerDocument.createElement('span');
    badge.dataset.shopsiftAdChip = 'true';
    badge.className = 'shopsift-ad-chip';
    badge.textContent = 'Ad';
    badge.setAttribute('aria-label', 'Sponsored ad');
    target.prepend(badge);
  }
}

function clearSponsoredTreatment(element: HTMLElement): void {
  element.classList.remove('shopsift-ad-removed', 'shopsift-dimmed');
  Array.from(element.children)
    .find((child) => child.hasAttribute('data-shopsift-ad-chip'))
    ?.remove();
}

export function applySponsoredTreatmentToDocument(
  document: Document,
  mode: AdDisplayMode,
): void {
  const targets = new Set(
    document.querySelectorAll<HTMLElement>(
      `${SPONSORED_WIDGET_SELECTOR}, ${SEARCH_TILE_SELECTOR}`,
    ),
  );
  for (const block of findSponsoredRecommendationSections(document)) {
    targets.add(block);
  }
  for (const block of findSponsoredCarouselSections(document)) {
    targets.add(block);
  }
  applySponsoredTreatment(targets, mode);
}

function findSponsoredRecommendationSections(
  document: Document,
): HTMLElement[] {
  const searchRoot =
    document.querySelector<HTMLElement>('#search') ??
    document.body ??
    document.documentElement;
  const sections = new Set<HTMLElement>();

  for (const heading of searchRoot.querySelectorAll<HTMLElement>(
    'h2, h3, [role="heading"]',
  )) {
    if (
      heading.textContent?.trim().toLowerCase() !==
      SPONSORED_RECOMMENDATION_HEADING.toLowerCase()
    ) {
      continue;
    }

    let ancestor = heading.parentElement;
    while (ancestor && ancestor !== searchRoot) {
      if (isSponsoredRecommendationSection(ancestor)) {
        sections.add(ancestor);
        break;
      }
      ancestor = ancestor.parentElement;
    }
  }

  return [...sections];
}

function findSponsoredCarouselSections(document: Document): HTMLElement[] {
  const searchRoot =
    document.querySelector<HTMLElement>('#search') ??
    document.body ??
    document.documentElement;
  const sections = new Set<HTMLElement>();

  for (const disclosure of searchRoot.querySelectorAll<HTMLElement>(
    `${SPONSORED_DISCLOSURE_SELECTOR}, ${SPONSORED_LABEL_SELECTOR}`,
  )) {
    if (
      disclosure.closest(SEARCH_TILE_SELECTOR) ||
      !isSponsoredDisclosure(disclosure)
    ) {
      continue;
    }

    let ancestor = disclosure.parentElement;
    while (ancestor && ancestor !== searchRoot) {
      if (isSponsoredCarouselSection(ancestor)) {
        sections.add(ancestor);
        break;
      }
      if (hasNarrowYourSearchHeading(ancestor)) break;
      ancestor = ancestor.parentElement;
    }
  }

  return [...sections];
}

function isSponsoredDisclosure(element: HTMLElement): boolean {
  return (
    element.matches(SPONSORED_DISCLOSURE_SELECTOR) ||
    isSponsoredDisclosureLabel(element)
  );
}
