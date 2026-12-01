# reactive-goal-ui

Standalone Cloudflare Workers prototype exploring **goal-driven pull / backward-chaining reactivity**, extending the [reactive-prompt](https://github.com/PaulKinlan/reactive-prompt) goal-schema idea documented at [aifoc.us/latency](https://aifoc.us/latency/).

## Architecture

1. **Goal Schemas & Pure Constraint Solver (`public/lib/goal-solver.js`)**
   - `GOAL_PACKS`: three declarative constraint schemas:
     - `book-trip` (10 constraints, conditional `international === true` gate for `passportExpiry` + `visaCheck`)
     - `sev1-postmortem` (14 constraints, conditional `customerDataExposed === true` gate for `dpaNotification` + `securitySignoff` + `complianceAddendum`)
     - `feature-launch` (13 constraints, conditional `collectsPii === true` gate for `privacyReviewId` + `retentionPolicyDays` + `privacyComplianceGate`)
   - `solveGoalFrontier(packId, facts, cache, changedKey)`: computes `activeNodes`, `inactiveConditional`, `satisfied`, `missingLeaves`, `readyToPull`, `blocked`, `invalidated`, and `reusedCached`.
   - `canonicalFactDiff(packId, prevFacts, nextFacts)`: normalizes extracted domain tokens (airports/cities, dates/durations, currency amounts, booleans) to provide Salsa-style early cutoff when paraphrased intake text produces identical canonical facts.

2. **Cloudflare Worker (`src/worker.ts`)**
   - `GET /`: serves `public/index.html` with strict CSP (`script-src 'self'`, `style-src 'self' https://fonts.googleapis.com`, `frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*`).
   - `POST /api/extract-facts`: deterministic intake extractor returning canonical facts, equality diff, and frontier summary.
   - `POST /api/pull-goal-node`: abort-aware NDJSON `ReadableStream` synthesizing one `readyToPull` derived node while honoring `request.signal`.

3. **Two-Gear Browser Client (`public/index.html`, `public/app.js`, `public/styles.css`)**
   - **Tab 1 (`Simple Tests`)**: "Book a Trip" intake extraction, minimal missing-leaf form generation, 0-invalidation paraphrase test, destination selective invalidation, and live conditional toggling.
   - **Tab 2 (`Complex App Stress Test`)**: Multi-pack switcher, interactive SVG dependency graph, progressive branch unlocking pane, `AbortController` stream cancellation, and Chrome Built-in AI (`"LanguageModel" in globalThis`) feature detection with Worker fallback.

## Local Development & Verification

```sh
npm install
npx wrangler types
npm run check
npm run dev
```

Deploy to Cloudflare Workers:

```sh
npm run deploy
```
