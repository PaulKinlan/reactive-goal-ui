import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectLanguage,
  tokenizeCode,
} from '../public/lib/syntax-highlight.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

describe('CSP-safe syntax highlighter', () => {
  it('tokenizes JS + HTML setup snippets losslessly without breaking comparisons', () => {
    const sample = [
      '<!-- 1. Page HTML Setup (public/index.html) -->',
      '<form class="frontier-form" id="complex-frontier-form"></form>',
      '// Comparison must not misparse as an HTML tag',
      'const blocked = nodeState.blockedBy.length > 0 && count < 5;',
      'const frontier = solveGoalFrontier("book-trip", facts, cache, changedKeys);',
    ].join('\n');

    assert.equal(detectLanguage(sample), 'js');
    const tokens = tokenizeCode(sample, 'js');
    assert.equal(tokens.map((t) => t.value).join(''), sample);

    const types = new Set(tokens.map((t) => t.type));
    assert.ok(types.has('cm'));
    assert.ok(types.has('tag'));
    assert.ok(types.has('attr'));
    assert.ok(types.has('str'));
    assert.ok(types.has('kw'));
    assert.ok(types.has('num'));
    assert.ok(types.has('fn'));
  });

  it('tokenizes JSON memo snapshots and NDJSON pull frames losslessly', () => {
    const memo = JSON.stringify(
      {
        packId: 'book-trip',
        revision: 2,
        earlyCutoff: true,
        status: 'cached',
        blockedNode: 'invalidated',
      },
      null,
      2,
    );

    assert.equal(detectLanguage(memo), 'json');
    const tokens = tokenizeCode(memo, 'json');
    assert.equal(tokens.map((t) => t.value).join(''), memo);
    assert.ok(tokens.some((t) => t.type === 'key' && t.value === '"packId"'));
    assert.ok(tokens.some((t) => t.type === 'ok' && t.value === '"cached"'));
    assert.ok(tokens.some((t) => t.type === 'deny' && t.value === '"invalidated"'));
    assert.ok(tokens.some((t) => t.type === 'num' && t.value === '2'));
    assert.ok(tokens.some((t) => t.type === 'kw' && t.value === 'true'));
  });

  it('tokenizes constraint diff wire logs losslessly', () => {
    const wire = [
      '[23:10:00.120] EARLY_CUTOFF POST /api/extract-facts -> 200',
      '[23:10:02.015] PULL_BLOCKED POST /api/pull-goal-node -> 422',
    ].join('\n');

    assert.equal(detectLanguage(wire), 'wire');
    const tokens = tokenizeCode(wire, 'wire');
    assert.equal(tokens.map((t) => t.value).join(''), wire);
    assert.ok(tokens.some((t) => t.type === 'ok' && t.value === 'EARLY_CUTOFF'));
    assert.ok(tokens.some((t) => t.type === 'deny' && t.value === 'PULL_BLOCKED'));
    assert.ok(tokens.some((t) => t.type === 'str' && t.value === '/api/extract-facts'));
  });

  it('keeps syntax highlighter and app client free of unsafe HTML injection sinks', () => {
    const hlSrc = fs.readFileSync(path.join(root, 'public/lib/syntax-highlight.js'), 'utf8');
    const appSrc = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
    const sinkRe = /\b(innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|document\.write)\b/;
    assert.equal(sinkRe.test(hlSrc), false);
    assert.equal(sinkRe.test(appSrc), false);
  });
});
