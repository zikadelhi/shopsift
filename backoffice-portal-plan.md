# Backoffice Portal - Phased Implementation Plan

## Overview
The backoffice portal monitors Amazon DOM changes, parse health, and extension usage metrics. Alerts are displayed internally in the dashboard (no external webhooks). Data retention is 6 months. Dashboard is hosted on gajba (Linux server) and uses Supabase admin auth.

---

## Phase 1: Telemetry Schema & Extension Instrumentation

### Step 1.1: Extend Event Schema
**Files:** `backend/supabase/functions/_shared/schemas.ts`, `extension/src/core/types.ts`

Add new event types to the event envelope:
- `parse_health` — props: `store`, `page_type` ('search'|'product'), `success`, `duration_ms`, `selector_count`, `store_version`
- `parse_failure` — props: `store`, `page_type`, `error_type` ('captcha'|'timeout'|'missing_fields'|'dom_change'), `details`
- `extension_health` — props: `event_type` ('captcha_detected'|'fetch_limit'|'api_error'), `store`, `details`

### Step 1.2: Add Extension Version to Events
**Files:** `extension/src/core/types.ts`, any event-sending code

Include `extensionVersion` from `browser.runtime.getManifest().version` in all event envelopes.

### Step 1.3: Instrument Search Parsing
**Files:** `extension/src/adapters/amazon/search.ts`

Add timing and success tracking to `parseSearchTiles()`:
- Measure parse duration
- Count tiles parsed
- Track selector match count
- Send `parse_health` event on success, `parse_failure` on failure

### Step 1.4: Instrument Product Parsing
**Files:** `extension/src/adapters/amazon/product.ts`

Add timing and success tracking to `parseProductPage()`:
- Measure parse duration
- Count bullets, spec rows
- Track which selectors matched
- Send `parse_health` event on success

### Step 1.5: Instrument CAPTCHA & Fetch Events
**Files:** `extension/src/core/fetchQueue.ts`

Send telemetry when:
- CAPTCHA is detected → `extension_health` with `captcha_detected`
- Fetch limit reached → `extension_health` with `fetch_limit`
- Product extraction fails → `parse_failure` event

### Step 1.6: Create Event Sending Utility
**Files:** `extension/src/core/telemetry.ts` (new)

Create a centralized telemetry module:
- Batch events (max 50 per batch)
- Respect research consent gate
- Retry on failure (max 3 attempts)
- Never disrupt shopping UX

### Step 1.7: Write Tests
**Files:** `extension/src/core/telemetry.test.ts` (new)

Test:
- Event schema validation
- Consent gate enforcement
- Batch sending
- Error handling (non-disruptive)

---

## Phase 2: Backend Aggregation & Dashboard API

### Step 2.1: Create Migration 0006
**Files:** `backend/supabase/migrations/0006_backoffice_telemetry.sql`

Create:
- `backoffice_alerts` table: `id`, `severity`, `store`, `message`, `details`, `active`, `acknowledged`, `created_at`, `resolved_at`
- Materialized view `mv_parse_health_daily`: daily parse success rates per store
- Materialized view `mv_store_usage_daily`: daily active users, search volume per store
- Materialized view `mv_parse_duration_percentiles`: p50/p90/p99 parse duration per store

### Step 2.2: Update Retention Policy
**Files:** `backend/supabase/migrations/0006_backoffice_telemetry.sql`

Update cron jobs:
- Purge events older than 6 months (was 24)
- Purge chats older than 6 months (was 12)
- Add purge job for `backoffice_alerts` older than 6 months

### Step 2.3: Create Dashboard API Edge Function
**Files:** `backend/supabase/functions/dashboard/index.ts` (new)

Endpoints:
- `GET /functions/v1/dashboard/parse-health` — parse success rates, duration stats
- `GET /functions/v1/dashboard/store-stats` — daily active users, search volume
- `GET /functions/v1/dashboard/alerts` — active and recent alerts
- `POST /functions/v1/dashboard/alerts/ack` — acknowledge an alert
- `GET /functions/v1/dashboard/config` — get dashboard config flags

### Step 2.4: Create Alert Checker Edge Function
**Files:** `backend/supabase/functions/alert-checker/index.ts` (new)

Checks:
- Parse success rate < 80% for any store → `warning` alert
- Extract endpoint error rate > 5% → `critical` alert
- No events from a store in 24h → `warning` alert
- DOM structure changes detected (spec row count anomaly) → `info` alert

Run via pg_cron every 5 minutes.

### Step 2.5: Write Tests
**Files:** `backend/supabase/functions/_shared/dashboard.test.ts` (new)

Test:
- Dashboard API response format
- Alert checker logic
- Materialized view queries

---

## Phase 3: Dashboard UI

### Step 3.1: Setup Vite + React + Tailwind Project
**Files:** `backoffice/` (new directory)

Initialize:
- Vite React TypeScript project
- Tailwind CSS
- Supabase client (admin SDK)
- Basic routing (React Router)

### Step 3.2: Auth Layer
**Files:** `backoffice/src/auth.ts` (new)

Implement Supabase admin auth:
- Login page with email/password
- Admin session management
- Protected route wrapper

### Step 3.3: Parse Health Dashboard Page
**Files:** `backoffice/src/pages/ParseHealth.tsx` (new)

Display:
- Parse success rate chart (last 30 days) per store
- Parse duration percentile chart (p50/p90/p99)
- Failure type breakdown (pie chart)
- Store comparison table

### Step 3.4: Store Stats Page
**Files:** `backoffice/src/pages/StoreStats.tsx` (new)

Display:
- Daily active users per store
- Search volume trend
- Panel open frequency
- Chat usage stats

### Step 3.5: Alerts Page
**Files:** `backoffice/src/pages/Alerts.tsx` (new)

Display:
- Active alerts (sorted by severity)
- Alert history (last 30 days)
- Acknowledge button
- Filter by store/severity

### Step 3.6: Settings Page
**Files:** `backoffice/src/pages/Settings.tsx` (new)

Display:
- Amazon change detection flag
- Maintenance mode toggle
- Alert configuration

### Step 3.7: Deploy to gajba
**Files:** `backoffice/nginx.conf` (new)

Nginx config for:
- Serve static files
- Proxy API requests to Supabase
- HTTPS with Let's Encrypt

---

## Phase 4: User Notice Banner

### Step 4.1: Add Config Endpoint
**Files:** `backend/supabase/functions/dashboard/index.ts`

Add config endpoint:
- `amazon_changes_detected` boolean flag
- `maintenance_mode` boolean flag
- `notice_message` string (optional)

### Step 4.2: Extension Checks Config on Startup
**Files:** `extension/src/core/config.ts` (new)

Fetch config from dashboard API on extension install/refresh.

### Step 4.3: Show Banner in Panel
**Files:** `extension/entrypoints/sidepanel/main.tsx`

If `amazon_changes_detected` is true:
- Show yellow warning banner at top of panel
- Message: "Amazon recently changed their website. We're working on updates."
- "Notify me when fixed" button (sends telemetry)

---

## File Structure After Completion

```
backoffice/
├── src/
│   ├── auth.ts
│   ├── pages/
│   │   ├── ParseHealth.tsx
│   │   ├── StoreStats.tsx
│   │   ├── Alerts.tsx
│   │   └── Settings.tsx
│   └── App.tsx
├── nginx.conf
├── package.json
└── vite.config.ts

backend/supabase/
├── functions/
│   ├── dashboard/
│   │   └── index.ts
│   └── alert-checker/
│       └── index.ts
├── migrations/
│   ├── 0006_backoffice_telemetry.sql
│   └── 0007_backoffice_cron.sql
└── functions/_shared/
    ├── schemas.ts (updated)
    └── dashboard.test.ts (new)

extension/src/
├── core/
│   ├── telemetry.ts (new)
│   ├── telemetry.test.ts (new)
│   ├── config.ts (new)
│   ├── types.ts (updated)
│   └── api.ts (updated)
├── adapters/amazon/
│   ├── search.ts (updated)
│   └── product.ts (updated)
└── core/
    └── fetchQueue.ts (updated)
```

---

## Testing Strategy

### Unit Tests
- Event schema validation (Zod)
- Telemetry batch sending
- Alert checker logic
- Dashboard API responses

### Integration Tests
- Events flow from extension → backend → DB
- Materialized views return correct aggregates
- Dashboard API returns expected format

### Manual Tests
- Dashboard loads on gajba
- Alerts trigger correctly
- Banner shows/hides correctly
- Consent gate respected

---

## Rollout Order

1. Phase 1 (telemetry schema + instrumentation) — deploy first
2. Phase 2 (backend aggregation + API) — deploy second
3. Phase 3 (dashboard UI) — deploy third
4. Phase 4 (user notice banner) — deploy last

Each phase is independently testable before moving to the next.
