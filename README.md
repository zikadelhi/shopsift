# ShopSift

ShopSift is a Chrome Manifest V3 extension that helps shoppers compare Amazon
listings against their own criteria. The product and technical contracts live
in [SPEC.md](./SPEC.md); the business context is in
[docs/PRODUCT_BRIEF.md](./docs/PRODUCT_BRIEF.md).

## Requirements

- Node.js 20.19 or newer
- pnpm 12.23.0 (available through Corepack)
- Docker Desktop for local Supabase
- Ollama with `qwen3.6:35b` for local model work

## Local setup

```sh
corepack pnpm install
corepack pnpm exec supabase --workdir backend start
```

Copy the local API URL and anon key printed by Supabase into
`extension/.env.local`, using `extension/.env.example` as the template. Copy
the local service-role key into a local backend secrets file only; it must
never be placed in extension configuration.

Run the extension with:

```sh
corepack pnpm dev
```

Load the generated Chrome extension from `extension/.output/chrome-mv3` in
`chrome://extensions`. On Amazon UK or US search pages, sponsored listings are
dimmed and marked “Ad” by default. Choose **Mark ads** or **Remove ads** at the
top of the extension side panel to control how sponsored listings appear.
Parsed result tiles are also logged to the content-script console.
Installation registration becomes active once the local Supabase URL and
public anon key are configured. The `/extract` and `/match` functions use
`FAST_MODEL` by default (`MATCH_MODEL` can override matching), while `/chat`
uses `CHAT_MODEL`; configure `LLM_BASE_URL` and `LLM_API_STYLE` in the backend
environment. For Ollama on port `11434`, the backend uses its native chat
endpoint so `LLM_DISABLE_THINKING` is honored; set it to `false` only when the
configured model requires thinking mode. Keep the Supabase
service-role key and any provider key out of extension configuration. Copy
the root `.env.example` to
`backend/.env.local` for local function settings. Local model calls use the
configured 120-second timeout. The side panel supports advisor chat and a
locally saved criteria checklist, and reports visible-listing extraction
progress and verified vs. unverified counts. Chat transcripts are sent to the
model but are stored by the backend only when chat-storage consent is enabled;
quota metering retains an empty session marker when it is not.

On Amazon search pages, visible organic listings receive fit badges and
tooltips after product specs and criterion matches are available. `/match`
accepts up to 20 products and 12 criteria, validates criterion hashes and
verbatim evidence, and caches matches by product page hash. The shared cache
retains the page title and bullets needed to ground matching; older cache
entries are refreshed once to populate the source bullets. Local-model
requests are limited to 3 products per batch. To limit Amazon requests, each
search view automatically fetches at most 5 uncached product pages, one at a
time, with at least 700 ms between fetch starts; cache hits do not consume
this allowance. When more visible listings are waiting, the product
specifications section in Settings offers an explicit **Check up to 5 more
listings** action. Each press can make up to five further Amazon product-page
requests and respects the same pacing and CAPTCHA cooldown.
Ticking, unticking, or changing the importance of an already matched criterion
recalculates scores locally; those actions do not call the backend.
Scores with an unverified must-have are labelled provisional and use an amber
indicator even if their numeric score is high. The score itself still reflects
only verified criteria, so an unverified must-have is not a confirmed match.
For boolean criteria requiring a feature to be present, a negative model
verdict is treated as unknown unless its evidence explicitly contains negative
wording. This conservative rule can leave some genuine mismatches unverified.
High-confidence mismatch chips are shown independently of fit scores at the
default 0.85 confidence threshold. Category-specific mismatch qualification
remains part of the M5 evaluation.

To run extraction locally, serve the Edge Functions with the backend
environment loaded:

```sh
corepack pnpm exec supabase --workdir backend functions serve \
  --env-file backend/.env.local
```

## Verification

```sh
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
corepack pnpm test:functions
```

The optional chat-category evaluation calls the configured local model
sequentially and may take several minutes:

```sh
LLM_BASE_URL=http://127.0.0.1:11434/v1 \
CHAT_MODEL=qwen3.6:35b \
corepack pnpm --filter @shopsift/extension test:chat-eval
```

For the isolated browser smoke test, keep the local Edge Functions server
running with `corepack pnpm exec supabase --workdir backend functions serve
--no-verify-jwt`, then run:

```sh
corepack pnpm e2e
```

The test uses a temporary Chrome profile and local Amazon search fixtures for
both supported stores. It verifies install registration, the first-run
callout's panel-open/fallback path, sponsored/organic classification, both ad
display modes, late-loaded tile handling, and the absence of page-console
errors.

Work one milestone at a time as described in
[.cursor/rules/shopsift.mdc](./.cursor/rules/shopsift.mdc).
