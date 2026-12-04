import { afterEach, describe, expect, it, vi } from 'vitest';
import { findMissingCriterionMatches, matchCacheKey } from './matchingCache';
import { criterionHash } from './hash';
import type { Criterion, Tile } from './types';

const tile: Pick<Tile, 'store' | 'productId'> = {
  store: 'amazon.co.uk',
  productId: 'B012345678',
};
const pageHash = 'b'.repeat(64);
const criterion: Criterion = {
  id: 'induction',
  label: 'Induction compatible',
  attribute: 'induction_compatible',
  type: 'boolean',
  operator: '=',
  value: true,
  importance: 'must',
  ticked: true,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('criterion match cache', () => {
  it('does not request a rematch when only the tick state changes', async () => {
    const hash = await criterionHash(criterion);
    const hashes = new Map([[criterion.id, hash]]);
    const key = matchCacheKey(tile, pageHash, hash);
    const attempted = new Set([key]);
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);

    expect(await criterionHash({ ...criterion, ticked: false })).toBe(hash);
    expect(
      findMissingCriterionMatches(
        tile,
        pageHash,
        [{ ...criterion, ticked: false }],
        hashes,
        new Map(),
        attempted,
      ),
    ).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('requests a match for a criterion that has not been cached or attempted', async () => {
    const hash = await criterionHash(criterion);
    const missing = findMissingCriterionMatches(
      tile,
      pageHash,
      [criterion],
      new Map([[criterion.id, hash]]),
      new Map(),
      new Set(),
    );

    expect(missing).toEqual([{ hash, criterion }]);
  });
});
