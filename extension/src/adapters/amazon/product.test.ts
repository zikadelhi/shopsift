import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageHash } from '../../core/hash';
import type { Store } from '../../core/types';
import { parseProductPage } from './product';

const fixturesDirectory = resolve(
  process.cwd(),
  'src/adapters/amazon/fixtures',
);
const fixtureFiles = [
  'product-tvs.html',
  'product-frying-pans.html',
  'product-running-shoes.html',
  'product-tshirts.html',
  'product-headphones.html',
  'product-laptops.html',
  'product-de-frying-pans.html',
  'product-de-english.html',
];

function documentFrom(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('Amazon product page parsing', () => {
  it('parses 30 products across six categories with required source data', async () => {
    let fixtureCount = 0;
    let completeFixtureCount = 0;
    const categories = new Set<string>();

    for (const fixtureFile of fixtureFiles) {
      const fixtureDocument = documentFrom(
        readFileSync(resolve(fixturesDirectory, fixtureFile), 'utf8'),
      );
      const templates = fixtureDocument.querySelectorAll<HTMLTemplateElement>(
        'template[data-product-id][data-store][data-category]',
      );

      for (const template of templates) {
        fixtureCount += 1;
        categories.add(template.dataset.category ?? '');
        const storeValue = template.dataset.store;
        if (
          storeValue !== 'amazon.co.uk' &&
          storeValue !== 'amazon.com' &&
          storeValue !== 'amazon.de'
        ) {
          throw new Error(`Unknown fixture store: ${storeValue ?? 'missing'}`);
        }
        const store: Store = storeValue;
        const page = await parseProductPage(
          documentFrom(template.innerHTML),
          template.dataset.productId ?? '',
          store,
        );

        if (page.title && page.bullets.length >= 3 && page.rows.length >= 5) {
          completeFixtureCount += 1;
        }
        expect(page.pageHash).toBe(await pageHash(page));
      }
    }

    expect(fixtureCount).toBe(37);
    expect(categories.size).toBeGreaterThanOrEqual(6);
    expect(completeFixtureCount / fixtureCount).toBeGreaterThanOrEqual(0.9);
  });

  it('caps bullets, deduplicates rows, and excludes non-spec personal data', async () => {
    const bullets = Array.from(
      { length: 20 },
      (_, index) =>
        `<li><span class="a-list-item">Feature ${index + 1}</span></li>`,
    ).join('');
    const document = documentFrom(`
      <div id="productTitle">Test product</div>
      <div id="feature-bullets"><ul>${bullets}</ul></div>
      <div id="productDetails_techSpec_section_1">
        <table>
          <tr><th>Material</th><td>Aluminium</td></tr>
          <tr><th>Material</th><td>Aluminium</td></tr>
          <tr><th>Customer reviews</th><td>5 stars from 100 customers</td></tr>
          <tr><th>Seller</th><td>Example seller</td></tr>
        </table>
      </div>
      <div class="a-price">£12.99</div>
      <div id="customerReviews">Customer account@example.invalid review text</div>
      <img src="https://example.invalid/product.jpg" alt="Product image">
    `);

    const page = await parseProductPage(document, 'TEST0001', 'amazon.co.uk');
    const serialized = JSON.stringify(page).toLowerCase();

    expect(page.bullets).toHaveLength(15);
    expect(page.rows).toEqual([{ key: 'Material', value: 'Aluminium' }]);
    expect(serialized).not.toContain('review');
    expect(serialized).not.toContain('seller');
    expect(serialized).not.toContain('account@');
    expect(serialized).not.toContain('12.99');
    expect(serialized).not.toContain('product.jpg');
  });

  it('limits specification rows and total row text while truncating long values first', async () => {
    const rows = Array.from(
      { length: 90 },
      (_, index) =>
        `<tr><th>Feature ${index}</th><td>${'value '.repeat(100)}</td></tr>`,
    ).join('');
    const document = documentFrom(`
      <div id="productTitle">Large product</div>
      <div id="tech"><table>${rows}</table></div>
    `);

    const page = await parseProductPage(document, 'TEST0002', 'amazon.com');
    const totalCharacters = page.rows.reduce(
      (total, row) => total + row.key.length + row.value.length + 2,
      0,
    );

    expect(page.rows).toHaveLength(80);
    expect(totalCharacters).toBeLessThanOrEqual(4_000);
    expect(page.rows[0]?.value.length).toBeLessThan(600);
  });

  it('fails explicitly when the product title is missing', async () => {
    await expect(
      parseProductPage(
        documentFrom('<div id="feature-bullets"></div>'),
        'TEST0003',
        'amazon.com',
      ),
    ).rejects.toThrow('Amazon product title is missing.');
  });

  it('extracts apparel product facts and about-this-item bullets', async () => {
    const document = documentFrom(`
      <div id="productTitle">Running shoe</div>
      <div id="productFactsDesktopExpander">
        <div class="product-facts-detail">
          <div class="a-col-left">Sole material</div>
          <div class="a-col-right">Rubber</div>
        </div>
        <div class="product-facts-detail">
          <div class="a-col-left">Seller</div>
          <div class="a-col-right">Private seller</div>
        </div>
        <ul><li><span class="a-list-item">Mesh upper</span></li></ul>
      </div>
    `);
    const page = await parseProductPage(document, 'TEST0004', 'amazon.co.uk');
    expect(page.bullets).toEqual(['Mesh upper']);
    expect(page.rows).toEqual([{ key: 'Sole material', value: 'Rubber' }]);
  });

  it('parses German product pages using #produktinformationen_section and #productDescription', async () => {
    const document = documentFrom(`
      <div id="productTitle">Alltag 22 cm Nonstick Pfanne</div>
      <div id="productDescription">
        <ul>
          <li><span class="a-list-item">22 cm Kochfläche</span></li>
          <li><span class="a-list-item">Geeignet für Gas- und Elektroherde</span></li>
          <li><span class="a-list-item">Handwäsche empfohlen</span></li>
        </ul>
      </div>
      <div id="produktinformationen_section">
        <table>
          <tr><th>Material</th><td>Aluminium</td></tr>
          <tr><th>Durchmesser</th><td>22 Zentimeter</td></tr>
          <tr><th>Induktionsgeeignet</th><td>Nein</td></tr>
          <tr><th>Ofenfeste Temperatur</th><td>175 °C</td></tr>
          <tr><th>Beschichtung</th><td>Keramik Antihaft</td></tr>
        </table>
      </div>
    `);
    const page = await parseProductPage(document, 'PAND0008', 'amazon.de');
    expect(page.title).toBe('Alltag 22 cm Nonstick Pfanne');
    expect(page.bullets).toEqual([
      '22 cm Kochfläche',
      'Geeignet für Gas- und Elektroherde',
      'Handwäsche empfohlen',
    ]);
    expect(page.rows).toEqual([
      { key: 'Material', value: 'Aluminium' },
      { key: 'Durchmesser', value: '22 Zentimeter' },
      { key: 'Induktionsgeeignet', value: 'Nein' },
      { key: 'Ofenfeste Temperatur', value: '175 °C' },
      { key: 'Beschichtung', value: 'Keramik Antihaft' },
    ]);
  });

  it('parses English-language Amazon.de pages with German spec keys', async () => {
    const document = documentFrom(`
      <div id="productTitle">Alltag 22 cm Nonstick Frying Pan</div>
      <div id="feature-bullets">
        <ul>
          <li><span class="a-list-item">22 cm cooking surface</span></li>
          <li><span class="a-list-item">Suitable for gas and electric hobs</span></li>
          <li><span class="a-list-item">Hand wash recommended</span></li>
        </ul>
      </div>
      <div id="produktinformationen_section">
        <table>
          <tr><th>Material</th><td>Aluminium</td></tr>
          <tr><th>Diameter</th><td>22 centimeters</td></tr>
          <tr><th>Induction compatible</th><td>No</td></tr>
          <tr><th>Oven-safe temperature</th><td>175 °C</td></tr>
          <tr><th>Coating</th><td>Ceramic non-stick</td></tr>
        </table>
      </div>
    `);
    const page = await parseProductPage(document, 'PAND0009', 'amazon.de');
    expect(page.title).toBe('Alltag 22 cm Nonstick Frying Pan');
    expect(page.bullets).toEqual([
      '22 cm cooking surface',
      'Suitable for gas and electric hobs',
      'Hand wash recommended',
    ]);
    expect(page.rows).toEqual([
      { key: 'Material', value: 'Aluminium' },
      { key: 'Diameter', value: '22 centimeters' },
      { key: 'Induction compatible', value: 'No' },
      { key: 'Oven-safe temperature', value: '175 °C' },
      { key: 'Coating', value: 'Ceramic non-stick' },
    ]);
  });
});
