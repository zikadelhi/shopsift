# ShopSift — Product Brief

> Context for the build. **SPEC.md is the source of truth for what to build**; where this brief and SPEC.md differ, SPEC.md wins.

Nov 28, 2026 · @Lav

## Summary

ShopSift is a free browser extension with an AI shopping advisor in a side panel, for any product. The shopper works out their requirements in chat, then ticks or unticks them in a checklist, and every listing on the store page is scored 1–10 against them, live. Sponsored clutter is dimmed. Revenue comes later, from aggregated, anonymised demand insights sold to brands: what shoppers asked, what they required, what they bought and whether they were still happy after 30 days.

**Setup:** self-funded with up to €100k, no founder salary, built part-time with AI coding. UK/US first, Amazon only and Chrome only in the MVP.

**Main risk:** whether shoppers get enough value to keep using it and share it without paid ads. B2B demand is tested lightly in the background.

**Verdict:** worth the time now, and worth real money only in gated tranches. About €15k gets a working product and real retention data within 3 months. Release more money only when the user gates pass.

*All figures are planning estimates, not sourced market data, unless linked.*

## Problem

Shoppers struggle to find the right product on Amazon, and before a considered purchase they don't know which criteria matter.

- **Ad clutter.** Sponsored placements take a large share of a search page; one ad-blocker vendor claims 40–60%.

- **Misleading listings.** Titles claim "cotton" or "PFAS-free" while the spec table says otherwise.

- **No guidance on what matters.** For a TV or a pan, most people don't know which specs matter or how they affect price. Many already research in ChatGPT or Gemini, then search Amazon by hand for what the chatbot recommended, checking listings one by one.

Shoppers don't want to leave Amazon: delivery, returns and price keep them there.

## Product

An AI shopping advisor in a side panel next to the store. Any product, any category: the AI does the work, with no setup per category.

**Layout:** the store takes two thirds of the screen, the side panel one third (resizable). The panel opens from the ShopSift toolbar icon; on the first Amazon search after install, a one-time prompt above the results opens it too.

1.  **Requirements chat.** The shopper says what they're buying ("TV for a bright living room"). The AI explains which criteria matter and how they affect price, asks a few questions, and proposes requirements.

2.  **Criteria checklist at the bottom of the panel.** Each requirement becomes a checkbox, e.g. ☑ Mini-LED ☑ ≥ 1,000 nits ☑ under £1,200. Unticking a criterion that's too expensive or unavailable re-scores the listings instantly. **This is the key difference from ChatGPT and Gemini:** advice becomes live, adjustable filters on the actual listings.

3.  **Live fit score 1–10 on each tile.** Organic listings on screen are checked against the ticked criteria, using product pages fetched from the user's own session. Mismatches ("title says cotton, specs say 78% polyester") are flagged only at high confidence; otherwise the tile says "specs unverified".

4.  **How criteria affect price (after the MVP, once the cache has enough data).** E.g. "Mini-LED starts at £900", "PFAS-free adds about £12". Computed from the shared spec cache across all users' searches, not only the 3–4 tiles on screen. Shown only above a minimum sample (e.g. 15+ comparable items), with its basis stated ("based on 140 listings seen this month").

5.  **Quiet mode for quick buys.** Sponsored tiles dimmed and basic title-vs-spec checks, with no panel and no setup.

6.  **Saved criteria per product type,** reused next time.

7.  **Purchase and 30-day check-in.** Starts with a manual "I bought this" button. Opt-in order-page detection comes later. Early purchase counts undercount real buys, so treat early conversion figures as directional only, and keep them out of brand pilots until order detection is live.

**Panel behaviour:** Chrome only opens a side panel when the user clicks something, so it never opens by itself. On the first Amazon search after install, a small prompt above the results opens it in one click; dismissing the prompt hides it for good. The toolbar icon always opens the panel.

**Inference cost:** the chat uses a capable cloud model, but only on considered purchases. Tile scoring uses a cheap cloud model (an estimated €0.0001–0.0003 per product); Chrome's on-device model is a later cost optimisation. During development, a local Qwen model on your own hardware costs nothing, but it never serves users, and speed and accuracy thresholds are always checked on the production model.

**Limit:** desktop only at first. Mobile comes later, through an iOS Safari extension, a companion app or AI shopping agents.

## Growth

Growth has to come without paid ads, so installs have to spread by design. The MVP ships only the onboarding and the monthly chat allowance; public spec-check pages, share cards and referral rewards come after launch.

**Who first:** people who already install extensions. Ad-blocker users alone number in the tens of millions, and they're the ones annoyed by sponsored listings. Mainstream users come later, through a web version of the chat, mobile and AI agents.

**Install and first run:**

1.  A landing page with a 15-second demo video and one "Add to Chrome" button.

2.  On install: an onboarding page with consent choices and a "pin the icon" step. On the next Amazon search, ads are already dimmed and a small prompt above the results opens the advisor in one click.

3.  Publish on Chrome first. Edge (built-in sidebar, less crowded store) and Firefox follow after the MVP.

**Virality loop:**

- **Public spec-check pages that rank in Google,** e.g. "Is \[product\] really 100% cotton?". Only the extension's own derived verdicts and specs, never Amazon content.

- **Share card** when a misleading listing is caught: "Title says cotton, specs say polyester."

- **Creator partnerships** with YouTube and TikTok product reviewers who make "don't buy this" content.

- **Open-source extension code,** to earn the trust of privacy-conscious early adopters.

**Usage limits and referral:**

- Limit only the AI chat, which is the real cost, with a monthly allowance of advisor sessions. Scores, ad dimming and quiet mode stay unlimited, because they create the data and the felt value.

- Monthly, not weekly. Shopping comes in bursts, and a weekly cap hits people mid-purchase.

- Two-sided referral, offered right after the extension has helped someone, not when they hit the limit: "Send this to a friend: you both get 10 extra advisor sessions."

**Realistic odds:** [85% of Chrome extensions never pass 1,000 installs](https://www.debugbear.com/blog/chrome-extension-statistics); about 0.2% pass a million. [Honey reached about 1M users organically after a Reddit leak](https://fortune.com/2024/12/23/honey-extension-scam-drama), then scaled with [about 5,000 sponsored YouTube videos](https://www.aol.com/honey-scam-popular-money-saving-183326240.html). Planning view: 50k+ organic users in 12 months is maybe a 20–30% outcome even with a great product, and needs a viral moment plus the SEO loop.

**Metrics:** activation (share of installs that see a score in their first session); share of installs from shares and SEO; share of panel sessions ending with a criterion unticked and a click on a scored listing.

## Business model and exit

Free for shoppers. Paid for later by brands that want to know what to build. The consent pitch: *"Your searches and questions, anonymised and pooled, tell manufacturers what to build. That's why it's free."*

**What is sold, once categories reach volume:** aggregated reports and dashboards by product type and country. They cover:

- what shoppers asked the AI before buying,

- which criteria they required and which they dropped as too expensive,

- what they compared and bought,

- 30-day satisfaction.

Never individual transcripts or user-level data.

**Who buys:** brand product and category managers, market research and innovation agencies, and later retailers' buying teams.

**Pricing hypothesis:** €15–30k per client, per category, per market, per year. A category-market becomes sellable at about 3,000 purchases a year.

**Data:** structure later, but store the consented chats, criteria, choices and check-ins from day one. Before storing chats, strip identifiers automatically (emails, phone numbers, addresses, card-like numbers). Ordinary context such as "for my baby" stays in the transcript, but reports never show segments small enough to point to a person.

**Governance, public from day one:** aggregated outputs only, small segments suppressed; scores can't be bought, with no sponsored placement or badges; willingness-to-pay reported in coarse price bands only.

**Not available:** Amazon affiliate income. Amazon's Associates policies ban affiliate links in browser extensions.

**Exit thesis:** reach scale and a data asset before a big player copies the product, then be acquired. Likely buyers are data and insights firms (NielsenIQ, Circana) and payments or fintech players (PayPal bought Honey). A retailer is a less natural buyer, because once a retailer owns it, it's no longer neutral. Buyers pay for traction and data, not a feature lead.

## Competition and defence

The features can be copied; the neutral position is hard for incumbents to take.

| Player                                  | What they have                        | What they lack                                                                        |
|-----------------------------------------|---------------------------------------|---------------------------------------------------------------------------------------|
| Gemini in Chrome, Perplexity Comet      | Side panels that read the page        | Live checklist re-scoring every tile; ad-funded, so they won't hide sponsored results |
| Amazon Rufus                            | Assistant inside Amazon               | Neutrality; it earns from the ads this hides; single store                            |
| ChatGPT and other chatbots              | Good advice on criteria               | No link to the live listings; the shopper still checks each one by hand               |
| Ad-hiding extensions (De-Sponsor, etc.) | Free ad hiding                        | Advice, scoring, data, a business model                                               |
| Fakespot (Mozilla, shut down 2025)      | Review trust scoring, large user base | A sustainable revenue model                                                           |
| NielsenIQ, Circana, Stackline           | Sales, panel and shelf data           | Shoppers' questions, criteria at decision time, 30-day satisfaction                   |

**Defence:** neutrality across stores (structurally hard for Amazon and Google), saved criteria (mild lock-in), and the data once at scale. The differentiation must be visible in the first 10 seconds: ads gone, scores on every tile, a live checklist. **Check before building:** what Gemini in Chrome and Comet do today on an Amazon results page.

## Plan

Four phases, each released only when the previous gate passes. Total budget up to €100k; real spend is decided gate by gate.

**Decisions:**

- **Coverage:** any product, no category focus.

- **Core v1 feature:** side-panel chat with the live criteria checklist, plus quiet mode.

- **Market:** UK first (amazon.co.uk, easiest to test from Switzerland), with amazon.com supported by the same adapter: one language, the largest Amazon markets and the biggest insights budgets. DACH later; privacy GDPR-grade from day one.

- **Stores:** Amazon only (amazon.co.uk and amazon.com) in the MVP. A second store (e.g. Argos) comes after launch, only when telemetry shows demand.

- **Time:** 15–20 h/week in the calm next 3 months, with deep-focus milestones in months 0–3. After that the plan must survive about 5 h/week.

- **B2B:** 3–4 brand or agency calls in the background. A soft check before Phase 2 spending, not a gate.

| Phase                  | Months | Budget          | Gate                                                                                                | If missed                                                               |
|------------------------|--------|-----------------|-----------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------|
| 0\. Build + legal (SPEC.md M0–M8) | 0–3.5    | €10–15k         | Working build on Amazon UK/US; legal review done; accuracy test set passing on the production model | Fix before launch                                                       |
| 1\. Organic MVP        | 3.5–7    | €35–45k         | ≥5k weekly users by month 6; ≥25% week-4 retention; ≥20% check-in response                          | Fix the hook or activation; keep it as a personal tool if still missing |
| 2\. Scale + B2B pilots | 6–14   | €35–40k         | ≥25k weekly users by month 9, ≥75k by month 14; ≥2 paying pilots                                    | Stay a lean niche business, or stop                                     |
| 3\. Expansion          | 14+    | Revenue or seed | ~3k purchases/yr in target category-markets; repeat B2B renewals                                    | Raise only if traction warrants                                         |

**Fallback:** 75k weekly users by month 14 assumes the SEO and sharing loop works. Without it, plan for 20–30k, and decide in advance what the business is at that size.

**Cost watch:** cloud inference at 50k users × 20 checks a day × €0.0002 ≈ €6k a month, plus chat sessions. Track cost per active user from day one; on-device scoring is a later optimisation if costs grow.

**Name and brand: ShopSift.** To *sift* is to go through a lot of material to separate what's useful from the rest, which is exactly what the product does to a store's results. Working domain: **shopsift.co** (cheap to start).

- **Trademark screen (28 Nov 2026):** no mark containing "shopsift" in TMview (EU, national and other offices). A dormant Firefox add-on called ShopSift exists (0 users, last updated July 2024) and is probably the owner of shopsift.com, which expires 21 Dec 2026.

- **Main risk:** Sift Science owns registered SIFT marks for fraud-prevention software in the US and has brought oppositions before. A consumer shopping product is a different market, so a dispute is unlikely but possible, most likely as a US opposition rather than a lawsuit.

- **Plan:** use ShopSift now; check SIFT marks in classes 9, 35 and 42 in TMview; file an EUIPO application (classes 9 + 35 or 42) before the public launch, with a goods description that excludes fraud, risk and security; get a short attorney opinion before any US filing; set a backorder on shopsift.com, or approach the dormant owner.

## To validate and design before launch

1.  **How people already shop with AI.** Talk to 5–8 people, including those who research in Gemini or ChatGPT before searching Amazon. Watch them choose a TV or a pan.

2.  **What the competition does today.** Test Gemini in Chrome and Comet on an Amazon results page.

3.  **Spec-accuracy test set.** About 300 hand-labelled listings across 6–8 contrasting categories. Red mismatch flags go live only in categories with false flags under about 5%. Re-run on every prompt change and site layout change.

4.  **Direct measure of value.** Share of purchases where the user bought a higher-scored item than the top organic result, plus a one-question "did this help?" prompt after purchase.

5.  **Practical setup.** Recruit 10–20 testers in the US/UK before the public launch.

6.  **Legal.** Get a privacy lawyer's review of the consent text, the spec cache (normalised specs only, no images or review text), the chat-data policy and the Chrome Web Store user-data rules. Choose the legal entity and data controller (Swiss GmbH or UK Ltd).

7.  **Founder obligations.** If the pending transaction changes your role or contract, check rules on outside activities, non-compete and IP assignment before incorporating. Build on your own devices and accounts.

## Key risks

The biggest risk is organic growth stalling below the gates.

| Risk                                    | Severity    | Mitigation                                                                                                                    |
|-----------------------------------------|-------------|-------------------------------------------------------------------------------------------------------------------------------|
| Organic growth stalls                   | High        | Designed virality loop (SEO pages, share card, referral); zero setup needed for first value                                   |
| Weak value or retention                 | High        | User check before building; value metric; quiet mode for quick buys                                                           |
| Google or Comet ships the same feature  | Medium–High | Neutrality and ad hiding they can't match; move fast once gates pass                                                          |
| False spec flags destroy trust          | Medium      | Accuracy test set; "specs unverified" below threshold                                                                         |
| Privacy, GDPR or Chrome policy pushback | High        | Opt-in consent, separate order-page opt-in, personal details stripped from chats, aggregated outputs only, early legal review |
| Cloud inference cost                    | Medium      | Chat allowance; track cost per active user; on-device scoring after the MVP                                                   |
| Store layout changes or bot blocks      | Medium      | Parse the page first, fetch sparingly, cache specs, Amazon only in the MVP                                                    |
| No paid B2B demand at scale             | Medium      | Background brand calls; fallback as a lean niche or insights business                                                         |
| Founder time drops after month 3        | Medium      | Deep-focus work in months 0–3; run on telemetry afterwards                                                                    |

## Next 30 days

- [ ] Talk to 5–8 people about how they shop with AI; test Gemini in Chrome and Comet on Amazon

- [ ] Build the prototype on Amazon.co.uk and .com, following SPEC.md: side-panel chat, criteria checklist, live scores, quiet mode

- [ ] Build the first 100 of the 300-listing accuracy test set

- [ ] Brief a privacy lawyer: consent, chat data, order-page opt-in, spec cache, entity choice

- [ ] Recruit 10–20 US/UK testers

- [ ] Hold 2 background calls with brands or insights agencies

- [ ] Register shopsift.co and the ShopSift social handles; set a backorder on shopsift.com

- [ ] Search TMview for SIFT marks in classes 9, 35 and 42; decide on the EUIPO filing

## Sources

- [Mozilla: Fakespot shutdown](https://blog.mozilla.org/en/?p=79260)

- [Amazon Associates: no affiliate links in browser extensions](https://conductatlas.com/platform/amazon-associates/amazon-associates-program-policies/provision/CA-P-064498/prohibition-on-special-links-in-client-side-software/)

- [Chrome Prompt API (Gemini Nano)](https://developer.chrome.com/docs/ai/prompt-api)

- [De-Sponsor: claim of 40–60% sponsored share](https://chromewebstore.google.com/detail/gdkfehnloabjkmccddnjckpnlhcdcalh)

- [DebugBear: Chrome extension statistics](https://www.debugbear.com/blog/chrome-extension-statistics)

- [Fortune: Honey's organic start](https://fortune.com/2024/12/23/honey-extension-scam-drama)

- [Fortune/AOL: Honey's YouTube sponsorships](https://www.aol.com/honey-scam-popular-money-saving-183326240.html)
