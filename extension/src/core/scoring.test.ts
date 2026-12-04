import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildScoreBreakdown,
  hasUnverifiedMustHave,
  matchPriceCriterion,
  score,
} from './scoring';
import type { Criterion, ProductMatch, Tile } from './types';

const criteria: Criterion[] = [
  {
    id: 'induction',
    label: 'Induction compatible',
    attribute: 'induction_compatible',
    type: 'boolean',
    operator: '=',
    value: true,
    importance: 'must',
    ticked: true,
  },
  {
    id: 'material',
    label: 'Stainless steel',
    attribute: 'material',
    type: 'enum',
    operator: 'contains',
    value: 'stainless steel',
    importance: 'nice',
    ticked: true,
  },
  {
    id: 'oven-safe',
    label: 'Oven safe',
    attribute: 'oven_safe',
    type: 'boolean',
    operator: '=',
    value: true,
    importance: 'nice',
    ticked: true,
  },
];

function makeMatch(
  statuses: Array<'yes' | 'no' | 'unknown'>,
  confidences = statuses.map(() => 0.9),
): { match: ProductMatch; hashes: Map<string, string> } {
  const hashes = new Map(
    criteria.map((criterion, index) => [criterion.id, `hash-${index}`]),
  );
  const matches = Object.fromEntries(
    statuses.map((status, index) => [
      `hash-${index}`,
      {
        criterionHash: `hash-${index}`,
        status,
        confidence: confidences[index] ?? 0.9,
        evidence: status === 'unknown' ? null : `Evidence ${index}`,
      },
    ]),
  );
  return {
    match: { productId: 'B012345678', matches },
    hashes,
  };
}

describe('deterministic product scoring', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('identifies only ticked must-haves that are missing, unknown or low confidence', () => {
    const { match, hashes } = makeMatch(['unknown', 'yes', 'yes']);
    expect(hasUnverifiedMustHave(criteria, match, hashes)).toBe(true);
    const lowConfidence = makeMatch(['yes', 'unknown', 'yes'], [0.59, 1, 1]);
    expect(
      hasUnverifiedMustHave(
        criteria,
        lowConfidence.match,
        lowConfidence.hashes,
      ),
    ).toBe(true);
    const verified = makeMatch(['yes', 'unknown', 'yes'], [0.6, 1, 1]);
    expect(
      hasUnverifiedMustHave(criteria, verified.match, verified.hashes),
    ).toBe(false);
    expect(
      hasUnverifiedMustHave(
        [{ ...criteria[0], ticked: false }, ...criteria.slice(1)],
        match,
        hashes,
      ),
    ).toBe(false);
    hashes.delete('induction');
    expect(hasUnverifiedMustHave(criteria, verified.match, hashes)).toBe(true);
  });

  it('weights must criteria twice as much as nice criteria', () => {
    const { match, hashes } = makeMatch(['yes', 'yes', 'no']);

    expect(score('B012345678', criteria, match, hashes)).toEqual({
      productId: 'B012345678',
      score: 8,
      met: 2,
      unmet: 1,
      unknown: 0,
      cappedByMust: false,
    });
  });

  it('caps the score at three when a verified must-have is unmet', () => {
    const { match, hashes } = makeMatch(['no', 'yes', 'yes']);

    expect(score('B012345678', criteria, match, hashes)).toMatchObject({
      score: 3,
      met: 2,
      unmet: 1,
      unknown: 0,
      cappedByMust: true,
    });
  });

  it('treats a match below the confidence threshold as unknown', () => {
    const { match, hashes } = makeMatch(['yes', 'no', 'yes'], [0.59, 0.6, 0.9]);

    expect(score('B012345678', criteria, match, hashes)).toEqual({
      productId: 'B012345678',
      score: 3,
      met: 1,
      unmet: 1,
      unknown: 1,
      cappedByMust: false,
    });
  });

  it('accepts a match exactly at the confidence threshold', () => {
    const { match, hashes } = makeMatch(['yes', 'yes', 'yes'], [0.6, 0.6, 0.6]);

    expect(score('B012345678', criteria, match, hashes).unknown).toBe(0);
  });

  it('ignores unticked criteria and counts missing hashes as unknown', () => {
    const unticked = { ...criteria[0], ticked: false };
    const { match, hashes } = makeMatch(['yes', 'yes', 'yes']);
    hashes.delete('material');

    expect(
      score('B012345678', [unticked, ...criteria.slice(1)], match, hashes),
    ).toMatchObject({
      score: 6,
      met: 1,
      unmet: 0,
      unknown: 1,
      cappedByMust: false,
    });
  });

  it('returns a null score when no ticked criteria have verified matches', () => {
    const { match, hashes } = makeMatch(['unknown', 'unknown', 'unknown']);

    expect(score('B012345678', criteria, match, hashes)).toEqual({
      productId: 'B012345678',
      score: null,
      met: 0,
      unmet: 0,
      unknown: 3,
      cappedByMust: false,
    });
    expect(score('B012345678', [], match, hashes).score).toBeNull();
  });

  it('re-scores 20 products and 12 criteria under 200 ms without network calls', () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const manyCriteria = Array.from({ length: 12 }, (_, index) => ({
      ...criteria[index % criteria.length],
      id: `criterion-${index}`,
    }));
    const hashes = new Map(
      manyCriteria.map((criterion, index) => [criterion.id, `hash-${index}`]),
    );
    const matches = Object.fromEntries(
      manyCriteria.map((_, index) => [
        `hash-${index}`,
        {
          criterionHash: `hash-${index}`,
          status: index % 2 === 0 ? ('yes' as const) : ('no' as const),
          confidence: 0.9,
          evidence: 'Verified listing evidence',
        },
      ]),
    );
    const products = Array.from({ length: 20 }, (_, index) => ({
      productId: `product-${index}`,
      matches,
    }));

    const startedAt = performance.now();
    for (const product of products) {
      score(product.productId, manyCriteria, product, hashes);
    }

    expect(performance.now() - startedAt).toBeLessThan(200);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('builds a weighted score breakdown with unverified reasons', () => {
    const { match, hashes } = makeMatch(
      ['yes', 'unknown', 'no'],
      [0.9, 0, 0.9],
    );
    const breakdown = buildScoreBreakdown(criteria, match, hashes, {
      specsAvailable: true,
    });

    expect(breakdown.score).toBe(6);
    expect(breakdown.knownWeight).toBe(4);
    expect(breakdown.metWeight).toBe(2);
    expect(breakdown.unknown).toBe(1);
    expect(breakdown.cappedByMust).toBe(false);
    expect(breakdown.items).toEqual([
      {
        id: 'induction',
        label: 'Induction compatible',
        importance: 'must',
        weight: 2,
        status: 'yes',
        confidence: 0.9,
        evidence: 'Evidence 0',
        unverifiedReason: null,
      },
      {
        id: 'material',
        label: 'Stainless steel',
        importance: 'nice',
        weight: 1,
        status: 'unknown',
        confidence: 0,
        evidence: null,
        unverifiedReason: 'Not mentioned in listing',
      },
      {
        id: 'oven-safe',
        label: 'Oven safe',
        importance: 'nice',
        weight: 1,
        status: 'no',
        confidence: 0.9,
        evidence: 'Evidence 2',
        unverifiedReason: null,
      },
    ]);
  });

  it('reports low confidence when a yes/no match is below threshold', () => {
    const { match, hashes } = makeMatch(['yes', 'yes', 'no'], [0.9, 0.4, 0.9]);
    const breakdown = buildScoreBreakdown(criteria, match, hashes, {
      specsAvailable: true,
    });

    expect(breakdown.items[1]).toMatchObject({
      status: 'unknown',
      confidence: 0.4,
      unverifiedReason: 'Low confidence (40%)',
    });
  });

  it('caps score at 6 when a must-have criterion is unverified', () => {
    const { match, hashes } = makeMatch(['unknown', 'yes', 'yes']);
    expect(score('B012345678', criteria, match, hashes).score).toBe(6);
    const breakdown = buildScoreBreakdown(criteria, match, hashes, {
      specsAvailable: true,
    });
    expect(breakdown.score).toBe(6);
    expect(breakdown.mustHaveUnverified).toBe(true);
  });

  it('evaluates price criteria deterministically from tile price and currency', () => {
    const tile: Tile = {
      productId: 'B012345678',
      store: 'amazon.com',
      url: 'https://www.amazon.com/dp/B012345678',
      title: 'Example laptop',
      priceMinor: 35556,
      currency: 'USD',
      rating: 4.5,
      reviewCount: 10,
      position: 1,
      sponsored: false,
    };
    const priceCriterion: Criterion = {
      id: 'price',
      label: 'Price below $1,000',
      attribute: 'price',
      type: 'number',
      operator: '<=',
      value: 1000,
      unit: 'USD',
      importance: 'must',
      ticked: true,
    };

    expect(matchPriceCriterion(tile, priceCriterion, 'h1')).toEqual({
      criterionHash: 'h1',
      status: 'yes',
      confidence: 1,
      evidence: 'Listing price $355.56',
    });

    expect(
      matchPriceCriterion(
        { ...tile, priceMinor: 120000 },
        priceCriterion,
        'h1',
      ),
    ).toEqual({
      criterionHash: 'h1',
      status: 'no',
      confidence: 1,
      evidence: 'Listing price $1200.00',
    });

    expect(
      matchPriceCriterion({ ...tile, priceMinor: null }, priceCriterion, 'h1'),
    ).toEqual({
      criterionHash: 'h1',
      status: 'unknown',
      confidence: 1,
      evidence: null,
    });

    expect(
      matchPriceCriterion(tile, { ...priceCriterion, unit: 'GBP' }, 'h1'),
    ).toBeNull();
  });

  it('marks all items unverified with statusReason when specs are unavailable', () => {
    const { match, hashes } = makeMatch(['yes', 'yes', 'yes']);
    const breakdown = buildScoreBreakdown(criteria, match, hashes, {
      specsAvailable: false,
      statusReason: 'Per-search product page fetch limit reached',
    });

    expect(breakdown.score).toBeNull();
    expect(breakdown.unknown).toBe(3);
    expect(breakdown.statusReason).toBe(
      'Per-search product page fetch limit reached',
    );
    expect(
      breakdown.items.every(
        (item) =>
          item.status === 'unknown' &&
          item.unverifiedReason ===
            'Per-search product page fetch limit reached',
      ),
    ).toBe(true);
  });
});
