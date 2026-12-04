import { pageHash as calculatePageHash } from '../../core/hash';
import { queueEvent } from '../../core/telemetry';
import type { RawProductPage, SpecRow, Store } from '../../core/types';

const BULLET_SELECTOR =
  '#feature-bullets li span.a-list-item, #productFactsDesktopExpander ul li span.a-list-item, #productDescription li span.a-list-item';
const SPEC_SECTION_SELECTORS = [
  '#productOverview_feature_div',
  '#productDetails_techSpec_section_1',
  '#productDetails_techSpec_section_2',
  '#productDetails_detailBullets_sections1',
  '#detailBullets_feature_div',
  '#tech',
  '#produktinformationen_section',
  '#technicalSpecificationSection',
];
const EXCLUDED_ROW_KEY =
  /\b(customer|price|seller|delivery|shipping|availability|order|account|asin)\b/i;
const MAX_BULLETS = 15;
const MAX_ROWS = 80;
const MAX_ROW_CHARS = 4_000;

export async function parseProductPage(
  document: Document,
  productId: string,
  store: Store,
): Promise<RawProductPage> {
  const parseStart = performance.now();

  try {
    const title = normalizeText(
      document.querySelector('#productTitle')?.textContent ?? '',
    );
    if (!title) throw new Error('Amazon product title is missing.');

    const bullets = Array.from(
      document.querySelectorAll(BULLET_SELECTOR),
      (element) => normalizeText(element.textContent ?? ''),
    )
      .filter(Boolean)
      .slice(0, MAX_BULLETS);
    const rows = limitRows(extractSpecRows(document));
    const page = { title, bullets, rows };

    const result: RawProductPage = {
      productId,
      store,
      ...page,
      pageHash: await calculatePageHash(page),
    };

    // Send parse_health event
    const parseDuration = performance.now() - parseStart;
    queueEvent({
      event: 'parse_health',
      at: new Date().toISOString(),
      props: {
        action: 'product_parse',
        store,
        parseDurationMs: Math.round(parseDuration * 100) / 100,
        bulletCount: bullets.length,
        specRowCount: rows.length,
        titleLength: title.length,
      },
    });

    return result;
  } catch (error) {
    // Send parse_failure event
    const parseDuration = performance.now() - parseStart;
    queueEvent({
      event: 'parse_failure',
      at: new Date().toISOString(),
      props: {
        action: 'product_parse',
        store,
        productId,
        parseDurationMs: Math.round(parseDuration * 100) / 100,
        error: error instanceof Error ? error.message : String(error),
      },
    });
    throw error;
  }
}

function extractSpecRows(document: Document): SpecRow[] {
  const rows: SpecRow[] = [];
  const seen = new Set<string>();

  const addRow = (rawKey: string, rawValue: string) => {
    const key = normalizeText(rawKey);
    const value = normalizeText(rawValue);
    if (!key || !value || EXCLUDED_ROW_KEY.test(key)) return;

    const canonical = `${key.toLocaleLowerCase()}=${value.toLocaleLowerCase()}`;
    if (seen.has(canonical)) return;

    seen.add(canonical);
    rows.push({ key, value });
  };

  for (const selector of SPEC_SECTION_SELECTORS) {
    for (const section of document.querySelectorAll(selector)) {
      for (const row of section.querySelectorAll('tr')) {
        const cells = Array.from(row.querySelectorAll('th, td'), (cell) =>
          normalizeText(cell.textContent ?? ''),
        ).filter(Boolean);
        if (cells.length >= 2) addRow(cells[0], cells.slice(1).join(' '));
      }

      for (const row of section.querySelectorAll('[role="row"]')) {
        const key = normalizeText(
          row.querySelector('[role="rowheader"]')?.textContent ?? '',
        );
        const value = normalizeText(
          row.querySelector('[role="cell"]')?.textContent ?? '',
        );
        addRow(key, value);
      }

      if (selector === '#detailBullets_feature_div') {
        for (const item of section.querySelectorAll('li')) {
          const text = normalizeText(item.textContent ?? '');
          const separator = text.indexOf(':');
          if (separator > 0) {
            addRow(text.slice(0, separator), text.slice(separator + 1));
          }
        }
      }
    }
  }

  for (const row of document.querySelectorAll(
    '#productFactsDesktopExpander .product-facts-detail',
  )) {
    addRow(
      row.querySelector('.a-col-left')?.textContent ?? '',
      row.querySelector('.a-col-right')?.textContent ?? '',
    );
  }

  return rows;
}

function limitRows(rows: SpecRow[]): SpecRow[] {
  const limited = rows.slice(0, MAX_ROWS).map((row) => ({ ...row }));
  let excess = rowCharacterCount(limited) - MAX_ROW_CHARS;
  if (excess <= 0) return limited;

  const longestValuesFirst = [...limited].sort(
    (left, right) => right.value.length - left.value.length,
  );
  for (const row of longestValuesFirst) {
    const removable = Math.max(0, row.value.length - 1);
    const reduction = Math.min(removable, excess);
    row.value = row.value.slice(0, row.value.length - reduction);
    excess -= reduction;
    if (excess === 0) return limited;
  }

  const longestKeysFirst = [...limited].sort(
    (left, right) => right.key.length - left.key.length,
  );
  for (const row of longestKeysFirst) {
    const removable = Math.max(0, row.key.length - 1);
    const reduction = Math.min(removable, excess);
    row.key = row.key.slice(0, row.key.length - reduction);
    excess -= reduction;
    if (excess === 0) return limited;
  }

  while (limited.length > 0 && rowCharacterCount(limited) > MAX_ROW_CHARS) {
    limited.pop();
  }
  return limited;
}

function rowCharacterCount(rows: SpecRow[]): number {
  return rows.reduce(
    (total, row) => total + row.key.length + row.value.length + 2,
    0,
  );
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
