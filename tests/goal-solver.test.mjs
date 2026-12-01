import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GOAL_PACKS,
  canonicalFactDiff,
  commitFactsToCache,
  extractFactsFromText,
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
      assert.match(csp, /script-src 'self'/);
      assert.match(
        csp,
        /frame-ancestors 'self' https:\/\/aifoc\.us https:\/\/\*\.aifoc\.us http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*/,
      );
      assert.equal(res.headers.get('X-Frame-Options'), null);
      assert.equal(res.headers.get('Cache-Control'), 'no-cache');
    }

    for (const assetPath of [
      '/styles.css',
      '/app.js',
      '/lib/goal-solver.js',
      '/lib/syntax-highlight.js',
    ]) {
      const res = await worker.fetch(new Request(`https://example.workers.dev${assetPath}`), mockEnv);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Cache-Control'), 'no-cache');
      assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
    }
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

describe('7. Security & no-HTML-sink hygiene', () => {
  it('keeps all public assets free of unsafe HTML/script sinks and inline handlers', async () => {
    const publicFiles = [
      'public/index.html',
      'public/app.js',
      'public/lib/goal-solver.js',
      'public/lib/syntax-highlight.js',
    ];
    const sinkRe = /\b(innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|srcdoc|createContextualFragment|document\.write|eval)\b|\bnew\s+Function\b/;
    for (const rel of publicFiles) {
      const content = await fs.readFile(path.join(rootDir, rel), 'utf8');
      assert.equal(sinkRe.test(content), false, `${rel} must not contain unsafe HTML/script sinks`);
      if (rel.endsWith('.html')) {
        assert.equal(/\sstyle="/i.test(content), false, 'index.html must not contain inline style');
        assert.equal(/<style[\s>]/i.test(content), false, 'index.html must not contain <style>');
        assert.equal(/\son[a-z]+\s*=/i.test(content), false, 'index.html must not contain inline on* handlers');
        assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(content), false, 'index.html must not contain inline <script>');
      }
    }
  });
});
