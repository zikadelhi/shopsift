import type {
  Criterion,
  CriterionMatch,
  Currency,
  ProductMatch,
  Score,
  ScoreBreakdown,
  ScoreBreakdownItem,
  Tile,
} from './types';

export const WEIGHT = { must: 2, nice: 1 } as const;
export const MATCH_CONFIDENCE_MIN = 0.6;
export const MUST_UNVERIFIED_SCORE_CAP = 6;

export function hasUnverifiedMustHave(
  criteria: Criterion[],
  matches: ProductMatch,
  hashes: Map<string, string>,
): boolean {
  return criteria.some((criterion) => {
    if (!criterion.ticked || criterion.importance !== 'must') return false;
    const hash = hashes.get(criterion.id);
    const match = hash ? matches.matches[hash] : undefined;
    return (
      !match ||
      match.confidence < MATCH_CONFIDENCE_MIN ||
      match.status === 'unknown'
    );
  });
}

export function score(
  productId: string,
  criteria: Criterion[],
  productMatch: ProductMatch | undefined,
  hashes: Map<string, string>,
): Score {
  let totalWeight = 0;
  let knownWeight = 0;
  let metWeight = 0;
  let met = 0;
  let unmet = 0;
  let unknown = 0;
  let cappedByMust = false;
  let mustHaveUnverified = false;

  for (const criterion of criteria) {
    if (!criterion.ticked) continue;

    const weight = WEIGHT[criterion.importance];
    totalWeight += weight;

    const hash = hashes.get(criterion.id);
    const match = hash ? productMatch?.matches[hash] : undefined;
    const status =
      match && match.confidence >= MATCH_CONFIDENCE_MIN
        ? match.status
        : 'unknown';

    if (status === 'unknown') {
      unknown += 1;
      if (criterion.importance === 'must') mustHaveUnverified = true;
      continue;
    }

    knownWeight += weight;
    if (status === 'yes') {
      metWeight += weight;
      met += 1;
    } else {
      unmet += 1;
      if (criterion.importance === 'must') cappedByMust = true;
    }
  }

  if (knownWeight === 0 || totalWeight === 0) {
    return { productId, score: null, met, unmet, unknown, cappedByMust };
  }

  let value = Math.round(1 + 9 * (metWeight / totalWeight));
  if (cappedByMust) value = Math.min(value, 3);
  if (mustHaveUnverified) value = Math.min(value, MUST_UNVERIFIED_SCORE_CAP);

  return {
    productId,
    score: value,
    met,
    unmet,
    unknown,
    cappedByMust,
  };
}

export interface ScoreBreakdownContext {
  specsAvailable: boolean;
  loading?: boolean;
  statusReason?: string | null;
  matchUnavailable?: boolean;
}

export function buildScoreBreakdown(
  criteria: Criterion[],
  productMatch: ProductMatch | undefined,
  hashes: Map<string, string>,
  context: ScoreBreakdownContext,
): ScoreBreakdown {
  let totalWeight = 0;
  let knownWeight = 0;
  let metWeight = 0;
  let met = 0;
  let unmet = 0;
  let unknown = 0;
  let cappedByMust = false;
  let mustHaveUnverified = false;
  const items: ScoreBreakdownItem[] = [];

  for (const criterion of criteria) {
    if (!criterion.ticked) continue;

    const weight = WEIGHT[criterion.importance];
    totalWeight += weight;
    const hash = hashes.get(criterion.id);
    const match = hash ? productMatch?.matches[hash] : undefined;

    if (!context.specsAvailable || context.matchUnavailable) {
      unknown += 1;
      if (criterion.importance === 'must') mustHaveUnverified = true;
      items.push({
        id: criterion.id,
        label: criterion.label,
        importance: criterion.importance,
        weight,
        status: 'unknown',
        confidence: null,
        evidence: null,
        unverifiedReason:
          context.statusReason ??
          (context.loading
            ? 'Checking product specifications'
            : context.matchUnavailable
              ? 'Match service unreachable'
              : 'Product specifications unavailable'),
      });
      continue;
    }

    if (!match) {
      unknown += 1;
      if (criterion.importance === 'must') mustHaveUnverified = true;
      items.push({
        id: criterion.id,
        label: criterion.label,
        importance: criterion.importance,
        weight,
        status: 'unknown',
        confidence: null,
        evidence: null,
        unverifiedReason: 'Not yet checked',
      });
      continue;
    }

    if (match.status === 'unknown') {
      unknown += 1;
      if (criterion.importance === 'must') mustHaveUnverified = true;
      items.push({
        id: criterion.id,
        label: criterion.label,
        importance: criterion.importance,
        weight,
        status: 'unknown',
        confidence: match.confidence,
        evidence: null,
        unverifiedReason: 'Not mentioned in listing',
      });
      continue;
    }

    if (match.confidence < MATCH_CONFIDENCE_MIN) {
      unknown += 1;
      if (criterion.importance === 'must') mustHaveUnverified = true;
      items.push({
        id: criterion.id,
        label: criterion.label,
        importance: criterion.importance,
        weight,
        status: 'unknown',
        confidence: match.confidence,
        evidence: null,
        unverifiedReason: `Low confidence (${Math.round(match.confidence * 100)}%)`,
      });
      continue;
    }

    knownWeight += weight;
    if (match.status === 'yes') {
      metWeight += weight;
      met += 1;
    } else {
      unmet += 1;
      if (criterion.importance === 'must') cappedByMust = true;
    }

    items.push({
      id: criterion.id,
      label: criterion.label,
      importance: criterion.importance,
      weight,
      status: match.status,
      confidence: match.confidence,
      evidence: match.evidence,
      unverifiedReason: null,
    });
  }

  let value: number | null = null;
  if (
    context.specsAvailable &&
    !context.matchUnavailable &&
    totalWeight > 0
  ) {
    if (knownWeight > 0) {
      value = Math.round(1 + 9 * (metWeight / totalWeight));
      if (cappedByMust) value = Math.min(value, 3);
      if (mustHaveUnverified) value = Math.min(value, MUST_UNVERIFIED_SCORE_CAP);
    }
  }

  return {
    score: value,
    met,
    unmet,
    unknown,
    knownWeight: totalWeight,
    metWeight,
    cappedByMust,
    mustHaveUnverified,
    statusReason: context.statusReason ?? null,
    items,
  };
}

const CURRENCY_SYMBOL: Record<Currency, string> = {
  GBP: '£',
  USD: '$',
  EUR: '€',
};

function normalizeCurrencyUnit(unit: string): Currency | null {
  const normalized = unit.trim().toUpperCase();
  if (normalized === 'USD' || normalized === '$') return 'USD';
  if (normalized === 'GBP' || normalized === '£') return 'GBP';
  if (normalized === 'EUR' || normalized === '€') return 'EUR';
  return null;
}

export function matchPriceCriterion(
  tile: Tile,
  criterion: Criterion,
  criterionHash: string,
): CriterionMatch | null {
  if (criterion.type !== 'number' || typeof criterion.value !== 'number') {
    return null;
  }
  if (
    !/price|budget|cost/i.test(criterion.attribute) &&
    !/price|budget|cost/i.test(criterion.label)
  ) {
    return null;
  }
  if (criterion.unit) {
    const unitCurrency = normalizeCurrencyUnit(criterion.unit);
    if (unitCurrency && unitCurrency !== tile.currency) return null;
  }
  if (tile.priceMinor === null) {
    return {
      criterionHash,
      status: 'unknown',
      confidence: 1,
      evidence: null,
    };
  }

  const price = tile.priceMinor / 100;
  let met: boolean | null = null;
  switch (criterion.operator) {
    case '<=':
      met = price <= criterion.value;
      break;
    case '>=':
      met = price >= criterion.value;
      break;
    case '=':
      met = Math.abs(price - criterion.value) < 0.005;
      break;
    case '!=':
      met = Math.abs(price - criterion.value) >= 0.005;
      break;
    default:
      return null;
  }

  const symbol = CURRENCY_SYMBOL[tile.currency];
  return {
    criterionHash,
    status: met ? 'yes' : 'no',
    confidence: 1,
    evidence: `Listing price ${symbol}${price.toFixed(2)}`,
  };
}
