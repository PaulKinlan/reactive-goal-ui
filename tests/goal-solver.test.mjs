import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GOAL_PACKS,
  GoalCycleError,
  buildParaphraseForCurrentFacts,
  canonicalFactDiff,
  commitFactsToCache,
  compileFrontierWebMcpSchema,
  computeNodeInputSignature,
  detectGoalCycles,
  extractFactsFromText,
  mergeExtractedFactsWithProvenance,
  solveGoalFrontier,
  synthesizeDerivedArtifact,
} from '../public/lib/goal-solver.js';
import worker from '../src/worker.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function buildFullCache(packId, facts, revision = 1) {
  let cache = commitFactsToCache(packId, facts, {}, revision);
  for (let wave = 0; wave < 5; wave += 1) {
    const solved = solveGoalFrontier(packId, facts, cache);
    if (solved.readyToPull.length === 0) break;
    for (const nodeId of solved.readyToPull) {
      const artifact = synthesizeDerivedArtifact(packId, nodeId, facts, cache);
      cache[nodeId] = {
        nodeId,
        value: artifact,
        inputSignature: solved.nodeStates[nodeId].inputSignature,
        revision,
      };
    }
  }
  return cache;
}

describe('GOAL_PACKS schema invariants', () => {
  it('defines expected constraint counts across all three packs', () => {
    assert.equal(GOAL_PACKS['book-trip'].nodes.length, 10);
    assert.equal(GOAL_PACKS['sev1-postmortem'].nodes.length, 14);
    assert.equal(GOAL_PACKS['feature-launch'].nodes.length, 13);
  });
});

describe('1. Minimal missing frontier', () => {
  it('never asks for already-satisfied facts extracted from intake text', () => {
    const extraction = extractFactsFromText(
      'book-trip',
      'Fly from London to Tokyo on Nov 12 for 5 days, budget £2500',
    );
    const frontier = solveGoalFrontier('book-trip', extraction.canonicalFacts, {});

    assert.deepEqual(frontier.satisfiedLeaves, ['origin', 'destination', 'dates', 'budget']);
    assert.deepEqual(frontier.missingLeaves, ['pace', 'international']);
    assert.ok(!frontier.missingLeaves.includes('origin'));
    assert.ok(!frontier.missingLeaves.includes('destination'));
    assert.ok(!frontier.missingLeaves.includes('dates'));
    assert.ok(!frontier.missingLeaves.includes('budget'));
    assert.deepEqual(frontier.inactiveConditional, ['passportExpiry', 'visaCheck']);
  });
});

describe('2. Selective transitive invalidation & sibling caching', () => {
  it('invalidates only transitive dependents of destination while keeping unaffected nodes cached', () => {
    const tokyoFacts = {
      origin: 'London',
      destination: 'Tokyo',
      dates: '2026-11-12 (5 nights)',
      budget: 'GBP 2500',
      pace: 'balanced',
      international: true,
      passportExpiry: '2029-08-01',
    };
    const cache = buildFullCache('book-trip', tokyoFacts, 1);

    const parisFacts = { ...tokyoFacts, destination: 'Paris' };
    const frontier = solveGoalFrontier('book-trip', parisFacts, cache, 'destination');

    assert.deepEqual(frontier.invalidated.sort(), ['flightEstimate', 'itinerary', 'visaCheck'].sort());
    assert.ok(frontier.reusedCached.includes('origin'));
    assert.ok(frontier.reusedCached.includes('dates'));
    assert.ok(frontier.reusedCached.includes('budget'));
    assert.ok(frontier.reusedCached.includes('pace'));
    assert.ok(frontier.reusedCached.includes('international'));
    assert.ok(frontier.reusedCached.includes('passportExpiry'));
  });

  it('keeps unaffected derived sibling branches cached in sev1-postmortem when detectionDelayMins changes', () => {
    const facts = {
      incidentId: 'INC-2026-0419',
      affectedService: 'edge-auth-router',
      impactSummary: '14% HTTP 502 rate in EU-West for 28m',
      detectionDelayMins: '4 mins',
      rootCauseCategory: 'bad-deploy',
      mitigationAction: 'Rolled back canary worker revision 482',
      customerDataExposed: true,
      dpaNotification: '72h-clock-started',
      securitySignoff: 'SecOps Lead C. Patel',
    };
    const cache = buildFullCache('sev1-postmortem', facts, 1);

    const updated = { ...facts, detectionDelayMins: '9 mins' };
    const frontier = solveGoalFrontier('sev1-postmortem', updated, cache, 'detectionDelayMins');

    assert.deepEqual(frontier.invalidated.sort(), ['executivePostmortem', 'timelineSummary'].sort());
    assert.ok(frontier.reusedCached.includes('rootCauseAnalysis'));
    assert.ok(frontier.reusedCached.includes('actionItems'));
    assert.ok(frontier.reusedCached.includes('complianceAddendum'));
  });
});

describe('3. Conditional predicates', () => {
  it('cleanly adds and removes conditional sub-goals across state transitions', () => {
    const baseFacts = {
      origin: 'London',
      destination: 'Tokyo',
      dates: '2026-11-12 (5 nights)',
      budget: 'GBP 2500',
      pace: 'balanced',
    };

    const unsetFrontier = solveGoalFrontier('book-trip', baseFacts, {});
    assert.deepEqual(unsetFrontier.inactiveConditional, ['passportExpiry', 'visaCheck']);
    assert.deepEqual(unsetFrontier.missingLeaves, ['international']);

    const intlTrueFrontier = solveGoalFrontier(
      'book-trip',
      { ...baseFacts, international: true },
      {},
      'international',
    );
    assert.deepEqual(intlTrueFrontier.inactiveConditional, []);
    assert.ok(intlTrueFrontier.activeNodes.includes('passportExpiry'));
    assert.ok(intlTrueFrontier.activeNodes.includes('visaCheck'));
    assert.deepEqual(intlTrueFrontier.missingLeaves, ['passportExpiry']);

    const fullIntlFacts = { ...baseFacts, international: true, passportExpiry: '2029-08-01' };
    const intlCache = buildFullCache('book-trip', fullIntlFacts, 1);
    const domesticFrontier = solveGoalFrontier(
      'book-trip',
      { ...fullIntlFacts, international: false },
      intlCache,
      'international',
    );
    assert.deepEqual(domesticFrontier.inactiveConditional, ['passportExpiry', 'visaCheck']);
    assert.deepEqual(domesticFrontier.deactivated.sort(), ['passportExpiry', 'visaCheck'].sort());
    assert.deepEqual(domesticFrontier.missingLeaves, []);
    assert.ok(domesticFrontier.invalidated.includes('itinerary'));
    assert.ok(domesticFrontier.reusedCached.includes('flightEstimate'));
  });
});

describe('4. Progressive unlocking', () => {
  it('marks independent ready sub-goals while incomplete sibling branches remain blocked', () => {
    const partialTrip = {
      origin: 'London',
      destination: 'Tokyo',
      dates: '2026-11-12 (5 nights)',
      budget: 'GBP 2500',
    };
    const tripFrontier = solveGoalFrontier('book-trip', partialTrip, {});
    assert.deepEqual(tripFrontier.readyToPull, ['flightEstimate']);
    assert.deepEqual(tripFrontier.blocked, ['itinerary']);
    assert.ok(tripFrontier.nodeStates.itinerary.blockedBy.includes('pace'));
    assert.ok(tripFrontier.nodeStates.itinerary.blockedBy.includes('international'));

    const partialSev1 = {
      incidentId: 'INC-2026-0419',
      affectedService: 'edge-auth-router',
      impactSummary: '14% HTTP 502 rate in EU-West for 28m',
      detectionDelayMins: '4 mins',
      mitigationAction: 'Rolled back canary worker revision 482',
      customerDataExposed: false,
    };
    const sev1Frontier = solveGoalFrontier('sev1-postmortem', partialSev1, {});
    assert.deepEqual(sev1Frontier.readyToPull, ['timelineSummary']);
    assert.ok(sev1Frontier.blocked.includes('rootCauseAnalysis'));
    assert.deepEqual(sev1Frontier.nodeStates.rootCauseAnalysis.blockedBy, ['rootCauseCategory']);
  });
});

describe('5. Canonical early cutoff on paraphrased prose', () => {
  it('triggers 0 invalidations when paraphrased prose normalizes to identical canonical facts', () => {
    const first = extractFactsFromText(
      'book-trip',
      'Fly from London to Tokyo on Nov 12 for 5 days, budget £2500',
    );
    const fullFacts = {
      ...first.canonicalFacts,
      pace: 'balanced',
      international: true,
      passportExpiry: '2029-08-01',
    };
    const cache = buildFullCache('book-trip', fullFacts, 1);

    const paraphrased = extractFactsFromText(
      'book-trip',
      'Departing LHR on 12 November for five nights, heading to NRT with a 2,500 GBP spend cap.',
      fullFacts,
    );

    assert.equal(paraphrased.diff.earlyCutoff, true);
    assert.deepEqual(paraphrased.diff.changedKeys, []);

    const diffCheck = canonicalFactDiff('book-trip', fullFacts, paraphrased.canonicalFacts);
    assert.equal(diffCheck.earlyCutoff, true);

    const frontier = solveGoalFrontier(
      'book-trip',
      paraphrased.canonicalFacts,
      cache,
      paraphrased.diff.changedKeys,
    );
    assert.deepEqual(frontier.invalidated, []);
    assert.equal(frontier.reusedCached.length, 10);
  });
});

describe('6. Worker HTTP endpoints & abort-aware NDJSON stream', () => {
  const mockEnv = {
    ASSETS: {
      async fetch() {
        return new Response('<!doctype html><html><body>ok</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
  };

  it('GET / and /index.html emit strict CSP with frame-ancestors, no X-Frame-Options, and no-cache headers', async () => {
    for (const docPath of ['/', '/index.html']) {
      const res = await worker.fetch(new Request(`https://example.workers.dev${docPath}`), mockEnv);
      assert.equal(res.status, 200);
      const csp = res.headers.get('Content-Security-Policy') ?? '';
      assert.match(csp, /script-src 'self' https:\/\/llmchannel\.dev/);
      assert.match(csp, /frame-src 'self' https:\/\/llmchannel\.dev/);
      assert.match(csp, /connect-src 'self' http:\/\/localhost:11434 http:\/\/127\.0\.0\.1:11434/);
      assert.equal(csp.includes("'unsafe-inline'"), false);
      assert.match(
        csp,
        /frame-ancestors 'self' https:\/\/aifoc\.us https:\/\/\*\.aifoc\.us http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*/,
      );
      assert.equal(res.headers.get('Permissions-Policy'), 'camera=(), geolocation=(), microphone=(self)');
      assert.equal(res.headers.get('X-Frame-Options'), null);
      assert.equal(res.headers.get('Cache-Control'), 'no-cache');
    }

    for (const assetPath of [
      '/styles.css',
      '/app.js',
      '/lib/goal-solver.js',
      '/lib/travel-engine.js',
      '/lib/travel-ui.js',
      '/lib/syntax-highlight.js',
    ]) {
      const res = await worker.fetch(new Request(`https://example.workers.dev${assetPath}`), mockEnv);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Cache-Control'), 'no-cache');
      assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.equal(res.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
      assert.equal(res.headers.get('Permissions-Policy'), 'camera=(), geolocation=(), microphone=(self)');
      assert.equal(res.headers.get('X-Frame-Options'), null);
    }
  });

  it('GET /api/health returns service status with Cache-Control: no-store and rejects POST', async () => {
    const res = await worker.fetch(new Request('https://example.workers.dev/api/health'), mockEnv);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.service, 'reactive-goal-ui');
    assert.deepEqual(json.packs, ['book-trip', 'sev1-postmortem', 'feature-launch']);
    assert.equal(typeof json.timestamp, 'string');

    const postRes = await worker.fetch(
      new Request('https://example.workers.dev/api/health', { method: 'POST' }),
      mockEnv,
    );
    assert.equal(postRes.status, 405);
  });

  it('POST /api/extract-facts returns canonical JSON and diff metadata', async () => {
    const req = new Request('https://example.workers.dev/api/extract-facts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packId: 'book-trip',
        text: 'Fly from London to Tokyo on Nov 12 for 5 days, budget £2500',
        prevFacts: {},
      }),
    });

    const res = await worker.fetch(req, mockEnv);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.packId, 'book-trip');
    assert.equal(json.canonicalFacts.origin, 'London');
    assert.equal(json.canonicalFacts.destination, 'Tokyo');
    assert.equal(json.canonicalFacts.dates, '2026-11-12 (5 nights)');
    assert.equal(json.canonicalFacts.budget, 'GBP 2500');
    assert.deepEqual(json.frontierSummary.missingLeaves, ['pace', 'international']);
  });

  it('POST /api/pull-goal-node streams valid NDJSON frames for ready node and rejects blocked node', async () => {
    const blockedReq = new Request('https://example.workers.dev/api/pull-goal-node', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packId: 'book-trip',
        nodeId: 'itinerary',
        facts: { origin: 'London', destination: 'Tokyo', dates: '2026-11-12 (5 nights)', budget: 'GBP 2500' },
        stepDelayMs: 0,
      }),
    });
    const blockedRes = await worker.fetch(blockedReq, mockEnv);
    assert.equal(blockedRes.status, 422);

    const readyReq = new Request('https://example.workers.dev/api/pull-goal-node', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packId: 'book-trip',
        nodeId: 'flightEstimate',
        facts: { origin: 'London', destination: 'Tokyo', dates: '2026-11-12 (5 nights)', budget: 'GBP 2500' },
        stepDelayMs: 0,
      }),
    });
    const readyRes = await worker.fetch(readyReq, mockEnv);
    assert.equal(readyRes.status, 200);
    assert.match(readyRes.headers.get('Content-Type') ?? '', /application\/x-ndjson/);

    const text = await readyRes.text();
    const frames = text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));

    assert.equal(frames.length, 4);
    assert.deepEqual(
      frames.map((f) => f.type),
      ['pull-start', 'pull-check', 'pull-synthesize', 'pull-complete'],
    );
    assert.equal(frames[3].cacheEntry.nodeId, 'flightEstimate');
  });

  it('POST /api/pull-goal-node halts NDJSON stream cleanly when request.signal aborts', async () => {
    const controller = new AbortController();
    const req = new Request('https://example.workers.dev/api/pull-goal-node', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        packId: 'book-trip',
        nodeId: 'flightEstimate',
        facts: { origin: 'London', destination: 'Tokyo', dates: '2026-11-12 (5 nights)', budget: 'GBP 2500' },
        stepDelayMs: 80,
      }),
    });

    const res = await worker.fetch(req, mockEnv);
    assert.equal(res.status, 200);
    const reader = res.body.getReader();
    const firstChunk = await reader.read();
    assert.equal(firstChunk.done, false);

    controller.abort();
    const remaining = [];
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      remaining.push(next.value);
    }
    assert.ok(remaining.length < 3);
  });
});

describe('7. Security, no-HTML-sink, responsive diagram & link hygiene', () => {
  it('keeps all public assets free of unsafe HTML/script sinks, inline handlers, SVG text nodes, and anthropomorphism', async () => {
    const publicFiles = [
      'public/index.html',
      'public/app.js',
      'public/lib/goal-solver.js',
      'public/lib/travel-engine.js',
      'public/lib/travel-ui.js',
      'public/lib/syntax-highlight.js',
      'src/worker.ts',
    ];
    const sinkRe = /\b(innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|srcdoc|createContextualFragment|document\.write|eval)\b|\bnew\s+Function\b/;
    const bannedTermsRe = /\b(thinks|believes|knows|understands|wants|learns|remembers)\b/i;

    for (const rel of publicFiles) {
      const content = await fs.readFile(path.join(rootDir, rel), 'utf8');
      assert.equal(sinkRe.test(content), false, `${rel} must not contain unsafe HTML/script sinks`);
      assert.equal(bannedTermsRe.test(content), false, `${rel} must not contain anthropomorphizing terms`);
      if (rel.endsWith('.html')) {
        assert.equal(/\sstyle="/i.test(content), false, 'index.html must not contain inline style');
        assert.equal(/<style[\s>]/i.test(content), false, 'index.html must not contain <style>');
        assert.equal(/\son[a-z]+\s*=/i.test(content), false, 'index.html must not contain inline on* handlers');
        assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(content), false, 'index.html must not contain inline <script>');
        assert.equal(/<svg[\s\S]*?<text[\s>]/i.test(content), false, 'index.html must not render <text> inside <svg>');
        assert.match(content, /<section[^>]*id="live-demo"[\s\S]*?<details class="glossary-panel">/);
        const blankLinks = content.match(/<a\b[^>]*target="_blank"[^>]*>/gi) ?? [];
        assert.ok(blankLinks.length > 0);
        for (const tag of blankLinks) {
          assert.match(tag, /\brel="noopener noreferrer"/i, `External link must include rel="noopener noreferrer": ${tag}`);
        }
      }
      if (rel === 'public/app.js' || rel === 'public/lib/travel-ui.js') {
        assert.equal(/createElementNS\([^)]*['"]text['"]/i.test(content), false, `${rel} must not create SVG <text> nodes`);
      }
    }

    const css = await fs.readFile(path.join(rootDir, 'public/styles.css'), 'utf8');
    assert.equal(/overflow-wrap:\s*anywhere/i.test(css), false, 'styles.css must not use overflow-wrap: anywhere');
    assert.equal(/word-break:\s*break-all/i.test(css), false, 'styles.css must not use word-break: break-all');
    assert.match(css, /th\s*\{\s*white-space:\s*nowrap;\s*\}/);
    assert.match(css, /\.table-wrap\s*\{/);
    assert.match(css, /@container arch-diagram \(min-width: 960px\)/);
    assert.match(css, /#1c1a17/i);
  });
});

describe('8. Provenance tracking, deleted-fact clearing & noisy-extraction conflict guard', () => {
  it('clears previously extracted facts when deleted from intake prose and restores them to missingLeaves', () => {
    const first = extractFactsFromText(
      'book-trip',
      'Fly from London to Tokyo on Nov 12 for 5 days, budget £2500',
      {},
      {},
    );
    assert.equal(first.canonicalFacts.budget, 'GBP 2500');
    assert.equal(first.factSources.budget, 'extracted');

    const second = extractFactsFromText(
      'book-trip',
      'Fly from London to Tokyo on Nov 12 for 5 days',
      first.canonicalFacts,
      first.factSources,
    );
    assert.equal(Object.hasOwn(second.canonicalFacts, 'budget'), false);
    assert.deepEqual(second.clearedKeys, ['budget']);
    assert.deepEqual(second.diff.removedKeys, ['budget']);
    assert.ok(second.diff.changedKeys.includes('budget'));

    const frontier = solveGoalFrontier('book-trip', second.canonicalFacts, {}, second.diff.changedKeys);
    assert.ok(frontier.missingLeaves.includes('budget'));
  });

  it('preserves human-entered facts and flags provenance conflicts without overwriting on noisy extraction', () => {
    const prevFacts = {
      origin: 'London',
      destination: 'Tokyo',
      dates: '2026-11-12 (5 nights)',
      budget: 'GBP 2500',
      pace: 'balanced',
    };
    const prevSources = {
      origin: 'extracted',
      destination: 'human',
      dates: 'extracted',
      budget: 'extracted',
      pace: 'human',
    };

    const noisy = mergeExtractedFactsWithProvenance(
      'book-trip',
      prevFacts,
      { origin: 'London', destination: 'Kyoto', dates: '2026-11-12 (5 nights)', budget: 'GBP 2500' },
      prevSources,
    );

    assert.equal(noisy.canonicalFacts.destination, 'Tokyo');
    assert.equal(noisy.canonicalFacts.pace, 'balanced');
    assert.equal(noisy.factSources.destination, 'human');
    assert.equal(noisy.factSources.pace, 'human');
    assert.equal(noisy.conflicts.length, 1);
    assert.deepEqual(noisy.conflicts[0], {
      key: 'destination',
      humanValue: 'Tokyo',
      extractedValue: 'Kyoto',
      resolution: 'preserved-human',
    });
    assert.equal(noisy.diff.earlyCutoff, true);
    assert.deepEqual(noisy.diff.changedKeys, []);
  });

  it('handles expanded natural phrasings and city aliases cleanly', () => {
    const flying = extractFactsFromText(
      'book-trip',
      "I'm flying London to Osaka on Dec 3 for 3 days, budget $3200",
      {},
      {},
    );
    assert.equal(flying.canonicalFacts.origin, 'London');
    assert.equal(flying.canonicalFacts.destination, 'Osaka');
    assert.equal(flying.canonicalFacts.dates, '2026-12-03 (3 nights)');
    assert.equal(flying.canonicalFacts.budget, 'USD 3200');

    const stay = extractFactsFromText('book-trip', '3 nights in Osaka with 1200 EUR', {}, {});
    assert.equal(stay.canonicalFacts.destination, 'Osaka');
    assert.equal(stay.canonicalFacts.dates, '3 nights');
    assert.equal(stay.canonicalFacts.budget, 'EUR 1200');
  });
});

describe('9. Dynamic paraphrase early cutoff across all 3 goal packs after edits', () => {
  it('yields 0 invalidations after editing dates, destination, and budget in book-trip', () => {
    const editedFacts = {
      origin: 'Edinburgh',
      destination: 'Osaka',
      dates: '2026-12-03 (7 nights)',
      budget: 'USD 3200',
      pace: 'relaxed',
      international: true,
      passportExpiry: '2030-05-01',
    };
    const sources = Object.fromEntries(Object.keys(editedFacts).map((k) => [k, 'extracted']));
    const cache = buildFullCache('book-trip', editedFacts, 2);

    const paraphrase = buildParaphraseForCurrentFacts('book-trip', editedFacts);
    const reextracted = extractFactsFromText('book-trip', paraphrase, editedFacts, sources);

    assert.equal(reextracted.diff.earlyCutoff, true);
    assert.deepEqual(reextracted.diff.changedKeys, []);
    const frontier = solveGoalFrontier('book-trip', reextracted.canonicalFacts, cache, reextracted.diff.changedKeys);
    assert.deepEqual(frontier.invalidated, []);
    assert.equal(frontier.reusedCached.length, 10);
  });

  it('yields 0 invalidations after editing facts in sev1-postmortem and feature-launch', () => {
    const editedSev1 = {
      incidentId: 'INC-2026-0991',
      affectedService: 'billing-edge-proxy',
      impactSummary: '0.8% HTTP 503 rate in US-East for 12m',
      detectionDelayMins: '9 mins',
      rootCauseCategory: 'config-drift',
      mitigationAction: 'Drained US-East canary pool',
      customerDataExposed: true,
      dpaNotification: '72h-clock-started',
      securitySignoff: 'SecOps Lead C. Patel',
    };
    const sev1Sources = Object.fromEntries(Object.keys(editedSev1).map((k) => [k, 'extracted']));
    const sev1Cache = buildFullCache('sev1-postmortem', editedSev1, 2);
    const sev1Para = buildParaphraseForCurrentFacts('sev1-postmortem', editedSev1);
    const sev1Res = extractFactsFromText('sev1-postmortem', sev1Para, editedSev1, sev1Sources);
    assert.equal(sev1Res.diff.earlyCutoff, true);
    assert.deepEqual(sev1Res.diff.changedKeys, []);
    const sev1Frontier = solveGoalFrontier('sev1-postmortem', sev1Res.canonicalFacts, sev1Cache, sev1Res.diff.changedKeys);
    assert.deepEqual(sev1Frontier.invalidated, []);

    const editedLaunch = {
      featureName: 'Tiered Edge KV Prefetch',
      owningTeam: 'Cache Platform',
      targetRolloutPct: '5%',
      telemetryMetric: 'p99 latency <= 45ms',
      rollbackTrigger: 'error rate > 0.25% for 2 mins',
      collectsPii: true,
      privacyReviewId: 'PRIV-2026-404',
      retentionPolicyDays: '30',
    };
    const launchSources = Object.fromEntries(Object.keys(editedLaunch).map((k) => [k, 'extracted']));
    const launchCache = buildFullCache('feature-launch', editedLaunch, 2);
    const launchPara = buildParaphraseForCurrentFacts('feature-launch', editedLaunch);
    const launchRes = extractFactsFromText('feature-launch', launchPara, editedLaunch, launchSources);
    assert.equal(launchRes.diff.earlyCutoff, true);
    assert.deepEqual(launchRes.diff.changedKeys, []);
    const launchFrontier = solveGoalFrontier(
      'feature-launch',
      launchRes.canonicalFacts,
      launchCache,
      launchRes.diff.changedKeys,
    );
    assert.deepEqual(launchFrontier.invalidated, []);
  });
});

describe('10. Cycle guard rejection & live WebMCP JSON Schema compilation', () => {
  it('rejects cyclic goal schemas cleanly with GoalCycleError instead of RangeError', () => {
    const cyclicPack = {
      id: 'cyclic-test',
      title: 'Cyclic Test Pack',
      shortLabel: 'Cyclic Test',
      description: 'Test schema with A <-> B cycle.',
      defaultIntake: '',
      paraphrasedIntake: '',
      nodes: [
        { id: 'seed', label: 'Seed', kind: 'leaf', column: 0, inputType: 'text', normalizer: 'text', helpText: 'seed' },
        { id: 'nodeA', label: 'Node A', kind: 'derived', column: 1, deps: ['seed', 'nodeB'], helpText: 'A' },
        { id: 'nodeB', label: 'Node B', kind: 'derived', column: 2, deps: ['nodeA'], helpText: 'B' },
      ],
    };

    const cycles = detectGoalCycles(cyclicPack);
    assert.ok(cycles.length > 0);
    assert.ok(cycles[0].includes('nodeA') && cycles[0].includes('nodeB'));

    assert.throws(
      () => computeNodeInputSignature(cyclicPack, 'nodeA', { seed: 'ok' }, new Set(['seed', 'nodeA', 'nodeB'])),
      (err) => {
        assert.ok(err instanceof GoalCycleError);
        assert.equal(err instanceof RangeError, false);
        assert.equal(err.code, 'GOAL_CYCLE_DETECTED');
        assert.ok(err.cycles.length > 0);
        return true;
      },
    );

    assert.throws(
      () => solveGoalFrontier(cyclicPack, { seed: 'ok' }, {}),
      (err) => {
        assert.ok(err instanceof GoalCycleError);
        assert.equal(err instanceof RangeError, false);
        assert.equal(err.code, 'GOAL_CYCLE_DETECTED');
        assert.ok(err.cycles.length > 0);
        return true;
      },
    );
  });

  it('derives a live WebMCP JSON Schema containing strictly missingLeaves', () => {
    const extraction = extractFactsFromText(
      'book-trip',
      'Fly from London to Tokyo on Nov 12 for 5 days, budget £2500',
      {},
      {},
    );
    const frontier = solveGoalFrontier('book-trip', extraction.canonicalFacts, {});
    const schema = compileFrontierWebMcpSchema('book-trip', frontier);

    assert.equal(schema.name, 'supply_missing_book_trip_facts');
    assert.deepEqual(schema.inputSchema.required, ['pace', 'international']);
    assert.deepEqual(Object.keys(schema.inputSchema.properties), ['pace', 'international']);
    assert.deepEqual(schema.inputSchema.properties.pace.enum, ['relaxed', 'balanced', 'packed']);
    assert.equal(schema.inputSchema.properties.international.type, 'boolean');
    assert.equal(schema.frontierMeta.omittedFieldCount, 5);

    const intlFrontier = solveGoalFrontier(
      'book-trip',
      { ...extraction.canonicalFacts, pace: 'balanced', international: true },
      {},
    );
    const intlSchema = compileFrontierWebMcpSchema('book-trip', intlFrontier);
    assert.deepEqual(intlSchema.inputSchema.required, ['passportExpiry']);
    assert.deepEqual(Object.keys(intlSchema.inputSchema.properties), ['passportExpiry']);
  });
});
