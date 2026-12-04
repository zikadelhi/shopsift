export type Store = 'amazon.co.uk' | 'amazon.com' | 'amazon.de';
export type Currency = 'GBP' | 'USD' | 'EUR';

export interface Tile {
  productId: string;
  store: Store;
  url: string;
  title: string;
  priceMinor: number | null;
  currency: Currency;
  rating: number | null;
  reviewCount: number | null;
  position: number;
  sponsored: boolean;
}

export interface SpecRow {
  key: string;
  value: string;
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

export interface Score {
  productId: string;
  score: number | null;
  met: number;
  unmet: number;
  unknown: number;
  cappedByMust: boolean;
}

export interface ScoreBreakdownItem {
  id: string;
  label: string;
  importance: Importance;
  weight: number;
  status: MatchStatus;
  confidence: number | null;
  evidence: string | null;
  unverifiedReason: string | null;
}

export interface ScoreBreakdown {
  score: number | null;
  met: number;
  unmet: number;
  unknown: number;
  knownWeight: number;
  metWeight: number;
  cappedByMust: boolean;
  mustHaveUnverified: boolean;
  statusReason: string | null;
  items: ScoreBreakdownItem[];
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  at: string;
}

export type Msg =
  | { type: 'TILES_UPDATED'; tabId: number; tiles: Tile[] }
  | { type: 'REQUEST_TILES' }
  | { type: 'CRITERIA_CHANGED'; set: CriteriaSet }
  | { type: 'SCORES_UPDATED'; tabId: number; scores: Score[] }
  | { type: 'TILE_CLICKED'; tile: Tile }
  | { type: 'OPEN_PANEL' }
  | {
      type: 'SPECS_STATUS';
      tabId: number;
      loading: number;
      verified: number;
      unverified: number;
      deferred: number;
    }
  | {
      type: 'SPECS_PROGRESS';
      loading: number;
      verified: number;
      unverified: number;
      deferred: number;
    }
  | {
      type: 'ACTIVE_TAB_CHANGED';
      tabId: number | null;
      isAmazonSearch: boolean;
    }
  | {
      type: 'AD_DISPLAY_MODE_CHANGED';
      mode: 'mark' | 'remove';
    };

export type EventName =
  | 'install'
  | 'consent_updated'
  | 'search_viewed'
  | 'panel_opened'
  | 'chat_turn'
  | 'criteria_changed'
  | 'criterion_toggled'
  | 'scores_shown'
  | 'tile_clicked'
  | 'purchase_marked'
  | 'checkin_answered'
  | 'parse_health'
  | 'parse_failure'
  | 'extension_health';

export interface EventEnvelope {
  installId: string;
  event: EventName;
  at: string;
  props: Record<string, unknown>;
  extensionVersion?: string;
}
