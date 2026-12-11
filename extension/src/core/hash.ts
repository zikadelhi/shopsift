import type { Criterion, RawProductPage } from './types.ts';

export type HashableCriterion = Pick<
  Criterion,
  'attribute' | 'operator' | 'unit' | 'value'
> &
  Partial<Criterion>;

export function criterionCanonical(criterion: HashableCriterion): string {
  const value = Array.isArray(criterion.value)
    ? [...criterion.value].map(normalizeString).sort()
    : typeof criterion.value === 'string'
      ? normalizeString(criterion.value)
      : criterion.value;

  return JSON.stringify({
    attribute: normalizeString(criterion.attribute),
    operator: criterion.operator,
    unit: criterion.unit ? normalizeString(criterion.unit) || null : null,
    value,
  });
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export async function criterionHash(
  criterion: HashableCriterion,
): Promise<string> {
  return sha256Hex(criterionCanonical(criterion));
}

export function pageCanonical(
  page: Pick<RawProductPage, 'title' | 'bullets' | 'rows'>,
): string {
  return [
    page.title,
    ...page.bullets,
    page.rows.map((row) => `${row.key}=${row.value}`).join('\n'),
  ].join('\n');
}

export async function pageHash(
  page: Pick<RawProductPage, 'title' | 'bullets' | 'rows'>,
): Promise<string> {
  return sha256Hex(pageCanonical(page));
}

function normalizeString(value: string): string {
  return value.trim().toLowerCase();
}
