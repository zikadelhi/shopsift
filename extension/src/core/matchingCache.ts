import type { Criterion, Tile } from './types';

export function matchCacheKey(
  tile: Pick<Tile, 'store' | 'productId'>,
  pageHash: string,
  criterionHash: string,
): string {
  return `${tile.store}/${tile.productId}/${pageHash}/${criterionHash}`;
}

export function findMissingCriterionMatches(
  tile: Pick<Tile, 'store' | 'productId'>,
  pageHash: string,
  criteria: Criterion[],
  hashes: Map<string, string>,
  cached: ReadonlyMap<string, unknown>,
  attempted: ReadonlySet<string>,
): Array<{ hash: string; criterion: Criterion }> {
  return criteria.flatMap((criterion) => {
    const hash = hashes.get(criterion.id);
    if (!hash) return [];
    const key = matchCacheKey(tile, pageHash, hash);
    return !cached.has(key) && !attempted.has(key) ? [{ hash, criterion }] : [];
  });
}
