# ShopSift — Website Copy & Product Description

> **Purpose:** This document provides a complete product overview, feature list, and copy recommendations for optimizing the ShopSift landing page, Chrome Web Store listing, and marketing materials. Use this as the source of truth when generating or rewriting website copy.
>
> **Last updated:** 2026-01-01
> **Supported stores:** Amazon UK (amazon.co.uk), Amazon US (amazon.com), Amazon DE (amazon.de)
> **Target browser:** Chrome (Manifest V3)

---

## 1. Product Overview

### One-line pitch

**ShopSift is a free Chrome extension that uses AI to score Amazon listings against your personal requirements — live, on the page.**

### Short description (1–2 sentences)

ShopSift puts an AI shopping advisor in your browser side panel. Chat about what you need, tick your must-haves, and every Amazon listing on the page gets a live fit score. Sponsored clutter gets dimmed so you can focus on what actually matches.

### Medium description (3–5 sentences)

Shopping on Amazon is overwhelming. Sponsored ads take up half the page, product titles make bold claims that specs contradict, and most people don't know which criteria actually matter for their purchase. ShopSift changes that.

Install the extension, search Amazon, and open the side panel to tell the AI what you're looking for. It asks a few smart questions, then proposes a checklist of requirements — Mini-LED, ≥ 1,000 nits, under £1,200, PFAS-free, and so on. Tick or untick items to refine your criteria, and every organic listing on the page instantly gets a fit score from 1 to 10. High-confidence mismatches are flagged (e.g., "title says cotton, specs say 78% polyester"). Sponsored listings are dimmed by default so they don't distract.

Everything runs in your browser. No account needed. No data sold. The extension is free because aggregated, anonymised shopping insights are sold to brands — not because your personal data is the product.

---

## 2. Key Features

### AI Shopping Advisor (Side Panel Chat)

Tell the AI what you're buying — "TV for a bright living room, under £1,200" — and it asks a few smart questions, explains which criteria matter, and proposes a personalised checklist of requirements. The chat uses a capable cloud model (or a local model during development) to understand context and give genuine advice, not generic lists.

**Key differentiator:** Unlike ChatGPT or Gemini, ShopSift turns advice into live, adjustable filters on the actual Amazon listings you're looking at.

### Live Fit Scores (1–10)

Every organic listing on the page gets a fit score based on your ticked criteria. Scores are computed deterministically — the AI provides per-criterion judgements with evidence quotes, but the final score is calculated by a deterministic scoring engine. Badges appear directly on product tiles, with a tooltip showing which criteria matched and which are unverified.

**Performance:** Ticking or unticking a criterion re-scores all visible tiles in under 200 ms with zero network calls.

### High-Confidence Mismatch Flags

When a product title makes a claim that contradicts the spec table (e.g., "100% cotton" in the title but "78% polyester" in the specs), ShopSift flags it with a high-confidence mismatch chip. Flags only appear when confidence is above 0.85, so false positives stay low.

### Sponsored Listing Control

Sponsored placements are marked "Ad" and dimmed by default. Choose **Mark ads** or **Remove ads** at the top of the side panel to control how sponsored listings appear. This is the feature that most users notice within the first 10 seconds.

### Criteria Checklist (Persisted Per Product Type)

Each requirement becomes a checkbox in the side panel. Save your criteria per product type and reuse them next time. Unticking a criterion that's too expensive or unavailable re-scores the listings instantly.

### Purchase Tracking & 30-Day Check-In

After buying, click "I bought this" in the panel. Thirty days later (or via a debug timer during development), ShopSift asks if you're still happy with your purchase. This data helps build the anonymised insights sold to brands.

### Quiet Mode

For quick buys, toggle quiet mode to dim sponsored tiles and run basic title-vs-spec checks — no panel, no setup, no friction.

### Privacy-First Design

- Consent-gated telemetry (both toggles off by default)
- Personal identifiers are automatically stripped from chat transcripts
- No images, reviews, prices of other sellers, order history, or account data collected
- "Delete my data" button in settings
- GDPR-grade from day one

---

## 3. User Flow

A typical ShopSift session takes about 30 seconds to set up and 2 minutes to use:

1. **Search.** User searches Amazon for "TV" (or any product).
2. **Open panel.** User clicks the ShopSift toolbar icon (or the first-run prompt above results).
3. **Chat.** User types "TV for a bright living room, under £1,200". The AI asks a few short questions, then proposes 4–7 checkable criteria.
4. **Score.** Visible organic tiles show fit badges (e.g., "8/10" and "2 unverified"). Sponsored tiles are dimmed.
5. **Refine.** User unticks "Mini-LED" (too expensive). Badges update instantly.
6. **Buy.** User clicks the best-matching tile, buys on Amazon.
7. **Check-in.** 30 days later, ShopSift asks: "Still happy with your TV?"

---

## 4. Supported Stores & Regions

| Store | URL | Currency | Language Support |
|-------|-----|----------|-----------------|
| Amazon UK | amazon.co.uk | GBP (£) | English |
| Amazon US | amazon.com | USD ($) | English |
| Amazon DE | amazon.de | EUR (€) | German, English |

Amazon DE was added to support the DACH market. The extension handles both German-language and English-language product pages through the same adapter system.

---

## 5. Technical Architecture

### Stack

| Layer | Technology |
|-------|------------|
| Extension framework | WXT, TypeScript (strict), Manifest V3 |
| UI | React 18 + Tailwind CSS |
| Schema validation | Zod |
| Unit & DOM tests | Vitest + happy-dom |
| E2E browser tests | Playwright |
| Backend | Supabase (EU region): Postgres + Edge Functions (Deno, TypeScript) |
| AI runtime | Cloud model via `LLM_BASE_URL` (configurable) |
| Product analytics | PostHog EU (consent-gated) |
| Package manager | pnpm (workspaces) |

### How It Works

1. **Content script** parses Amazon search tiles, dims sponsored listings, and injects fit badges.
2. **Side panel** renders the AI chat, criteria checklist, and purchase tracking.
3. **Background service worker** routes messages, handles install registration, and triggers 30-day check-in notifications.
4. **Backend Edge Functions** validate inputs, enforce rate limits, call the AI model, and store consented data.

### Two-Model Policy

- **Local model** (`qwen3.6:35b`): Used during development for prompt iteration and accuracy evaluation. Zero cost, proves correctness.
- **Production model**: Chosen by eval accuracy per cost. Used in the live extension for chat and spec extraction.

---

## 6. Business Model

### Free for Shoppers

ShopSift is completely free for users. No accounts, no payments, no affiliate links.

### Paid for Brands

Aggregated, anonymised demand insights are sold to brands, category managers, and market research agencies. Each report covers:

- What shoppers asked the AI before buying
- Which criteria they required and which they dropped as too expensive
- What they compared and ultimately bought
- 30-day satisfaction rates

**Pricing hypothesis:** €15–30k per client, per category, per market, per year. A category-market becomes sellable at about 3,000 purchases a year.

### Data Governance

- Aggregated outputs only, small segments suppressed
- Scores can't be bought, with no sponsored placement or badges
- Willingness-to-pay reported in coarse price bands only
- Never individual transcripts or user-level data

---

## 7. Competitive Positioning

| Player | What They Have | What They Lack |
|--------|---------------|----------------|
| Gemini in Chrome, Perplexity Comet | Side panels that read the page | Live checklist re-scoring every tile; ad-funded, so won't hide sponsored results |
| Amazon Rufus | Assistant inside Amazon | Neutrality; earns from ads this hides; single store |
| ChatGPT & Gemini | Good advice on criteria | No link to live listings; shopper still checks each one by hand |
| Ad-hiding extensions (De-Sponsor) | Free ad hiding | Advice, scoring, data, a business model |
| NielsenIQ, Circana | Sales, panel and shelf data | Shoppers' questions, criteria at decision time, 30-day satisfaction |

**ShopSift's defence:** Neutrality across stores (structurally hard for Amazon and Google), saved criteria (mild lock-in), and the data once at scale.

---

## 8. Copy Optimization Recommendations

### Landing Page (shopsift.co)

**Hero section:**
- Headline: "Shop Amazon without the ads, the guesswork, and the mismatched specs."
- Sub-headline: "AI shopping advisor in your browser. Live fit scores on every listing. Sponsored clutter dimmed."
- CTA: "Add to Chrome — Free"
- Demo video: 15-second screen recording showing the side panel, criteria checklist, and live scores appearing on tiles.

**Feature sections (3 columns):**
1. **AI Advisor** — "Tell it what you need. It asks smart questions, proposes requirements, and explains how they affect price."
2. **Live Scores** — "Every organic listing gets a fit score 1–10. Untick a criterion and badges update in under 200 ms."
3. **Ad Control** — "Sponsored listings are dimmed and marked by default. Choose mark or remove."

**Social proof section:**
- "Title says cotton, specs say polyester" — share card screenshot
- "8/10 fit score" — tile badge screenshot
- Testimonials from beta testers (when available)

**Privacy section:**
- "Your searches and questions, anonymised and pooled, tell manufacturers what to build. That's why it's free."
- Consent toggles: research and chat (both off by default)
- "Delete my data" button

**FAQ section:**
- Q: "Is this free?" A: "Yes. Completely. No account needed."
- Q: "How do you make money?" A: "Aggregated, anonymised shopping insights are sold to brands. Your personal data is never sold."
- Q: "Does it work on mobile?" A: "Chrome extension for desktop. Mobile support is coming later."
- Q: "Which stores?" A: "Amazon UK, US, and Germany. More stores planned."
- Q: "Is my data safe?" A: "Consent-gated telemetry. Personal identifiers stripped. GDPR-grade from day one."

### Chrome Web Store Listing

**Short description (132 chars max):**
"AI shopping advisor for Amazon. Live fit scores, ad dimming, criteria checklist. Free, no account needed."

**Full description:**
```
ShopSift puts an AI shopping advisor in your Chrome side panel. Chat about what you need, tick your must-haves, and every Amazon listing gets a live fit score. Sponsored clutter is dimmed so you can focus on what actually matches.

Features:
• AI Shopping Advisor — Chat about your needs, get smart questions and requirement proposals
• Live Fit Scores (1–10) — Every organic listing scored against your criteria, updating in under 200 ms
• High-Confidence Mismatch Flags — "Title says cotton, specs say polyester" caught automatically
• Sponsored Listing Control — Mark or remove ads with one click
• Criteria Checklist — Saved per product type, reusable next time
• Purchase Tracking & 30-Day Check-In — "Still happy with your purchase?"
• Quiet Mode — Quick buys with no panel, no setup
• Privacy-First — Consent-gated, no account needed, GDPR-grade

Supported stores: Amazon UK, Amazon US, Amazon DE.
```

### Key Messaging Pillars

1. **Speed to value:** First 10 seconds — ads gone, scores on every tile, a live checklist.
2. **Neutrality:** Works across stores, not owned by Amazon or Google.
3. **Privacy:** Your data is never the product. Aggregated insights only.
4. **Free forever:** No account, no payment, no affiliate links.

### Tone & Voice

- **Friendly but expert:** Like a knowledgeable friend who shops a lot.
- **Direct, not hype-y:** No "revolutionary" or "game-changing." Just facts.
- **Empathetic to frustration:** Acknowledge that Amazon search pages are cluttered and confusing.
- **Transparent about business model:** Explain how it's free without being defensive.

### Words to Avoid

- "Revolutionary," "game-changing," "disruptive"
- "Best," "ultimate," "perfect"
- "AI-powered" (use "AI" only when describing what it actually does)
- "Free forever" (use "free, no account needed" instead)

### Words to Use

- "Live," "instant," "on the page"
- "Fit score," "criteria," "checklist"
- "Dimmed," "marked," "sponsored"
- "Anonymised," "consent-gated," "privacy-first"
- "Free," "no account," "no setup"

---

## 9. SEO Keywords

Primary keywords:
- Amazon shopping extension
- Amazon ad blocker Chrome
- Amazon product comparison tool
- AI shopping assistant Chrome
- Amazon fit score extension

Secondary keywords:
- Amazon sponsored ads dimmer
- Amazon product spec checker
- Amazon criteria checklist
- Amazon misleading listings detector
- Chrome extension for Amazon shopping

Long-tail keywords:
- "Amazon extension that dims sponsored ads"
- "AI shopping assistant for Amazon Chrome"
- "Amazon product comparison tool with fit scores"
- "Chrome extension to check Amazon product specs"

---

## 10. Brand Guidelines

**Name:** ShopSift
**Domain:** shopsift.co (primary), shopsift.net (budget alternative)
**Tagline:** "Sift through Amazon. Find what fits."
**Verb:** "to sift" — to go through a lot of material to separate what's useful from the rest

**Trademark status:** No conflicting marks found in TMview (EU, national, other offices) as of 28 Nov 2026. A dormant Firefox add-on called ShopSift exists (0 users, last updated July 2024). Sift Science owns registered SIFT marks for fraud-prevention software in the US — different market, unlikely dispute.

---

## 11. Growth Channels

1. **Organic Chrome Web Store:** SEO for Chrome extension store listings
2. **SEO landing pages:** Public spec-check pages ranking in Google (future)
3. **Share cards:** "Title says cotton, specs say polyester" — shareable screenshots
4. **Creator partnerships:** YouTube and TikTok product reviewers ("don't buy this" content)
5. **Referral program:** "Send to a friend: you both get 10 extra advisor sessions" (future)
6. **Open-source extension code:** Build trust with privacy-conscious early adopters (future)

---

## 12. Risk & Mitigation Summary

| Risk | Severity | Mitigation |
|------|----------|------------|
| Organic growth stalls | High | Designed virality loop (SEO, share cards, referrals) |
| Weak value or retention | High | User check before building; quiet mode for quick buys |
| Google/Comet copies feature | Medium–High | Neutrality and ad hiding they can't match; move fast |
| False spec flags destroy trust | Medium | Accuracy test set; "specs unverified" below threshold |
| Privacy/GDPR pushback | High | Opt-in consent, PII stripping, aggregated outputs only |
| Cloud inference cost | Medium | Chat allowance; track cost per active user |
| Store layout changes | Medium | Isolated selectors; cache specs; Amazon only in MVP |

---

*End of document. For questions about this copy, refer to SPEC.md (technical source of truth) and docs/PRODUCT_BRIEF.md (business context).*
