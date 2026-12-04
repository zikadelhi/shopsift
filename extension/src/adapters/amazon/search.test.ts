import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { observeSearchTiles, parseSearchTiles } from './search';

const fixtureLabelsSchema = z.record(
  z.object({
    store: z.enum(['www.amazon.co.uk', 'www.amazon.com', 'www.amazon.de']),
    category: z.string(),
    sponsored: z.array(z.string()),
    organic: z.array(z.string()),
  }),
);
const fixturesDirectory = resolve(
  process.cwd(),
  'src/adapters/amazon/fixtures',
);

const fixtureLabels = fixtureLabelsSchema.parse(
  JSON.parse(readFileSync(resolve(fixturesDirectory, '.labels.json'), 'utf8')),
);

function documentFrom(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('Amazon search tile parsing', () => {
  it('normalizes valid UK result links to the product URL contract', () => {
    const document = documentFrom(`
      <div data-component-type="s-search-result" data-asin="B012345678">
        <h2><a href="/dp/B012345678?ref=sr_1_1"><span>TV listing</span></a></h2>
      </div>
    `);

    expect(parseSearchTiles(document, 'www.amazon.co.uk')).toEqual([
      {
        productId: 'B012345678',
        store: 'amazon.co.uk',
        url: 'https://amazon.co.uk/dp/B012345678',
        title: 'TV listing',
        priceMinor: null,
        currency: 'GBP',
        rating: null,
        reviewCount: null,
        position: 1,
        sponsored: false,
      },
    ]);
  });

  it('parses price, rating, and review count from a result tile', () => {
    const html = readFileSync(
      resolve(fixturesDirectory, 'uk-tvs.html'),
      'utf8',
    );
    const tile = parseSearchTiles(documentFrom(html), 'www.amazon.co.uk')[0];

    expect(tile).toMatchObject({
      productId: 'UKTV0001',
      priceMinor: 34999,
      currency: 'GBP',
      rating: 4.5,
      reviewCount: 1234,
      sponsored: true,
    });
  });

  it('parses German storefront tiles and euro prices', () => {
    const document = documentFrom(`
      <div data-component-type="s-search-result" data-asin="DE01234567">
        <h2><a href="/dp/DE01234567"><span>German listing</span></a></h2>
        <span class="a-price"><span class="a-offscreen">1.234,56 €</span></span>
      </div>
    `);

    expect(parseSearchTiles(document, 'www.amazon.de')).toMatchObject([
      {
        productId: 'DE01234567',
        store: 'amazon.de',
        url: 'https://amazon.de/dp/DE01234567',
        priceMinor: 123456,
        currency: 'EUR',
      },
    ]);
  });

  it('parses headings wrapped in product links and identifies sponsored links', () => {
    const document = documentFrom(`
      <div data-component-type="s-search-result" data-asin="B012345678">
        <a href="/dp/B012345678"><h2><span>Wallet</span></h2></a>
      </div>
      <div data-component-type="s-search-result" data-asin="B012345679">
        <a href="/sspa/click?sp_csd=abc"><h2><span>Sponsored wallet</span></h2></a>
      </div>
    `);

    expect(parseSearchTiles(document, 'www.amazon.com')).toMatchObject([
      { productId: 'B012345678', title: 'Wallet', sponsored: false },
      { productId: 'B012345679', title: 'Sponsored wallet', sponsored: true },
    ]);
  });

  it('finds the product title after an unlinked brand heading', () => {
    const document = documentFrom(`
      <div data-component-type="s-search-result" data-asin="B012345678">
        <h2>RUNBOX</h2>
        <a href="/dp/B012345678"><h2>Wallet for men</h2></a>
      </div>
    `);

    expect(parseSearchTiles(document, 'www.amazon.com')).toMatchObject([
      { productId: 'B012345678', title: 'Wallet for men', sponsored: false },
    ]);
  });

  it('meets the labeled-fixture sponsored recall and organic precision gates', () => {
    let expectedSponsored = 0;
    let detectedSponsored = 0;
    const falsePositives: string[] = [];

    for (const [fixtureName, labels] of Object.entries(fixtureLabels)) {
      const html = readFileSync(
        resolve(fixturesDirectory, fixtureName),
        'utf8',
      );
      const tiles = parseSearchTiles(documentFrom(html), labels.store);
      const byProductId = new Map(tiles.map((tile) => [tile.productId, tile]));

      for (const productId of labels.sponsored) {
        expectedSponsored += 1;
        if (byProductId.get(productId)?.sponsored) detectedSponsored += 1;
      }

      for (const productId of labels.organic) {
        if (byProductId.get(productId)?.sponsored) {
          falsePositives.push(`${fixtureName}:${productId}`);
        }
      }
    }

    expect(Object.keys(fixtureLabels)).toHaveLength(16);
    expect(detectedSponsored / expectedSponsored).toBeGreaterThanOrEqual(0.95);
    expect(falsePositives).toEqual([]);
  });

  it('skips malformed tiles and unsupported hosts', () => {
    const document = documentFrom(`
      <div data-component-type="s-search-result" data-asin="B012345678">
        <h2>Missing product link</h2>
      </div>
    `);

    expect(parseSearchTiles(document, 'www.amazon.com')).toEqual([]);
    expect(parseSearchTiles(document, 'example.com')).toEqual([]);
  });

  it('reports newly loaded search tiles once after the debounce', async () => {
    const document = documentFrom('<div id="search"></div>');
    const batches: string[][] = [];
    const stop = observeSearchTiles(
      document,
      'www.amazon.com',
      (entries) =>
        batches.push(entries.map(({ element }) => element.dataset.asin ?? '')),
      20,
    );

    document.querySelector('#search')?.insertAdjacentHTML(
      'beforeend',
      `<div data-component-type="s-search-result" data-asin="LATE0001">
        <h2><a href="/dp/LATE0001">Late result</a></h2>
      </div>`,
    );
    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(batches).toEqual([[], ['LATE0001']]);
    stop();
  });
});
