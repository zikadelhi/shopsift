# ShopSift — MVP Build Spec for AI

Brand & Domain: **ShopSift** (`shopsift.co` / `shopsift.net`, budget ceiling `< $50/year` standard registration/renewal)  
Target Browser (MVP): **Chrome only** (Manifest V3)  
Local Evaluation Model: **`qwen3.6:35b`** (~32 tok/s local inference for zero-cost testing, prompt iteration, and accuracy evaluation)  
Production Model: **cloud model via `LLM_BASE_URL`** (chosen after M5 and before M7 by eval accuracy per cost; see "Two-Model Policy")

> **Two-model rule in one line:** the local model proves _correctness_; latency targets and final threshold tuning are always measured on the _production_ model.

---

## How to Use This Spec

1. Save this document in the repository root as `SPEC.md`.
2. Agent rules file: for Cursor, `.cursor/rules/shopsift.mdc` (provided, `alwaysApply: true`). For other agents, create `CLAUDE.md` / `AGENTS.md` containing:
   > `Read SPEC.md before every task. Follow its Rules section. Work one milestone at a time. Do not mark an iteration complete until all required test layers pass.`
   > Business context lives in `docs/PRODUCT_BRIEF.md`; where it differs from this spec, this spec wins.
3. Start each session with:
   > `Implement milestone M<n> from SPEC.md. Stop when its acceptance tests and required test layers pass and report what you did.`
4. Run all tests and verification checks yourself before advancing to `M<n+1>`.
5. Where the spec says `DEFAULT`, use that value unless explicitly changed here and reported to the user.

---

## Rules for the AI Builder

1. **One milestone at a time.** Do not start `M<n+1>` until every acceptance test and required verification check of `M<n>` passes. Report clear results at the end of each milestone.
2. **Follow contracts strictly.** Data types, database schema, API routes, message payloads, and JSON schemas are fixed. If a change is needed, stop and propose it with a concrete reason—never alter contracts silently.
3. **Strict TypeScript everywhere.** Enable strict mode across extension and backend code. Avoid `any` except at external parsing boundaries validated with `zod`.
4. **Never leak secrets or local dev URLs into extension builds.** All API keys and service-role credentials live in Supabase Edge Function secrets. The extension only receives public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Local `qwen3.6:35b` URLs belong strictly in local backend/eval configuration and never in shipped extension code.
5. **Deterministic scoring only.** Models produce per-criterion judgements with evidence quotes; the final `1–10` score and flags are computed deterministically by `src/core/scoring.ts`.
6. **Fail soft always.** If DOM parsing, network requests, rate limits (`429`), or model outputs fail or return malformed data, degrade gracefully (`"specs unverified"` or quiet fallback). Never break Amazon's page, block clicks, or throw unhandled errors into the host page.
7. **Respect the store and fetch boundaries.** Honour concurrency, pacing, per-page fetch caps, and CAPTCHA cooldowns in `fetchQueue.ts`. Never fetch off-screen/unseen background pages or scrape without active user browsing.
8. **Isolate store selectors.** Every selector and markup parser for Amazon lives exclusively inside `extension/src/adapters/amazon/`. No other file may contain Amazon DOM selectors.
9. **Extensive testing before iteration is complete.** Every milestone requires unit tests (`Vitest`), relevant fixture/schema/eval checks, and fail-soft checks before marking the iteration complete. Use the local `qwen3.6:35b` model (~32 tok/s) for thorough prompt/eval runs and multi-pass consistency checks during `M2–M5` and whenever prompts or parsers change.
10. **Consent-gated telemetry and privacy hygiene.** Never send analytics events without `consent_research = true`. Strip personal identifiers before storing chat transcripts when `consent_chat = true`. Never collect images, reviews, prices of other sellers, order history, account data, or URLs outside search/product paths.
11. **Minimal dependencies & atomic commits.** Ask before adding any unlisted package. Make small, clean commits with one logical change per commit.

---

## Product Overview & Target User Flow

ShopSift is a **Chrome (Manifest V3)** shopping extension that reduces ad clutter, extracts product specs against shopper requirements, scores organic listings `1–10` live, flags high-confidence title-vs-spec contradictions, and supports a manual purchase + 30-day satisfaction check-in (with opt-in, anonymised research/chat storage).

### Target User Flow

1. User searches Amazon (`amazon.co.uk` or `amazon.com`) for `"TV"`. Sponsored placements are marked and dimmed by default; the side-panel's top controls can instead hide them.
2. User opens the side panel and types `"TV for a bright living room, under £1,200"`.
3. Advisor asks at most **3 short combined questions** before proposing **4–7 checkable criteria** (at most **3** marked `must`), explaining briefly how key criteria affect price (using rough ranges and stating prices vary).
4. Visible organic tiles show fit badges (e.g., `"8/10"` and `"2 unverified"` on a second line when `unknown > 0`).
5. User unticks a criterion (e.g., `"Mini-LED"`). Badges update locally in **`< 200 ms`** with zero network calls.
6. User clicks a tile, buys it on Amazon, and clicks `"I bought this"` in the panel (choosing from the last 10 clicked tiles).
7. **30 days later** (or via debug timer in dev), browser notification and panel banner ask: `"Still happy with your <product type>?"` (`happy` / `not_happy` / `returned` + optional comment).

---

## Scope & Guardrails

### In MVP (Chrome Only)

- **Stores:** `amazon.co.uk` and `amazon.com` via a shared adapter (`src/adapters/amazon/`).
- **Browser:** **Chrome (Manifest V3)** only for MVP.
- **Core features:** Sponsored listing display modes (mark ads or remove ads), side-panel chat, criteria checklist (persisted per product type locally), fit badges + tooltip, high-confidence mismatch flags.
- **Backend & caching:** Shared `product_specs` cache, per-criterion `criterion_matches` cache (keyed by `store`, `product_id`, `criterion_hash`, `page_hash`), anonymous `installId` + token auth, monthly chat allowance metering.
- **Privacy & retention:** Onboarding consent screen (both toggles off by default), consent-gated event batching + PostHog EU, `"I bought this"`, 30-day check-in, personal-detail stripping, `"Delete my data"`.
- **Evaluation:** Automated accuracy evaluation harness (`pnpm eval`) using hand-labelled listings and local `qwen3.6:35b` during development/evals.

### Explicitly Out of MVP (Do Not Build)

- Edge Add-ons, Firefox, or mobile/iOS builds
- User accounts, login flows, or payments/billing
- Automatic Amazon order-page scraping/detection
- Second retail store integrations beyond `amazon.co.uk` / `amazon.com`
- Public SEO spec-check pages, referral links, or share-card generators
- Price-impact trend widgets across listings
- On-device Chrome Nano scoring path
- B2B customer dashboards

---

## Stack & Repository Layout

| Layer               | Choice                                                                                                                                 |
| :------------------ | :------------------------------------------------------------------------------------------------------------------------------------- |
| Extension framework | WXT, TypeScript (`strict: true`), Manifest V3, Chrome target                                                                           |
| UI                  | React 18 + Tailwind CSS (`shopsift-` scoped styles/classes for injected UI)                                                            |
| Schema validation   | `zod`                                                                                                                                  |
| Unit & DOM tests    | `Vitest` + `happy-dom`                                                                                                                 |
| E2E browser tests   | `Playwright` loading built Chrome extension                                                                                            |
| Backend             | Supabase (EU region): Postgres + Edge Functions (Deno, TypeScript)                                                                     |
| AI runtime          | Backend proxy supporting local `qwen3.6:35b` (dev/eval) and configured cloud/proxy endpoints via env vars (`CHAT_MODEL`, `FAST_MODEL`) |
| Product analytics   | PostHog EU cloud (strictly gated on `consent_research`)                                                                                |
| Package manager     | `pnpm` (workspaces)                                                                                                                    |

```text
shopsift/
  SPEC.md
  .cursor/rules/shopsift.mdc
  docs/PRODUCT_BRIEF.md
  .env.example
  README.md
  extension/
    entrypoints/
      background.ts
      amazon.content.ts
      sidepanel/
      onboarding/
    src/
      adapters/
        amazon/
          search.ts
          product.ts
          sponsored.ts
      core/
        types.ts
        scoring.ts
        fetchQueue.ts
        api.ts
        storage.ts
        events.ts
        hash.ts
      ui/
        Badge.tsx
        Tooltip.tsx
    fixtures/
    tests/
  backend/
    supabase/
      migrations/
        0001_init.sql
        0002_housekeeping.sql
      functions/
        _shared/
          llm.ts
          metering.ts
          schemas.ts
          strip.ts
          hash.ts
          prompts/
            chat.v1.md
            extract.v1.md
            match.v1.md
        register/
        consent/
        extract/
        match/
        chat/
        purchase/
        checkin/
        events/
        delete-my-data/
  eval/
    labels/
    run-eval.ts
    report.md
```

---

## Architecture & Message Flow

Four extension contexts communicate via `chrome.runtime` messages; only the backend communicates with the AI model endpoint.

- **Content script (`amazon.content.ts`):** Parses search tiles, dims sponsored tiles (unless disabled in settings), observes viewport visibility, queues product-page fetches for visible organic tiles, injects badges/tooltips/mismatch flags, computes deterministic scores locally, and reports tile/score updates.
- **Side panel (`entrypoints/sidepanel/`):** Renders header (brand, product type, remaining monthly chat allowance), chat thread + input, pinned criteria checklist (checkbox, `must`/`nice` toggle, remove `×`, add-criterion input), footer (`"I bought this"` with last 10 clicked tiles, settings drawer/view, `"Delete my data"`), and check-in banner. Shows `"Open an Amazon search to start."` when no active Amazon search tab is present.
- **Background service worker (`entrypoints/background.ts`):** Routes messages between content scripts and side panel, handles initial install + `/register` + onboarding tab opening, handles `OPEN_PANEL` with user-gesture call to `chrome.sidePanel.open`, runs daily `chrome.alarms` check-in checks, and triggers `chrome.notifications`.
- **Onboarding page (`entrypoints/onboarding/`):** Explains ShopSift in plain language, presents `consent_research` and `consent_chat` toggles (both defaulting to `false`), links to the privacy policy, and guides pinning the Chrome toolbar icon.
- **Backend Edge Functions (`backend/supabase/functions/*`):** Validates inputs with `zod`, enforces `x-install-id` + `x-install-token` auth (except `/register`), enforces rate limits and monthly chat quota, reads/writes shared spec/match caches, strips PII from consented chats, and stores consented purchases/check-ins/events.

### Runtime Flows

- **Flow A — Search Page Load & Mutations:**
  1. Parse search tiles on `https://www.amazon.co.uk/s?*` and `https://www.amazon.com/s?*`.
  2. Apply the selected sponsored-listing mode: mark and dim sponsored tiles, or hide them without deleting DOM nodes; never block clicks on remaining listings.
  3. Emit `search_viewed` (batched, only if `consent_research`).
  4. Send `TILES_UPDATED` (organic tiles) to background for forwarding to side panel if open.
  5. Observe organic tiles with `IntersectionObserver` (`threshold: 0.5`, `rootMargin: '200px'`) and enqueue visible organic tiles into `fetchQueue`.
  6. Run a `MutationObserver` on the results container debounced by `300 ms` to process newly injected tiles without re-processing already-seen tiles.
- **Flow B — Spec Extraction & Cache Lookup:**
  1. For each queued visible organic tile, call `POST /extract` with `{ store, productId }` (no `page`).
  2. On cache hit (`cached: true` and `specs` present), store `ProductSpecs` and `mismatches` in per-page memory and score if criteria exist.
  3. On cache miss, fetch same-origin `/dp/<ASIN>` (`credentials: 'include'`), parse `RawProductPage` via `product.ts`, compute `pageHash`, and call `POST /extract` with `{ store, productId, page }`.
  4. Backend checks `page_hash` match; on miss, invokes `FAST_MODEL` at `temperature: 0` with `extract.v1.md`, validates with `zod`, upserts `product_specs`, and returns `{ cached, specs, mismatches }`.
- **Flow C — Criteria Change & Instant Local Scoring:**
  1. Side panel sends `CRITERIA_CHANGED` with full `CriteriaSet` (precomputing `criterionHash` for each criterion).
  2. Content script identifies `(product, criterion)` pairs missing from local/backend match cache for the current `pageHash` and calls `POST /match` in a single batch (`<= 20` products, `<= 12` criteria).
  3. Content script computes scores locally via `score()` in `src/core/scoring.ts`, updates badges/tooltips/mismatch flags, and sends `SCORES_UPDATED` to the panel.
  4. Ticking/unticking an existing criterion or toggling `must`/`nice` recomputes scores locally in **`< 200 ms`** with zero backend calls.
- **Flow D — Advisor Chat & Criteria Proposal:**
  1. Panel sends `{ chatId, productType, messages, criteria }` to `POST /chat`.
  2. Backend checks quota (`402` if exhausted), calls `CHAT_MODEL` (`temperature: 0.4`) with `chat.v1.md` and `update_criteria` tool, merges criteria preserving `ticked` state for matching `id`s (generating fresh server-side IDs on collision), strips PII if `consent_chat` is true before storing, and returns `{ reply, criteria, productType, quota }`.
  3. Panel updates criteria + quota and triggers Flow C.
- **Flow E — Purchase & 30-Day Check-In:**
  1. Clicking `"I bought this"` lists up to the last 10 clicked tiles; selecting one calls `POST /purchase` (`checkinDue = today + 30 days`, or shortened when `VITE_DEBUG_CHECKIN_MINUTES` is set in non-production dev mode) and stores locally as fallback when `consent_research` is false.
  2. Daily `chrome.alarms` check finds due purchases (`checkinDue <= today`), fires a `chrome.notifications` alert (`"Still happy with your <product type>?"` with `"Yes"` / `"No"` buttons), and surfaces the check-in banner when the panel opens.
  3. Submitting an answer sends `POST /checkin` (`happy` / `not_happy` / `returned` + optional `comment`).

---

## Data Contracts

Copy into `extension/src/core/types.ts` and mirror as `zod` schemas in `backend/supabase/functions/_shared/schemas.ts`.

```ts
export type Store = 'amazon.co.uk' | 'amazon.com';
export type Currency = 'GBP' | 'USD';

export interface Tile {
  productId: string; // ASIN
  store: Store;
  url: string; // normalised to https://<store>/dp/<ASIN>
  title: string;
  priceMinor: number | null; // pence / cents
  currency: Currency;
  rating: number | null; // 0..5
  reviewCount: number | null; // digits parsed as integer
  position: number; // 1-based position across parsed tiles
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
  bullets: string[]; // max 15
  rows: SpecRow[]; // spec table rows, max 80
  pageHash: string; // sha256 canonical string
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
  extractedAt: string; // ISO timestamp
}

export interface Mismatch {
  claim: string;
  claimQuote: string; // verbatim from title or bullets
  specQuote: string; // verbatim from spec rows
  confidence: number; // 0..1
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
  productType: string; // lowercase, e.g. "tv", "frying pan"
  criteria: Criterion[];
  version: number;
  updatedAt: string; // ISO timestamp
}

export type MatchStatus = 'yes' | 'no' | 'unknown';

export interface CriterionMatch {
  criterionHash: string;
  status: MatchStatus;
  confidence: number; // 0..1
  evidence: string | null; // verbatim quote from listing data, or null
}

export interface ProductMatch {
  productId: string;
  matches: Record<string, CriterionMatch>; // keyed by criterionHash
}

export interface Score {
  productId: string;
  score: number | null; // 1..10, or null when nothing is verified
  met: number;
  unmet: number;
  unknown: number;
  cappedByMust: boolean;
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
    }
  | {
      type: 'ACTIVE_TAB_CHANGED';
      tabId: number | null;
      isAmazonSearch: boolean;
    }
  | { type: 'AD_DISPLAY_MODE_CHANGED'; mode: 'mark' | 'remove' };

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
  | 'checkin_answered';

export interface EventEnvelope {
  installId: string;
  event: EventName;
  at: string;
  props: Record<string, unknown>;
}
```

---

## Message, Storage & Mutation Contracts

### Runtime messages (no other message types may be invented)

All messages go through the background service worker, which routes them. "Active tab" = the focused tab in the window where the side panel is open.

| Message                   | Sender → Receiver                               | When                                                        | Payload                                                                      |
| :------------------------ | :---------------------------------------------- | :---------------------------------------------------------- | :--------------------------------------------------------------------------- |
| `TILES_UPDATED`           | content → background → panel                    | After initial parse and after each debounced mutation batch | `{ tabId, tiles: Tile[] }` (organic only)                                    |
| `REQUEST_TILES`           | panel → background → content (active tab)       | Panel opens or active tab changes                           | none; content replies with `TILES_UPDATED`                                   |
| `CRITERIA_CHANGED`        | panel → background → content (active tab)       | Any criteria change (see mutation rules)                    | `{ set: CriteriaSet }` with precomputed hashes available via `criterionHash` |
| `SCORES_UPDATED`          | content → background → panel                    | After every re-score                                        | `{ tabId, scores: Score[] }`                                                 |
| `SPECS_STATUS`            | content → background → panel                    | When fetch/extract progress changes (throttled to 4/s)      | `{ tabId, loading, verified, unverified }`                                   |
| `TILE_CLICKED`            | content → background                            | User clicks an organic tile link                            | `{ tile: Tile }`; background keeps the last 10 in `chrome.storage.session`   |
| `OPEN_PANEL`              | content → background                            | User clicks the first-run callout                           | none; background calls `chrome.sidePanel.open({ tabId })` synchronously      |
| `ACTIVE_TAB_CHANGED`      | background → panel                              | `tabs.onActivated` / `tabs.onUpdated`                       | `{ tabId, isAmazonSearch }`                                                  |
| `AD_DISPLAY_MODE_CHANGED` | panel → background → all Amazon content scripts | User chooses Mark ads or Remove ads                         | `{ mode: 'mark' \| 'remove' }`                                               |

Use `chrome.runtime.sendMessage` / `chrome.tabs.sendMessage`; every handler validates the payload with `zod` and ignores unknown types.

### Extension storage keys

| Key                 | Area      | Shape                                                                                       |
| :------------------ | :-------- | :------------------------------------------------------------------------------------------ |
| `install`           | `local`   | `{ installId, installToken }`                                                               |
| `consent`           | `local`   | `{ research: boolean, chat: boolean, at: string }`                                          |
| `criteriaByType`    | `local`   | `Record<productType, CriteriaSet>`                                                          |
| `activeProductType` | `local`   | `string \| null`                                                                            |
| `chats`             | `local`   | `Record<chatId, { productType, messages: ChatMessage[] }>` (last 20 chats)                  |
| `purchases`         | `local`   | `{ purchaseId \| localId, productId, store, productType, checkinDue, answered: boolean }[]` |
| `calloutDismissed`  | `local`   | `boolean`                                                                                   |
| `adDisplayMode`     | `sync`    | `'mark' \| 'remove'` (DEFAULT `'mark'`)                                                     |
| `recentClicks`      | `session` | `Tile[]` (max 10)                                                                           |
| `quota`             | `local`   | `{ used, limit, at }` (last value from `/chat`)                                             |

### Criteria mutation rules

Every change produces a new `CriteriaSet` with `version + 1` and `updatedAt = now`, is saved to `criteriaByType[productType]`, and is sent as `CRITERIA_CHANGED`. Events are emitted only with research consent.

| Action                            | Source           | Effect                                                                                                                                                 | Event                            |
| :-------------------------------- | :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------- |
| Tick / untick                     | Checklist        | Flip `ticked`; local re-score only                                                                                                                     | `criterion_toggled`              |
| Toggle `must` / `nice`            | Checklist        | Flip `importance`; local re-score only (hash unchanged)                                                                                                | `criteria_changed`               |
| Remove `×`                        | Checklist        | Delete the criterion; local re-score only                                                                                                              | `criteria_changed`               |
| "Add criterion" text              | Checklist        | Sent to `/chat` as a user message: `Add this criterion: "<text>"`. The model returns the full list via `update_criteria`                               | `chat_turn` + `criteria_changed` |
| Chat proposes or updates criteria | `/chat` response | Replace the list; for each `id` already present keep its local `ticked` value, new ids start `ticked: true`; criteria removed by the model are removed | `criteria_changed`               |
| Product type changes              | `/chat` response | Save the current set; load `criteriaByType[newType]` if present, else start empty                                                                      | `criteria_changed`               |

`/chat` always receives the current local list (including local ticks, removals and importance changes), so the model's next `update_criteria` starts from what the user sees. When a criterion's attribute/operator/value/unit changes, its hash changes and Flow C fetches new matches.

### Hashing (identical in extension, backend and tests)

- Algorithm: SHA-256 over the **UTF-8** bytes of a canonical string, output as **lowercase hex** (64 chars).
- Implementation: `crypto.subtle.digest('SHA-256', …)` in extension and Deno; `node:crypto` `createHash('sha256')` in Vitest/eval. Put one shared `sha256Hex(s: string): Promise<string>` helper in `src/core/hash.ts` and mirror it in `_shared/hash.ts`.
- `criterionHash` canonical string: `JSON.stringify` of an object with keys **in this exact order** `attribute, operator, unit, value`, where `attribute` is trimmed lowercase, `unit` is trimmed lowercase or `null`, string values are trimmed lowercase, arrays are mapped the same way and sorted, numbers and booleans are unchanged. No whitespace.
- `pageHash` canonical string: `title + "\n" + bullets.join("\n") + "\n" + rows.map(r => r.key + "=" + r.value).join("\n")`, after the whitespace cleaning in `product.ts`.

Required test vectors (must match exactly):

| Input                                                                                                                                    | Canonical string                                                                                        | SHA-256                                                            |
| :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------- |
| criterion `induction_compatible` `=` `true`, no unit                                                                                     | `{"attribute":"induction_compatible","operator":"=","unit":null,"value":true}`                          | `28f0edff6c7384ec83da9fa4766b080673743c9b0fad2d683517507c3fbb8884` |
| criterion `peak_brightness` `>=` `1000` `nits`                                                                                           | `{"attribute":"peak_brightness","operator":">=","unit":"nits","value":1000}`                            | `ff06f40174f3edcabcaba5453c867739db3eb63b9ddba801e565561c0c41e2d9` |
| page: title `Tefal Pan 28 cm`; bullets `Induction compatible`, `PFAS-free coating`; rows `Material=Aluminium`, `Diameter=28 Centimetres` | `Tefal Pan 28 cm\nInduction compatible\nPFAS-free coating\nMaterial=Aluminium\nDiameter=28 Centimetres` | `5fbe450d1a002f9caa699236eb09cff430ac5dcaf1116aef0917c40648948400` |

---

## Backend: Database, Auth & API

Supabase project in an **EU region**. Row Level Security (RLS) is enabled on all tables with no permissive policies for `anon` or `authenticated`. All database access occurs inside Edge Functions using the service role key.

### Database Schema (`backend/supabase/migrations/0001_init.sql`)

```sql
create table installs (
  install_id uuid primary key,
  token_hash text not null,
  created_at timestamptz not null default now(),
  browser text,
  country text,
  consent_research boolean not null default false,
  consent_chat boolean not null default false,
  consent_at timestamptz,
  chat_sessions_used int not null default 0,
  period_start date not null default current_date
);

create table product_specs (
  store text not null,
  product_id text not null,
  title text not null,
  specs jsonb not null,
  mismatches jsonb not null default '[]'::jsonb,
  page_hash text not null,
  extracted_at timestamptz not null default now(),
  primary key (store, product_id)
);

create table criterion_matches (
  store text not null,
  product_id text not null,
  criterion_hash text not null,
  status text not null check (status in ('yes', 'no', 'unknown')),
  confidence real not null,
  evidence text,
  page_hash text not null,
  model text not null,
  created_at timestamptz not null default now(),
  primary key (store, product_id, criterion_hash)
);

create table criteria_sets (
  id uuid primary key,
  install_id uuid not null references installs on delete cascade,
  product_type text not null,
  criteria jsonb not null,
  version int not null,
  created_at timestamptz not null default now()
);

create table chats (
  id uuid primary key,
  install_id uuid not null references installs on delete cascade,
  product_type text,
  messages jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table purchases (
  id uuid primary key default gen_random_uuid(),
  install_id uuid not null references installs on delete cascade,
  store text not null,
  product_id text not null,
  price_minor int,
  currency text,
  criteria_set_id uuid,
  created_at timestamptz not null default now(),
  checkin_due date not null
);

create table checkins (
  purchase_id uuid primary key references purchases on delete cascade,
  answer text not null check (answer in ('happy', 'not_happy', 'returned')),
  comment text,
  answered_at timestamptz not null default now()
);

create table events (
  id bigserial primary key,
  install_id uuid not null references installs on delete cascade,
  event text not null,
  props jsonb not null,
  at timestamptz not null
);

create table rate_limits (
  install_id uuid not null references installs on delete cascade,
  endpoint text not null,                 -- 'extract' | 'match'
  window_start timestamptz not null,      -- truncated to the minute
  count int not null default 0,
  primary key (install_id, endpoint, window_start)
);

alter table installs enable row level security;
alter table rate_limits enable row level security;
alter table product_specs enable row level security;
alter table criterion_matches enable row level security;
alter table criteria_sets enable row level security;
alter table chats enable row level security;
alter table purchases enable row level security;
alter table checkins enable row level security;
alter table events enable row level security;
```

### Housekeeping (`backend/supabase/migrations/0002_housekeeping.sql`)

Uses Supabase's `pg_cron` extension. Retention values are fixed in SQL (keep them in sync with the `RETENTION_*` config, which documents them).

```sql
create extension if not exists pg_cron;

-- Every 15 minutes: rate-limit windows older than 1 hour
select cron.schedule('purge_rate_limits', '*/15 * * * *',
  $$ delete from rate_limits where window_start < now() - interval '1 hour' $$);

-- Daily 03:00 UTC: chat transcripts older than 12 months
select cron.schedule('purge_chats', '0 3 * * *',
  $$ delete from chats where updated_at < now() - interval '12 months' $$);

-- Daily 03:10 UTC: events older than 24 months
select cron.schedule('purge_events', '10 3 * * *',
  $$ delete from events where at < now() - interval '24 months' $$);
```

Acceptance (M6): the three jobs are listed in `cron.job`; a test inserts back-dated rows and verifies they are deleted when the job body runs.

### Auth, Rate Limits & Endpoints

- **Registration metadata (privacy-minimal):** `browser` = `"chrome/<major version>"` from `navigator.userAgentData` or the UA string; `country` = `"GB"` or `"US"` derived from the Amazon store the user first visits (set via a later `/consent` call if unknown at install). Never derive country from IP address; never store IP addresses.
- **Registration & Auth:**
  - `POST /register` requires no auth headers; creates a UUID `installId` and a random 32-byte `installToken`, stores `sha256(installToken)` in `installs.token_hash`, and returns `{ installId, installToken }`.
  - Every other endpoint requires `x-install-id` and `x-install-token` headers; invalid or missing credentials return `401` with `{ error: "Unauthorized" }`.
- **Rate Limits & Metering:**
  - Per install: `60` requests/min on `/extract`, `60` requests/min on `/match` (`429` when exceeded; extension shows `"specs unverified"`). Edge functions are stateless, so counts live in the `rate_limits` table (fixed one-minute windows, upsert-and-increment in one statement).
  - `/chat` allowance resets on **calendar months (UTC)**: if `period_start` is before the first day of the current month, reset `chat_sessions_used = 0` and set `period_start` to that first day. Starting a new `chatId` increments usage; returns `402` when `used >= limit` (`DEFAULT 30` in beta). Continuing an existing `chatId` never consumes allowance.
- **Endpoints (`POST`, JSON body, `zod`-validated, errors `{ error: string }`):**
  - `/register`: `{ browser?: string, country?: string }` -> `{ installId, installToken }`
  - `/consent`: `{ research: boolean, chat: boolean, country?: 'GB' | 'US' }` -> `{ ok: true }`
  - `/extract`: `{ store, productId, page?: RawProductPage }` -> `{ cached: boolean, specs?: ProductSpecs, mismatches?: Mismatch[] }`
  - `/match`: `{ store, items: { productId: string; pageHash: string }[], criteria: { hash: string; criterion: Criterion }[] }` -> `{ results: ProductMatch[] }`
  - `/chat`: `{ chatId: string, productType?: string, messages: ChatMessage[], criteria: Criterion[] }` -> `{ reply: string, criteria?: Criterion[], productType: string | null, quota: { used: number; limit: number } }`
  - `/purchase`: `{ store, productId, priceMinor: number | null, currency: Currency, criteriaSetId: string | null }` -> `{ purchaseId: string, checkinDue: string }`
  - `/checkin`: `{ purchaseId: string, answer: 'happy' | 'not_happy' | 'returned', comment?: string }` -> `{ ok: true }`
  - `/events`: `{ events: EventEnvelope[] }` (max 50 per batch) -> `{ ok: true }` (dropped silently when `!consent_research`)
  - `/delete-my-data`: `{}` -> `{ ok: true }` (deletes `installs` row via cascade)

### Event Properties Contract

| Event               | `props`                                                                   |
| :------------------ | :------------------------------------------------------------------------ |
| `search_viewed`     | `{ store, query, organicCount, sponsoredCount }`                          |
| `panel_opened`      | `{ store }`                                                               |
| `chat_turn`         | `{ chatId, productType, turn }`                                           |
| `criteria_changed`  | `{ setId, productType, version, criteria }`                               |
| `criterion_toggled` | `{ setId, criterionHash, ticked }`                                        |
| `scores_shown`      | `{ setId, items: { productId, position, score, unknown, priceMinor }[] }` |
| `tile_clicked`      | `{ productId, position, score, topOrganicScore }`                         |
| `purchase_marked`   | `{ purchaseId, productId, score, setId }`                                 |
| `checkin_answered`  | `{ purchaseId, answer }`                                                  |

---

## AI Prompts, Schemas & Local `qwen3.6:35b` Integration

Store prompts in `backend/supabase/functions/_shared/prompts/` (`chat.v1.md`, `extract.v1.md`, `match.v1.md`) and record prompt/model metadata where appropriate.

- **Model execution rules:**
  - `FAST_MODEL` runs at `temperature: 0` with strict JSON output for `/extract` and `/match`.
  - `CHAT_MODEL` runs at `temperature: 0.4` with the `update_criteria` tool for `/chat`.
  - Validate every model output with `zod`. If validation fails on the first attempt, retry once; if still invalid, fall back safely (`unknown` matches or empty specs/mismatches without crashing).
- **Local `qwen3.6:35b` workflow:**
  - During local development, unit/integration testing, and `pnpm eval`, point the backend/eval LLM client to the local `qwen3.6:35b` endpoint (~32 tok/s) via environment variables so zero cloud spend occurs during iteration.
  - When running `qwen3.6:35b` in evals or prompt tests, verify clean JSON/tool output adherence and run multi-pass checks on tricky cases before promoting prompt or parser edits.

### Two-Model Policy (local vs production)

| Concern                                                                               | Local `qwen3.6:35b`                          | Production model                                           |
| :------------------------------------------------------------------------------------ | :------------------------------------------- | :--------------------------------------------------------- |
| Prompt iteration, JSON/tool adherence, regression checks                              | ✅ Primary                                   | Spot-check                                                 |
| Accuracy eval (`pnpm eval`) during M2–M5                                              | ✅ Primary                                   | —                                                          |
| Latency acceptance targets (`< 6 s` cold specs, `< 5 s` scoring, chat responsiveness) | ❌ Not applicable (~32 tok/s, single stream) | ✅ Only place these are measured                           |
| Threshold tuning (`MISMATCH_CONFIDENCE_MIN`, `MATCH_CONFIDENCE_MIN`)                  | Provisional values only                      | ✅ Final values — confidence calibration differs per model |
| Closed beta (M7) and store release (M8)                                               | ❌ Never serves testers or users             | ✅ Required                                                |

Rules:

1. Latency acceptance items in M2 and M4 are measured against the production model (or a cloud model of the same class). When running locally, test correctness only and mark latency items "deferred to production check".
2. **Before M7:** select the production model, re-run the full `pnpm eval` on it, re-tune both confidence thresholds from that run, and commit `eval/report.production.md`. Category mismatch-flag enablement is decided from the production report only.
3. If a prompt changes after M7, re-run the eval on the production model before deploying.

**Local dev sanity rules (so slow local inference doesn't look like a hang):**

- When `LLM_BASE_URL` is local, `/extract` and `/match` process at most `LOCAL_DEV_MAX_BATCH` (DEFAULT 3) products per call; the content script sends further batches sequentially.
- Model call timeout: `LOCAL_DEV_TIMEOUT_MS` (DEFAULT 120 s) locally, 20 s in production. On timeout: fail soft (`"specs unverified"`), log the duration.
- Hosted extraction and matching requests allow 25 s in the extension, so the 20 s backend model deadline can complete; hosted chat remains 10 s.
- The panel always shows `SPECS_STATUS` progress ("Checking 3 of 10 listings…") so slow responses are visible, not silent.
- Local sanity benchmark (run in M2 and M4, informational, not a gate): extraction for 3 fixture products and matching 5 criteria × 3 products, each completing within 120 s locally. Record timings in `eval/local-bench.md` to spot regressions.

### Local Development Topology

Hosted Supabase Edge Functions cannot reach a model on the developer's machine. Therefore:

- **Development and eval:** run Supabase locally (`supabase start`, Docker) with functions served by `supabase functions serve`. Set `LLM_BASE_URL` to the local model server (e.g. `http://host.docker.internal:11434/v1` for Ollama from inside Docker).
- **Staging/production:** hosted Supabase (EU) with `LLM_BASE_URL` pointing to the production provider.
- The extension's `VITE_SUPABASE_URL` points to local Supabase in dev builds and hosted Supabase in production builds. Production builds must fail if `VITE_SUPABASE_URL` contains `localhost`, `127.0.0.1` or `host.docker.internal`.

### LLM Client Abstraction (`_shared/llm.ts`)

- One neutral interface: `complete({ model, system, messages, temperature, json?: ZodSchema, tools?: NeutralTool[] })`.
- Tools are defined once in a neutral shape `{ name, description, schema }` and converted per provider:
  - OpenAI-compatible servers (Ollama, vLLM, most gateways): `{ type: "function", function: { name, description, parameters: schema } }`.
  - Anthropic-style APIs: `{ name, description, input_schema: schema }`.
- Select the adapter with `LLM_API_STYLE = openai | anthropic` (DEFAULT `openai` for local).
- **Reasoning output:** Qwen3-family models may emit a thinking block before the answer. Disable thinking for `/extract` and `/match` where the server supports it, and always strip any `<think>…</think>` content before JSON parsing or `zod` validation. A fixture test must cover a response containing a thinking block.
- JSON mode: request JSON output where supported; otherwise extract the first top-level JSON object from the text before validation.

### 1. Chat System Prompt (`chat.v1.md`)

```text
You are ShopSift, a neutral shopping advisor shown in a side panel next to an online store.
Your job: help the shopper work out which criteria matter for what they want to buy, and turn them into a checklist that scores the listings on their screen.
Context: store = {{store}}, currency = {{currency}}. Current criteria: {{criteria_json}}.
Rules:
1. Identify the product type first. If it is unclear, ask.
2. Ask at most 3 short questions in total before proposing criteria. Combine questions.
3. Explain briefly (2-4 sentences) which criteria matter most for this product and how each typically affects price. Use rough ranges and say that prices vary.
4. Propose 4-7 criteria by calling update_criteria. Mark at most 3 as "must".
5. Every criterion must be checkable from a listing's title, bullet points or spec table (e.g. "induction compatible", "peak brightness >= 1000 nits"). Do not propose criteria that need reviews or long-term use (e.g. "durable for years").
6. When the shopper changes their mind, call update_criteria with the FULL updated list. Keep the ids of unchanged criteria.
7. Never name a specific product or brand as "the best". Never favour sponsored listings.
8. For safety-critical products (child car seats, helmets, electrical heaters), add the relevant certification as a criterion and remind the shopper to verify it.
9. Reply in under 120 words unless the shopper asks for more detail. Use the store currency.
```

### 2. `update_criteria` Tool Schema

Shown in Anthropic style for readability. In code, define it once as a neutral tool (`name`, `description`, `schema` = the `input_schema` object below) and let `llm.ts` convert it per provider. The backend adds `ticked` (kept from the previous criterion with the same `id`, otherwise `true`).

```json
{
  "name": "update_criteria",
  "description": "Replace the shopper's criteria list with this full list.",
  "input_schema": {
    "type": "object",
    "required": ["productType", "criteria"],
    "properties": {
      "productType": {
        "type": "string",
        "description": "lowercase, e.g. tv, frying pan"
      },
      "criteria": {
        "type": "array",
        "maxItems": 10,
        "items": {
          "type": "object",
          "required": [
            "id",
            "label",
            "attribute",
            "type",
            "operator",
            "value",
            "importance"
          ],
          "properties": {
            "id": { "type": "string" },
            "label": { "type": "string", "maxLength": 60 },
            "attribute": { "type": "string" },
            "type": { "enum": ["boolean", "number", "enum", "text"] },
            "operator": {
              "enum": ["=", "!=", ">=", "<=", "in", "contains", "not_contains"]
            },
            "value": {},
            "unit": { "type": "string" },
            "importance": { "enum": ["must", "nice"] }
          }
        }
      }
    }
  }
}
```

### 3. Extraction Prompt (`extract.v1.md`)

```text
You normalise product listing data from an online store page.
Input: JSON with title, bullets and spec rows.
Return JSON: { "specs": SpecEntry[], "mismatches": Mismatch[] }.
Rules for specs:
- Use only information present in the input.
- key: snake_case English (e.g. "material", "diameter", "peak_brightness").
- value: as stated; unit separately when present.
- sourceQuote: verbatim text from the input, max 160 characters.
- Max 60 specs. Prefer technical, material, size, compatibility and certification facts.
Rules for mismatches:
- Compare explicit claims in the title or bullets with the spec rows.
- Report a mismatch ONLY when both sides are explicit and directly contradict each other (e.g. title "100% cotton" vs material row "78% polyester").
- Do not report missing information, vague marketing or equivalent units.
- confidence >= 0.9 only for unambiguous contradictions.
```

### 4. Matching Prompt (`match.v1.md`)

```text
You judge whether one product meets each shopping criterion, using ONLY the listing data given.
Input: JSON with title, bullets, specs and a list of criteria (each with a hash).
Return JSON: { "matches": [ { "criterionHash", "status", "confidence", "evidence" } ] }
with exactly one entry per criterion hash given.
Rules:
- status "yes": the data explicitly shows the criterion is met.
- status "no": the data explicitly shows it is NOT met.
- status "unknown": the data does not say. Never infer from brand, price, model name or general knowledge.
- Convert units only when unambiguous (e.g. cm to inches).
- evidence: verbatim quote from the input (max 160 characters), or null when unknown.
- confidence: 0..1, your certainty in the status.
```

---

## Scoring Algorithm & Display Rules

Implement in `extension/src/core/scoring.ts` with full unit test coverage:

```ts
const WEIGHT = { must: 2, nice: 1 } as const;
const MATCH_CONFIDENCE_MIN = 0.6;

// Canonical string per "Hashing" contract. Key order is fixed: attribute, operator, unit, value.
export function criterionCanonical(c: Criterion): string {
  const norm = {
    attribute: c.attribute.trim().toLowerCase(),
    operator: c.operator,
    unit: c.unit?.trim().toLowerCase() || null,
    value: Array.isArray(c.value)
      ? [...c.value].map((v) => String(v).trim().toLowerCase()).sort()
      : typeof c.value === 'string'
        ? c.value.trim().toLowerCase()
        : c.value,
  };
  return JSON.stringify(norm);
}

// Async because crypto.subtle is async. Precompute hashes when criteria change
// and keep them in a Map<criterionId, hash>; score() reads from that map.
export async function criterionHash(c: Criterion): Promise<string> {
  return sha256Hex(criterionCanonical(c));
}

export function score(
  productId: string,
  criteria: Criterion[],
  pm: ProductMatch | undefined,
  hashes: Map<string, string>, // criterion.id -> precomputed criterionHash
): Score {
  let knownW = 0;
  let metW = 0;
  let met = 0;
  let unmet = 0;
  let unknown = 0;
  let cappedByMust = false;

  for (const c of criteria.filter((item) => item.ticked)) {
    const h = hashes.get(c.id);
    const m = h ? pm?.matches[h] : undefined;
    const status =
      m && m.confidence >= MATCH_CONFIDENCE_MIN ? m.status : 'unknown';
    if (status === 'unknown') {
      unknown++;
      continue;
    }
    const w = WEIGHT[c.importance];
    knownW += w;
    if (status === 'yes') {
      metW += w;
      met++;
    } else {
      unmet++;
      if (c.importance === 'must') cappedByMust = true;
    }
  }

  if (knownW === 0) {
    return { productId, score: null, met, unmet, unknown, cappedByMust };
  }

  let s = Math.round(1 + 9 * (metW / knownW));
  if (cappedByMust) s = Math.min(s, 3);
  return { productId, score: s, met, unmet, unknown, cappedByMust };
}
```

### Badge & Mismatch Display Rules

- **No ticked criteria:** No fit badge rendered (quiet mode only).
- **Specs loading:** Grey pill `"…"`.
- **`score === null`:** Grey pill `"?"` with tooltip `"Specs unverified"`.
- **Score `8–10`:** Green pill e.g. `"8/10"`.
- **Score `5–7`:** Amber pill e.g. `"6/10"`.
- **Score `1–4`:** Grey pill e.g. `"3/10"` (never red; red is reserved exclusively for mismatches).
- **`unknown > 0`:** Second line `"<N> unverified"`.
- **Unverified must-have:** Mark the score provisional and show `"Must-have unverified"`; a high numeric score uses an amber rather than green indicator. Unknown criteria remain excluded from the numeric score.
- **Boolean negative evidence:** When a criterion requires a boolean feature to be present, a `no` verdict without explicit negative wording is returned as `unknown`, including for cached matches. This conservative rule may leave genuine mismatches unverified.
- **Mismatch flags are independent of criteria:** they appear on an organic tile as soon as `/extract` returns for it, even when no criteria exist or none are ticked, and even when quiet mode is the only active feature.
- **Mismatch flag rendering:** Independent of score; render red outline + `"⚠ Title vs specs"` chip only when `mismatch.confidence >= MISMATCH_CONFIDENCE_MIN` (`DEFAULT 0.85`, tuned by `pnpm eval`, and enabled only in categories meeting the `< 5%` false-flag bar).

---

## Amazon Store Adapter & Fetch Guardrails

All Amazon-specific DOM logic resides in `extension/src/adapters/amazon/`:

- **`search.ts`:** Matches `https://www.amazon.co.uk/s?*` and `https://www.amazon.com/s?*`. Parses `[data-component-type="s-search-result"][data-asin]` tiles (`title`, `/dp/<ASIN>` `url`, minor-unit `priceMinor`, `rating`, `reviewCount`, 1-based `position`, `sponsored`). Uses `MutationObserver` (300 ms debounce) for late-loaded tiles and `IntersectionObserver` (`threshold: 0.5`, `rootMargin: '200px'`) for queueing visible organic tiles.
- **`sponsored.ts`:** Flags a tile/block as sponsored if any signal matches: exact `"Sponsored"` text label/popover trigger, `AdHolder` class on tile/ancestor, `/sspa/` or `sp_csd` in main link, or carousel/widget heading (`"Sponsored"`, `"Brands related to your search"`, `"Highly rated"`) marked as an ad block. The default mark mode adds `.shopsift-dimmed` (`opacity: 0.35; filter: grayscale(1)`) + small `"Ad"` label; remove mode hides sponsored tiles with CSS without deleting DOM nodes.
- **`product.ts`:** Extracts `#productTitle`, up to 15 bullets from `#feature-bullets` and apparel `#productFactsDesktopExpander`, and de-duplicated spec table rows (`key` / `value`) from `#productOverview_feature_div`, `#productDetails_techSpec_section_1`, `#productDetails_techSpec_section_2`, `#productDetails_detailBullets_sections1`, `#detailBullets_feature_div`, `#tech`, and the apparel product facts. Enforces limits (`<= 80` rows, `<= 4,000` total chars, truncating longest values first) and computes `pageHash` exactly as defined in "Hashing" (newline-joined canonical string, SHA-256, lowercase hex). Never extracts images, reviews, third-party seller prices, or user account data.
- **`fetchQueue.ts`:** Same-origin `/dp/<ASIN>` (`credentials: 'include'`) parsed via `DOMParser`; one in-flight request, `>= 700 ms` start-to-start spacing, max `5` automatic uncached product-page fetches per search view. An explicit side-panel action can check up to five deferred listings per press, using the same pacing and CAPTCHA guard; checks `/extract` cache first; halts fetching for `10 minutes` on `/errors/validateCaptcha` or `validateCaptcha` form action, marking pending tiles `"specs unverified"` and logging locally; cancels pending fetches on navigation/unload.

---

## UI Specification

Style: clean and neutral. One accent colour (DEFAULT teal `#0F766E`), system font, 8 px rounded corners. All injected UI uses `shopsift-` prefixed classes inside a Shadow DOM root where practical, and must not change Amazon's layout.

### Fit badge (each visible organic tile)

- Position: top-right corner of the tile's image area, absolutely positioned inside the tile container.
- Content: line 1 `"8/10"`; line 2 `"<N> unverified"` when `unknown > 0`. States and colours per "Badge & Mismatch Display Rules".
- Click opens the tooltip (never navigates); hover shows a one-line summary. Keyboard accessible (focusable, `Enter` opens tooltip, `Esc` closes).

### Tooltip

- Header: `"Fit 8/10 for your <product type> criteria"`.
- One row per ticked criterion: `✓` met / `✗` not met / `?` unverified, the label, and the evidence quote (max 120 chars, italic).
- Footer: `"Based on the listing's own specs. Check details before buying."`

### Mismatch flag

- Red outline on the tile plus a chip `"⚠ Title vs specs"`.
- Tooltip shows both quotes side by side: _Title: "100% Cotton"_ / _Specs: "78% Polyester, 22% Cotton"_.

### Side panel layout

| Area                                               | Contents                                                                                                                      |
| :------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| Header                                             | Mark ads / Remove ads selector, ShopSift logo, current product type, quota (`"12 advisor chats left this month"`)             |
| Chat                                               | Message list; input with placeholder `"What are you looking for? e.g. a TV for a bright living room"`                         |
| Criteria checklist (pinned to bottom, collapsible) | Per criterion: checkbox, label, `must`/`nice` toggle, remove `×`. `"Add criterion"` field sends the text to chat as a request |
| Footer                                             | `"I bought this"` (last 10 clicked tiles); settings icon                                                                      |
| Sponsored listings (top)                           | `Mark ads` (default: dim + label) or `Remove ads` (hide sponsored listings)                                                   |
| Settings                                           | Consent toggles; `"Delete my data"`; version                                                                                  |
| Check-in banner                                    | `"Still happy with your <product type>?"` Yes / No / Returned + optional comment                                              |
| Empty state                                        | `"Open an Amazon search to start."`                                                                                           |

### First run

- On install: open the onboarding page (consent toggles both off, plain-language explanations, privacy policy link, "pin ShopSift" instruction).
- Chrome only allows `chrome.sidePanel.open` in response to a user action, so the panel is **never** auto-opened. On the first Amazon search after install, show an in-page callout above the results: `"ShopSift is on. Ads dimmed. Open the advisor →"`. Clicking it sends `OPEN_PANEL`; the background calls `chrome.sidePanel.open({ tabId })` synchronously in the message handler.
- Verify in M3 that the user gesture carries through. If it does not, the callout text becomes `"Click the ShopSift icon in your toolbar to open the advisor"`. Dismissing the callout hides it permanently (`chrome.storage.local`).
- Toolbar icon always opens the panel: `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`.

### Check-in notification

Daily `chrome.alarms` job → `chrome.notifications` with title `"Still happy with your <product type>?"`, buttons `"Yes"` / `"No"`; clicking the body opens the panel with the check-in banner.

---

## Privacy, Consent & Security Rules

### Consent and storage matrix (the privacy policy and store disclosures must match this exactly)

| Data                                                         | Both consents off                                                                    | `consent_research = true`                                    | `consent_chat = true`      |
| :----------------------------------------------------------- | :----------------------------------------------------------------------------------- | :----------------------------------------------------------- | :------------------------- |
| Spec and match caches (product data only, no user data)      | Stored                                                                               | Stored                                                       | Stored                     |
| Events (incl. PostHog)                                       | Not sent                                                                             | Sent                                                         | —                          |
| Criteria sets                                                | Local only                                                                           | Stored server-side                                           | —                          |
| Purchases and check-ins                                      | Local only (reminder still works)                                                    | Stored server-side                                           | —                          |
| Chat transcripts                                             | Proxied to the model, never stored; empty session marker retained for quota metering | Not stored; empty session marker retained for quota metering | Stored after PII stripping |
| Install ID + token hash, quota counters, rate-limit counters | Stored (needed to run the service)                                                   | Stored                                                       | Stored                     |

### Retention (DEFAULT)

- Raw chat transcripts: 12 months. Events: 24 months. Rate-limit rows: 1 hour. Spec/match caches: indefinite (no user data).
- Scheduled `pg_cron` jobs delete expired rows per "Housekeeping": rate-limit rows every 15 minutes, chats and events daily.

### Rules

- **Default off:** Both `consent_research` and `consent_chat` default to `false`. Core shopping value (quiet mode, chat, checklist, scoring, tooltips, local purchase/check-in reminders) works with both consents off.
- **Permissions & manifest:** Only `storage`, `sidePanel`, `alarms`, and `notifications` permissions; host permissions limited to `https://www.amazon.co.uk/*`, `https://www.amazon.com/*`, and the configured backend URL. No remote code execution.
- **PII stripping (`_shared/strip.ts`):** Before storing chat messages when `consent_chat` is true, redact emails, phone numbers, UK postcodes, US ZIP+4, street-address patterns, and card-like digit runs with `[removed]`. Retain ordinary shopping/family context (e.g., `"for my baby"`) in transcripts while never exposing low-count segments in reports.
- **Delete my data:** Calls `POST /delete-my-data`, clears extension storage, and generates a fresh `installId`.
- **Secrets check:** CI fails if the production extension bundle contains secret-like patterns (API keys, service-role key) or local URLs (`localhost`, `127.0.0.1`, `host.docker.internal`, private IP ranges).

---

## Testing & Accuracy Evaluation

- **Unit tests (Vitest):** parsers vs fixtures, sponsored detection, scoring, `criterionHash`, `strip.ts`, all `zod` schemas, tick-state merge, `llm.ts` tool conversion (both styles), thinking-block stripping, rate-limit window logic, calendar-month quota reset.
- **E2E smoke (Playwright):** load the built extension, serve a saved search fixture locally, assert both sponsored-listing modes + badges against a mocked backend.
- **Fixtures:** saved with "Save page as → HTML only", personal details removed (account name, delivery location). Re-capture when a parser test fails on live pages; keep old fixtures for regression.

### Eval label format (`eval/labels/<productId>.json`)

```json
{
  "store": "amazon.co.uk",
  "productId": "B0XXXXXXXX",
  "category": "cookware",
  "page": {
    "title": "…",
    "bullets": ["…"],
    "rows": [{ "key": "Material", "value": "Aluminium" }]
  },
  "criteria": [
    {
      "label": "Induction compatible",
      "attribute": "induction_compatible",
      "type": "boolean",
      "operator": "=",
      "value": true,
      "importance": "must",
      "expected": "yes"
    }
  ],
  "expectedMismatch": false,
  "notes": "optional free text for the labeller"
}
```

- Categories (DEFAULT, 6–8): TVs, cookware, clothing, headphones, small kitchen appliances, office chairs, running shoes, prams.
- `pnpm eval` writes, per category: match accuracy, `"no"` precision, and mismatch precision / false-flag rate at thresholds `0.7, 0.8, 0.85, 0.9, 0.95`. Output: `eval/report.md` (local model) and `eval/report.production.md` (production model, required before M7).
- Targets: match accuracy `>= 85%`; `"no"` precision `>= 90%`; mismatch false-flag rate `< 5%` at the chosen threshold.
- `pnpm eval --model <id> --passes 3` runs multi-pass consistency checks and reports disagreement rate per category.

---

## Milestones & Mandatory Testing Before Iteration Is Complete

An iteration/milestone is **not complete** until:

1. All milestone acceptance items pass,
2. All relevant test layers below pass with zero TypeScript errors, and
3. Any prompt, parser, or scoring change has been verified against `qwen3.6:35b` / fixtures with no regressions.

| #      | Milestone                                      | Key Deliverables                                                                                                                                                                                                                                                                                                                                                                                                                          | Required Verification Before Complete                                                                                                                                                                                                                                                                                                                                                                                              |
| :----- | :--------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M0** | Project setup                                  | Monorepo (`pnpm`), WXT + React + Tailwind + `zod` + `Vitest`, `types.ts` + `schemas.ts`, `hash.ts` (both sides) passing the hash test vectors, `0001_init.sql` with RLS running on local Supabase (`supabase start`) and applied to the hosted EU project, `llm.ts` skeleton with both API styles, edge function stubs + `/register`, first-run registration, basic search tile log, `.env.example`, `README.md`, CI lint + test workflow | Unit tests + `zod` schema tests + CI green; Chrome dev load with zero console errors on UK/US Amazon search; `/register` persisted in storage                                                                                                                                                                                                                                                                                      |
| **M1** | Sponsored listing modes                        | Full `search.ts` & `sponsored.ts` + debounced `MutationObserver`; 10 search HTML fixtures (5 UK, 5 US across TV, frying pan, running shoes, T-shirt, headphones) + `.labels.json`; mark/hide modes and top-level side-panel selector                                                                                                                                                                                                      | Fixture tests (`>= 95%` sponsored recall, `0` false positives on organic); local browser tests for both modes; late-loaded tiles styled `< 500 ms`                                                                                                                                                                                                                                                                                 |
| **M2** | Spec pipeline                                  | `product.ts` + 30 product fixtures across `>= 6` categories; `fetchQueue.ts` + CAPTCHA guard + `IntersectionObserver`; `/extract` cache + `FAST_MODEL` (`qwen3.6:35b` locally) + `zod` retry/fallback; `core/api.ts` (`25s` hosted timeout + 1 retry)                                                                                                                                                                                     | Parser fixture tests (`title`, `>= 3` bullets, `>= 5` rows on `>= 90%` of fixtures); payload privacy test (no images/reviews/PII); thinking-block stripping test; local Supabase + local model end-to-end extraction works; cached `< 1s` for top 10 organic tiles; cold `< 6s` **measured on the production-class model** (deferred if not yet chosen, but must pass before M7); CAPTCHA fixture test + 50-search stability check |
| **M3** | Side-panel chat & checklist                    | Side panel UI, `/chat` + `update_criteria` tool (`CHAT_MODEL` via `qwen3.6:35b` locally), tick-state preservation, monthly quota metering (`DEFAULT 30`), per-product-type local persistence, async `criterionHash` precomputation                                                                                                                                                                                                        | 10 scripted category scenarios producing 4–7 checkable criteria in `<= 4` turns (on local model; spot-check on production-class model); tool-call conversion tests for both API styles; reload persistence test; quota decrement, calendar-month reset & `0`-quota soft fallback tests; first-run callout + `OPEN_PANEL` user-gesture check (with documented fallback)                                                             |
| **M4** | Scoring, badges, tooltips & mismatches         | `/match` cache + batching (`<= 20` products, `<= 12` criteria), `scoring.ts`, `Badge.tsx`, `Tooltip.tsx`, mismatch flag UI, Flow C wiring                                                                                                                                                                                                                                                                                                 | Exhaustive `scoring.ts` & `criterionHash` unit tests; `< 200 ms` local re-score on tick/untick with 0 network calls; `< 5 s` scoring for visible tiles **on the production-class model** (deferred locally, must pass before M7); verbatim evidence check                                                                                                                                                                          |
| **M5** | Accuracy evaluation                            | `eval/labels/` (300 labelled listings across 6–8 categories) + `pnpm eval` writing `eval/report.md` against local `qwen3.6:35b`                                                                                                                                                                                                                                                                                                           | All 300 listings evaluated; per-category match accuracy (`>= 85%`), `"no"` precision (`>= 90%`), and mismatch false-flag rate (`< 5%` at tuned `MISMATCH_CONFIDENCE_MIN`, disabling flags in non-qualifying categories); multi-pass consistency check on tricky subsets                                                                                                                                                            |
| **M6** | Consent, events, purchase, check-in & metering | Onboarding consent toggles, `/consent`, batched consent-gated `events.ts` + PostHog EU, `"I bought this"` + `/purchase` + local fallback, daily alarm + notification + banner + `/checkin`, `/delete-my-data`, `_shared/strip.ts`                                                                                                                                                                                                         | Unit tests for `strip.ts`, `pg_cron` housekeeping jobs present + back-dated-row purge test, consent-off zero `/events` & zero chat-row test, consent-on funnel DB check, debug check-in timer test, `/delete-my-data` cascade + reset test                                                                                                                                                                                         |
| **M7** | Closed beta hardening                          | **Entry gate:** production model selected, `eval/report.production.md` committed, thresholds re-tuned from it, deferred latency checks from M2/M4 passed on hosted Supabase. Then: in-panel feedback link, local error-log export button, performance pass (`< 50 ms` main-thread work per tile batch), fixture refresh if needed, 10–20 tester feedback fixes                                                                            | `>= 10` testers complete a purchase flow; zero open P1 bugs; extension error rate `< 1%` of page views; full `Vitest` + `Playwright` + `pnpm eval` pass                                                                                                                                                                                                                                                                            |
| **M8** | Chrome Web Store release                       | Icons, screenshots, Chrome Web Store listing (`"ShopSift – AI shopping advisor for Amazon"`), privacy policy matching consent table, `shopsift.co` landing page with 15s demo video, production Chrome build check                                                                                                                                                                                                                        | Production bundle secret/local-URL check passes; store listing & privacy disclosures verified; published on Chrome Web Store                                                                                                                                                                                                                                                                                                       |

### Gate commands per milestone (all listed commands must exit 0 before the milestone is complete)

| Command                                | What it runs                                                        | Required at                            |
| :------------------------------------- | :------------------------------------------------------------------ | :------------------------------------- |
| `pnpm typecheck`                       | `tsc --noEmit` for extension, backend and eval                      | M0–M8                                  |
| `pnpm lint`                            | ESLint + Prettier check                                             | M0–M8                                  |
| `pnpm test`                            | All Vitest unit/fixture/schema tests (incl. hash test vectors)      | M0–M8                                  |
| `pnpm test:functions`                  | Edge-function tests against local Supabase (`supabase start`)       | M0, M2–M6                              |
| `pnpm e2e`                             | Playwright smoke test with the built extension and mocked backend   | M1, M4, M6–M8                          |
| `pnpm eval`                            | Accuracy eval on the local model → `eval/report.md`                 | M2–M5, and on any prompt/parser change |
| `pnpm eval:prod`                       | Accuracy eval on the production model → `eval/report.production.md` | Before M7, M8                          |
| `pnpm bench:local`                     | Local sanity benchmark → `eval/local-bench.md` (informational)      | M2, M4                                 |
| `pnpm build:prod && pnpm check:bundle` | Production build + secret/local-URL scan of the bundle              | M6–M8                                  |

At the end of each milestone, the agent reports the output summary of every required command plus the milestone's acceptance checklist with pass/fail per item.

---

## Configuration & Defaults

### Extension (`extension/.env`)

- `VITE_SUPABASE_URL` — Backend base URL
- `VITE_SUPABASE_ANON_KEY` — Public anon key
- `VITE_POSTHOG_KEY` — Product analytics key (used only after `consent_research = true`)
- `VITE_DEBUG_CHECKIN_MINUTES` — Dev-only override shortening 30-day check-in delay

### Backend & Local Eval Environment

- `LLM_API_KEY` — Provider/gateway API key (or empty/local token when targeting local `qwen3.6:35b` endpoint)
- `LLM_BASE_URL` — Endpoint URL (points to local `qwen3.6:35b` server during local dev/evals, e.g. `http://host.docker.internal:11434/v1`; production provider URL in hosted Supabase)
- `LLM_API_STYLE` — `openai` | `anthropic` (`DEFAULT openai` locally; set to match the production provider)
- `LLM_DISABLE_THINKING` — `true` (`DEFAULT`) for `/extract` and `/match`
- `CHAT_MODEL` — Model ID for `/chat` (e.g. `qwen3.6:35b` during local testing/evals)
- `FAST_MODEL` — Model ID for `/extract` and `/match` (e.g. `qwen3.6:35b` during local testing/evals)
- `CHAT_ALLOWANCE_PER_MONTH` — `30` (`DEFAULT`)
- `MATCH_CONFIDENCE_MIN` — `0.6` (`DEFAULT`)
- `MISMATCH_CONFIDENCE_MIN` — `0.85` (`DEFAULT`, tuned via `pnpm eval`)
- `MAX_PRODUCTS_PER_MATCH` — `20` (`DEFAULT`)
- `MAX_CRITERIA_PER_MATCH` — `12` (`DEFAULT`)
- `LOCAL_DEV_MAX_BATCH` — `3` (`DEFAULT`; products per `/extract`/`/match` batch when `LLM_BASE_URL` is local)
- `LOCAL_DEV_TIMEOUT_MS` — `120000` (`DEFAULT`; model call timeout when local; production `20000`)
- `RETENTION_CHAT_MONTHS` — `12` (`DEFAULT`)
- `RETENTION_EVENTS_MONTHS` — `24` (`DEFAULT`)

### Defaults for Open Product Decisions (change here, then tell the agent)

| Decision            | DEFAULT                                                                         |
| :------------------ | :------------------------------------------------------------------------------ |
| Primary market      | UK (`amazon.co.uk`); `amazon.com` supported by the same adapter                 |
| Second store        | None in MVP                                                                     |
| Browser             | Chrome only                                                                     |
| Production AI model | Chosen before M7 by eval accuracy per cost (cloud model, never the local model) |
| Check-in channel    | Browser notification + in-panel banner; no email                                |
| Name and domain     | ShopSift, `shopsift.co` (`shopsift.net` as redirect)                            |
| Accent colour       | Teal `#0F766E`                                                                  |

### Definition of Done (MVP)

All milestone acceptance items pass (including deferred production latency checks), `eval/report.production.md` meets targets, and the extension is published on the Chrome Web Store with data disclosures that exactly match the consent and storage matrix.
