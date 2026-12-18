// Types extracted from extension/src/core/types.ts for Edge Functions
export type Store = 'amazon.co.uk' | 'amazon.com' | 'amazon.de';

export interface SpecRow {
  key: string;
  value: string;
  unit?: string;
}

export interface RawProductPage {
  productId: string;
  store: Store;
  title: string;
  bullets: string[];
  rows: SpecRow[];
  pageHash: string;
}

export interface SpecEntry {
  key: string;
  value: string;
  unit?: string;
  sourceQuote: string;
}

export interface ProductSpecs {
  productId: string;
  store: Store;
  title: string;
  specs: SpecEntry[];
  pageHash: string;
  extractedAt: string;
}

export interface Mismatch {
  claim: string;
  claimQuote: string;
  specQuote: string;
  confidence: number;
}

export type CriterionType = 'boolean' | 'number' | 'enum' | 'text';
export type Operator =
  '=' | '!=' | '>=' | '<=' | 'in' | 'contains' | 'not_contains';
export type Importance = 'must' | 'nice';

export interface Criterion {
  id: string;
  label: string;
  attribute: string;
  type: CriterionType;
  operator: Operator;
  value: string | number | boolean | string[];
  unit?: string;
  importance: Importance;
  ticked: boolean;
}

export type HashableCriterion = Pick<
  Criterion,
  'attribute' | 'operator' | 'unit' | 'value'
> &
  Partial<Criterion>;

export interface CriteriaSet {
  id: string;
  productType: string;
  criteria: Criterion[];
  version: number;
  updatedAt: string;
}

export type MatchStatus = 'yes' | 'no' | 'unknown';

export interface CriterionMatch {
  criterionHash: string;
  status: MatchStatus;
  confidence: number;
  evidence: string | null;
}

export interface ProductMatch {
  productId: string;
  matches: Record<string, CriterionMatch>;
}
