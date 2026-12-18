import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applySponsoredTreatment,
  applySponsoredTreatmentToDocument,
} from './sponsored';
import { parseSearchTiles } from './search';

function documentFrom(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('sponsored listing treatment', () => {
  it('marks ads without changing product links', () => {
    const document = documentFrom(`
      <div data-component-type="s-search-result" data-asin="AD000001">
        <span class="puis-sponsored-label-text">Sponsored</span>
        <h2><a href="/dp/AD000001">Sponsored product</a></h2>
      </div>
    `);
    const tile = document.querySelector<HTMLElement>('[data-asin="AD000001"]');
    if (!tile) throw new Error('Sponsored fixture tile is missing.');
    const link = tile.querySelector('a');
    if (!link) throw new Error('Sponsored fixture link is missing.');

    applySponsoredTreatment([tile], 'mark');

    expect(tile.classList.contains('shopsift-dimmed')).toBe(true);
    expect(
      tile.querySelector('[data-shopsift-ad-chip="true"]')?.textContent,
    ).toBe('Ad');
    expect(tile.querySelector('a')).toBe(link);

    applySponsoredTreatment([tile], 'remove');

    expect(tile.classList.contains('shopsift-dimmed')).toBe(false);
    expect(tile.classList.contains('shopsift-ad-removed')).toBe(true);
    expect(tile.querySelector('[data-shopsift-ad-chip="true"]')).toBeNull();
    expect(tile.querySelector('a')).toBe(link);

    applySponsoredTreatment([tile], 'mark');
    expect(tile.classList.contains('shopsift-ad-removed')).toBe(false);
    expect(tile.classList.contains('shopsift-dimmed')).toBe(true);
    expect(
      tile.querySelector('[data-shopsift-ad-chip="true"]')?.textContent,
    ).toBe('Ad');
  });

  it('leaves organic listings unchanged', () => {
    const document = documentFrom(`
      <div data-component-type="s-search-result" data-asin="ORG00001">
        <h2><a href="/dp/ORG00001">Sponsored-style but organic</a></h2>
      </div>
    `);
    const tile = document.querySelector<HTMLElement>('[data-asin="ORG00001"]');
    if (!tile) throw new Error('Organic fixture tile is missing.');

    applySponsoredTreatment([tile], 'mark');

    expect(tile.classList.contains('shopsift-dimmed')).toBe(false);
    expect(tile.classList.contains('shopsift-ad-removed')).toBe(false);
    expect(tile.querySelector('[data-shopsift-ad-chip="true"]')).toBeNull();

    applySponsoredTreatment([tile], 'remove');
    expect(tile.classList.contains('shopsift-ad-removed')).toBe(false);
  });

  it('treats a sponsored widget without hiding surrounding search content', () => {
    const document = documentFrom(`
      <div id="search">
        <div data-component-type="s-search-result" data-asin="ORG00001">
          <h2><a href="/dp/ORG00001">Organic result</a></h2>
        </div>
        <aside><h2>Narrow your search</h2><button>Wallet type</button></aside>
        <section class="category-sponsored">
          <h2>RFID wallets for men</h2>
          <button aria-label="View Sponsored information or leave ad feedback">
            Sponsored
          </button>
          <div class="a-carousel">
            <div class="a-carousel-card" data-asin="CATAD0001">
              <a href="/dp/CATAD0001">Wallet listing</a>
            </div>
          </div>
        </section>
      </div>
    `);
    const root = document.querySelector<HTMLElement>('#search');
    const organicTile = document.querySelector<HTMLElement>(
      '[data-asin="ORG00001"]',
    );
    const sponsoredBlock = document.querySelector<HTMLElement>(
      '.category-sponsored',
    );
    const narrowYourSearch = document.querySelector<HTMLElement>('aside');
    if (!root || !organicTile || !sponsoredBlock || !narrowYourSearch) {
      throw new Error('Sponsored category fixture is incomplete.');
    }

    applySponsoredTreatmentToDocument(document, 'mark');
    expect(sponsoredBlock.classList.contains('shopsift-dimmed')).toBe(true);
    expect(
      sponsoredBlock.querySelector('[data-shopsift-ad-chip="true"]')
        ?.textContent,
    ).toBe('Ad');
    expect(root.classList.contains('shopsift-dimmed')).toBe(false);
    expect(organicTile.classList.contains('shopsift-dimmed')).toBe(false);
    expect(narrowYourSearch.classList.contains('shopsift-dimmed')).toBe(false);

    applySponsoredTreatmentToDocument(document, 'remove');
    expect(sponsoredBlock.classList.contains('shopsift-ad-removed')).toBe(true);
    expect(root.classList.contains('shopsift-ad-removed')).toBe(false);
    expect(organicTile.classList.contains('shopsift-ad-removed')).toBe(false);
    expect(narrowYourSearch.classList.contains('shopsift-ad-removed')).toBe(
      false,
    );
  });

  it('treats a marker-backed similar-search module with plain ASIN cards', () => {
    const document = documentFrom(`
      <div id="search">
        <aside><h2>Narrow your search</h2><button>Wallet type</button></aside>
        <section class="inspired-searches">
          <h2>Inspired by similar searches</h2>
          <button aria-label="Sponsored information">Sponsored</button>
          <div data-asin="INSPIRED0001"><div data-asin="INSPIRED0001">Wallet 1</div></div>
          <div data-asin="INSPIRED0002"><div data-asin="INSPIRED0002">Wallet 2</div></div>
          <div data-asin="INSPIRED0003"><div data-asin="INSPIRED0003">Wallet 3</div></div>
        </section>
        <div data-component-type="s-search-result" data-asin="ORG00001">
          <h2><a href="/dp/ORG00001">Organic result</a></h2>
        </div>
      </div>
    `);
    const root = document.querySelector<HTMLElement>('#search');
    const section = document.querySelector<HTMLElement>('.inspired-searches');
    const filters = document.querySelector<HTMLElement>('aside');
    const organic = document.querySelector<HTMLElement>(
      '[data-asin="ORG00001"]',
    );
    if (!root || !section || !filters || !organic) {
      throw new Error('Inspired-search fixture is incomplete.');
    }

    applySponsoredTreatmentToDocument(document, 'mark');
    expect(section.classList.contains('shopsift-dimmed')).toBe(true);
    expect(root.classList.contains('shopsift-dimmed')).toBe(false);
    expect(filters.classList.contains('shopsift-dimmed')).toBe(false);
    expect(organic.classList.contains('shopsift-dimmed')).toBe(false);

    applySponsoredTreatmentToDocument(document, 'remove');
    expect(section.classList.contains('shopsift-ad-removed')).toBe(true);
    expect(root.classList.contains('shopsift-ad-removed')).toBe(false);
    expect(filters.classList.contains('shopsift-ad-removed')).toBe(false);
    expect(organic.classList.contains('shopsift-ad-removed')).toBe(false);
  });

  it('dims every product in a sponsored similar-search carousel only', () => {
    const document = documentFrom(
      readFileSync(
        resolve(
          process.cwd(),
          'src/adapters/amazon/fixtures/us-inspired-searches.html',
        ),
        'utf8',
      ),
    );
    const tiles = document.querySelectorAll<HTMLElement>(
      '[data-component-type="s-search-result"][data-asin]',
    );
    const sponsoredSection = document.querySelector('section');

    applySponsoredTreatment(tiles, 'mark');

    expect(sponsoredSection?.classList.contains('shopsift-dimmed')).toBe(true);
    expect(
      sponsoredSection?.querySelectorAll('[data-shopsift-ad-chip="true"]')
        .length,
    ).toBe(1);
    expect(
      document
        .querySelector('[data-asin="USORG0001"]')
        ?.classList.contains('shopsift-dimmed'),
    ).toBe(false);
    expect(
      sponsoredSection?.querySelectorAll(
        '[data-component-type="s-search-result"][data-asin]',
      ).length,
    ).toBe(2);
    expect(
      parseSearchTiles(document, 'www.amazon.com').map(
        ({ productId, sponsored }) => ({ productId, sponsored }),
      ),
    ).toEqual([
      { productId: 'USSPN0001', sponsored: true },
      { productId: 'USSPN0002', sponsored: true },
      { productId: 'USORG0001', sponsored: false },
    ]);
  });

  it('recognises German "Gesponsert" label as sponsored', () => {
    const doc = documentFrom(`<!doctype html>
      <div id="search">
        <div data-component-type="s-search-result" data-asin="DESP0001">
          <span class="puis-sponsored-label-text">Gesponsert</span>
          <h2><a class="a-link-normal s-underline-text s-underline-link-text s-link-style a-text-normal" href="/dp/B0DE0001">Deutsches Produkt</a></h2>
        </div>
        <div data-component-type="s-search-result" data-asin="DEORG0001">
          <h2><a class="a-link-normal s-underline-text s-underline-link-text s-link-style a-text-normal" href="/dp/B0DE0002">Organisch</a></h2>
        </div>
      </div>
    `);

    const tiles = parseSearchTiles(doc, 'www.amazon.de');
    expect(tiles.length).toBe(2);
    expect(
      tiles.map(({ productId, sponsored }) => ({ productId, sponsored })),
    ).toEqual([
      { productId: 'DESP0001', sponsored: true },
      { productId: 'DEORG0001', sponsored: false },
    ]);
  });
});
