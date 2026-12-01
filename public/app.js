import {
  GOAL_PACKS,
  GOAL_PACK_ORDER,
  canonicalFactDiff,
  commitFactsToCache,
  extractFactsFromText,
  getGoalPack,
  isFactPresent,
  solveGoalFrontier,
  synthesizeDerivedArtifact,
} from '/lib/goal-solver.js';
import { highlightElement, tokenizeCode } from '/lib/syntax-highlight.js';

/**
 * Helper to create an HTML element with optional className and textContent.
 * Pure DOM node construction only — zero unsafe HTML string sinks.
 */
function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

/**
 * Helper to create an SVG element in the SVG namespace.
 */
function svgEl(tag, attrs = {}, text = '') {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, val] of Object.entries(attrs)) {
    node.setAttribute(key, String(val));
  }
  if (text !== '') node.textContent = text;
  return node;
}

function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/**
 * Builds initial state container for one goal pack.
 */
function createPackState(packId) {
  const pack = getGoalPack(packId);
  const initialExtraction = extractFactsFromText(packId, pack.defaultIntake, {});
  const initialCache = commitFactsToCache(packId, initialExtraction.canonicalFacts, {}, 1);
  return {
    packId,
    intakeText: pack.defaultIntake,
    facts: { ...initialExtraction.canonicalFacts },
    cache: initialCache,
    revision: 1,
    lastInvalidated: [],
    lastReusedCached: [],
    lastChangedKeys: Object.keys(initialExtraction.canonicalFacts),
    selectedNodeId: null,
  };
}

const appState = {
  activeTab: 'simple',
  activeComplexPackId: 'book-trip',
  engineMode: 'worker',
  builtInAiCapability: 'checking',
  activePullController: null,
  traceEntries: [],
  packs: {
    'book-trip': createPackState('book-trip'),
    'sev1-postmortem': createPackState('sev1-postmortem'),
    'feature-launch': createPackState('feature-launch'),
  },
};

const dom = {
  engineWorkerBtn: document.getElementById('engine-worker-btn'),
  engineBuiltinBtn: document.getElementById('engine-builtin-btn'),
  builtinAiStatus: document.getElementById('builtin-ai-status'),
  tabBtnSimple: document.getElementById('tab-btn-simple'),
  tabBtnComplex: document.getElementById('tab-btn-complex'),
  tabPanelSimple: document.getElementById('tab-panel-simple'),
  tabPanelComplex: document.getElementById('tab-panel-complex'),
  quickTry1: document.getElementById('quick-try-1'),
  quickTry2: document.getElementById('quick-try-2'),
  quickTry3: document.getElementById('quick-try-3'),

  simpleMetrics: document.getElementById('simple-metrics'),
  simpleIntake: document.getElementById('simple-intake'),
  simpleExtractBtn: document.getElementById('simple-extract-btn'),
  simpleParaphraseBtn: document.getElementById('simple-paraphrase-btn'),
  simpleDestBtn: document.getElementById('simple-dest-btn'),
  simpleIntlBtn: document.getElementById('simple-intl-btn'),
  simplePullBtn: document.getElementById('simple-pull-btn'),
  simpleResetBtn: document.getElementById('simple-reset-btn'),
  simpleFrontierCount: document.getElementById('simple-frontier-count'),
  simpleFrontierForm: document.getElementById('simple-frontier-form'),
  simpleFactsGrid: document.getElementById('simple-facts-grid'),
  simpleInvalidationSummary: document.getElementById('simple-invalidation-summary'),
  simpleArtifactsGrid: document.getElementById('simple-artifacts-grid'),

  complexPackSwitcher: document.getElementById('complex-pack-switcher'),
  complexMetrics: document.getElementById('complex-metrics'),
  complexIntake: document.getElementById('complex-intake'),
  complexExtractBtn: document.getElementById('complex-extract-btn'),
  complexParaphraseBtn: document.getElementById('complex-paraphrase-btn'),
  complexMutationButtons: document.getElementById('complex-mutation-buttons'),
  complexFrontierCount: document.getElementById('complex-frontier-count'),
  complexFrontierForm: document.getElementById('complex-frontier-form'),
  complexFactsGrid: document.getElementById('complex-facts-grid'),
  complexPackDesc: document.getElementById('complex-pack-desc'),
  complexDagContainer: document.getElementById('complex-dag-container'),
  complexNodeInspector: document.getElementById('complex-node-inspector'),
  complexArtifactsGrid: document.getElementById('complex-artifacts-grid'),
  complexPullReadyBtn: document.getElementById('complex-pull-ready-btn'),
  complexAbortBtn: document.getElementById('complex-abort-btn'),
  complexResetBtn: document.getElementById('complex-reset-btn'),

  wireTraceLog: document.getElementById('wire-trace-log'),
  clearTraceBtn: document.getElementById('clear-trace-btn'),
  schemaMemoView: document.getElementById('schema-memo-view'),
};

/**
 * Appends a structured trace line into the dark wire inspector with syntax token spans.
 */
function appendTrace(eventType, summary, payload = null, level = 'ok') {
  const now = new Date();
  const ts = now.toISOString().slice(11, 23);
  appState.traceEntries.unshift({ ts, eventType, summary, payload, level });
  if (appState.traceEntries.length > 45) {
    appState.traceEntries.length = 45;
  }
  renderWireTrace();
}

function renderWireTrace() {
  clearNode(dom.wireTraceLog);
  if (appState.traceEntries.length === 0) {
    dom.wireTraceLog.appendChild(el('span', 'hl-cm', '// Trace log empty. Run an extraction, leaf mutation, or node pull.'));
    return;
  }

  for (const entry of appState.traceEntries) {
    const line = el('span');
    line.appendChild(el('span', 'tok-ts', `[${entry.ts}] `));
    line.appendChild(el('span', 'tok-event', `${entry.eventType} `));
    const levelClass = entry.level === 'err' ? 'tok-err' : entry.level === 'warn' ? 'tok-warn' : 'tok-ok';
    line.appendChild(el('span', levelClass, entry.summary));
    if (entry.payload !== null && entry.payload !== undefined) {
      line.appendChild(document.createTextNode('\n  '));
      const jsonTokens = tokenizeCode(JSON.stringify(entry.payload), 'json');
      for (const token of jsonTokens) {
        if (token.type === 'plain') {
          line.appendChild(document.createTextNode(token.value));
        } else {
          line.appendChild(el('span', `hl-${token.type}`, token.value));
        }
      }
    }
    line.appendChild(document.createTextNode('\n'));
    dom.wireTraceLog.appendChild(line);
  }
}

/**
 * Detects Chrome Built-in AI (`"LanguageModel" in globalThis`) without making assumptions.
 */
async function detectBuiltInAi() {
  const hasGlobal = 'LanguageModel' in globalThis;
  if (!hasGlobal) {
    appState.builtInAiCapability = 'unavailable';
    dom.builtinAiStatus.textContent = '"LanguageModel" in globalThis: false (fallback to Worker /api/*)';
    return;
  }

  try {
    const lm = globalThis.LanguageModel;
    if (typeof lm?.availability === 'function') {
      const avail = await lm.availability();
      appState.builtInAiCapability = String(avail);
      dom.builtinAiStatus.textContent = `"LanguageModel" in globalThis: true · availability(): ${avail}`;
      return;
    }
    appState.builtInAiCapability = 'available';
    dom.builtinAiStatus.textContent = '"LanguageModel" in globalThis: true';
  } catch (err) {
    appState.builtInAiCapability = 'unavailable';
    dom.builtinAiStatus.textContent = `"LanguageModel" check failed (${err instanceof Error ? err.message : String(err)}) · using Worker fallback`;
  }
}

function setEngineMode(mode) {
  appState.engineMode = mode;
  const workerSelected = mode === 'worker';
  dom.engineWorkerBtn.classList.toggle('btn-active', workerSelected);
  dom.engineWorkerBtn.setAttribute('aria-pressed', String(workerSelected));
  dom.engineBuiltinBtn.classList.toggle('btn-active', !workerSelected);
  dom.engineBuiltinBtn.setAttribute('aria-pressed', String(!workerSelected));

  if (!workerSelected && appState.builtInAiCapability !== 'available' && appState.builtInAiCapability !== 'readily') {
    appendTrace(
      'ENGINE',
      `LanguageModel capability is "${appState.builtInAiCapability}"; requests fall back to Worker /api/extract-facts and /api/pull-goal-node.`,
      { builtInAiAvailable: false, fallbackTarget: 'worker' },
      'warn',
    );
  } else {
    appendTrace('ENGINE', `Active extraction/pull mode set to ${mode}.`);
  }
}

function setActiveTab(tab) {
  appState.activeTab = tab;
  const isSimple = tab === 'simple';
  dom.tabBtnSimple.setAttribute('aria-selected', String(isSimple));
  dom.tabBtnSimple.tabIndex = isSimple ? 0 : -1;
  dom.tabBtnComplex.setAttribute('aria-selected', String(!isSimple));
  dom.tabBtnComplex.tabIndex = isSimple ? -1 : 0;
  dom.tabPanelSimple.hidden = !isSimple;
  dom.tabPanelComplex.hidden = isSimple;
  renderAll();
}

/**
 * Generates paraphrased prose matching the current canonical facts for the active pack
 * so users can always demonstrate zero-invalidation Salsa early cutoff.
 */
function buildParaphraseForCurrentFacts(packId, facts) {
  const pack = getGoalPack(packId);
  if (packId === 'book-trip') {
    const origin = facts.origin === 'London' ? 'LHR' : (facts.origin || 'LHR');
    const dest = facts.destination === 'Tokyo' ? 'NRT' : facts.destination === 'Paris' ? 'CDG' : (facts.destination || 'NRT');
    const budgetText = typeof facts.budget === 'string' && facts.budget.startsWith('GBP ')
      ? `${Number(facts.budget.slice(4)).toLocaleString('en-US')} GBP spend cap`
      : `${facts.budget || '2,500 GBP'} spend cap`;
    return `Departing ${origin} on 12 November for five nights, heading to ${dest} with a ${budgetText}.`;
  }
  return pack.paraphrasedIntake;
}

/**
 * Executes fact extraction using Chrome Built-in AI (if enabled + available) or Worker POST /api/extract-facts.
 */
async function runExtractFacts(packId, text, isParaphraseTest = false) {
  const state = appState.packs[packId];
  state.intakeText = text;
  const prevFacts = { ...state.facts };

  if (appState.engineMode === 'builtin' && 'LanguageModel' in globalThis && (appState.builtInAiCapability === 'available' || appState.builtInAiCapability === 'readily')) {
    try {
      const pack = getGoalPack(packId);
      const leafIds = pack.nodes.filter((n) => n.kind === 'leaf').map((n) => n.id);
      const session = await globalThis.LanguageModel.create({
        systemPrompt: `Extract only explicitly stated facts as flat JSON keys from: ${leafIds.join(', ')}. Omit missing keys.`,
      });
      const rawReply = await session.prompt(text);
      if (typeof session.destroy === 'function') session.destroy();
      const jsonMatch = String(rawReply).match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const merged = { ...prevFacts, ...parsed };
        const diff = canonicalFactDiff(packId, prevFacts, merged);
        applyFactTransition(packId, diff.canonicalNext, diff.changedKeys, 'builtin-ai-languagemodel', {
          isParaphraseTest,
          diff,
        });
        return;
      }
    } catch (err) {
      appendTrace(
        'BUILTIN_AI_FALLBACK',
        `LanguageModel extraction failed (${err instanceof Error ? err.message : String(err)}); falling back to Worker /api/extract-facts.`,
        null,
        'warn',
      );
    }
  }

  const res = await fetch('/api/extract-facts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      packId,
      text,
      prevFacts,
      cache: state.cache,
    }),
  });

  const payload = await res.json();
  if (!res.ok) {
    appendTrace('HTTP_ERROR', `POST /api/extract-facts -> ${res.status}`, payload, 'err');
    return;
  }

  applyFactTransition(packId, payload.canonicalFacts, payload.diff.changedKeys, 'POST /api/extract-facts', {
    status: res.status,
    durationMs: payload.durationMs,
    isParaphraseTest,
    diff: payload.diff,
  });
}

/**
 * Applies a fact update cleanly, evaluates selective transitive invalidations,
 * updates revision/cache signatures, and logs exact early-cutoff telemetry.
 */
function applyFactTransition(packId, nextFacts, explicitChangedKeys, sourceLabel, meta = {}) {
  const state = appState.packs[packId];
  const diff = canonicalFactDiff(packId, state.facts, nextFacts);
  const changedKeys = explicitChangedKeys ?? diff.changedKeys;

  if (diff.earlyCutoff) {
    const solved = solveGoalFrontier(packId, state.facts, state.cache);
    state.lastInvalidated = [];
    state.lastReusedCached = solved.reusedCached;
    state.lastChangedKeys = [];
    appendTrace(
      'EARLY_CUTOFF',
      `${sourceLabel}: 0 canonical changes -> 0 invalidations (${solved.reusedCached.length} memos reused).`,
      {
        packId,
        earlyCutoff: true,
        changedKeys: [],
        unchangedKeys: diff.unchangedKeys,
        invalidated: [],
        reusedCached: solved.reusedCached,
        ...meta,
      },
      'ok',
    );
    renderAll();
    return;
  }

  state.revision += 1;
  const solvedAfterChange = solveGoalFrontier(packId, diff.canonicalNext, state.cache, changedKeys);

  // Prune invalidated and deactivated derived entries from live cache while keeping unaffected cached entries.
  const nextCache = {};
  for (const [id, entry] of Object.entries(state.cache)) {
    if (solvedAfterChange.invalidated.includes(id)) continue;
    if (solvedAfterChange.deactivated.includes(id)) continue;
    if (changedKeys.includes(id)) continue;
    nextCache[id] = { ...entry };
  }

  state.facts = { ...solvedAfterChange.canonicalFacts };
  state.cache = commitFactsToCache(packId, state.facts, nextCache, state.revision);
  state.lastInvalidated = [...solvedAfterChange.invalidated];
  state.lastReusedCached = [...solvedAfterChange.reusedCached];
  state.lastChangedKeys = [...changedKeys];

  appendTrace(
    'SOLVE_DIFF',
    `${sourceLabel}: changed=[${changedKeys.join(', ')}] -> invalidated=[${solvedAfterChange.invalidated.join(', ') || 'none'}], reused=[${solvedAfterChange.reusedCached.length}]`,
    {
      packId,
      revision: state.revision,
      changedKeys,
      invalidated: solvedAfterChange.invalidated,
      deactivated: solvedAfterChange.deactivated,
      reusedCached: solvedAfterChange.reusedCached,
      missingLeaves: solvedAfterChange.missingLeaves,
      readyToPull: solvedAfterChange.readyToPull,
    },
    solvedAfterChange.invalidated.length > 0 ? 'warn' : 'ok',
  );

  renderAll();
}

/**
 * Mutates a single leaf key in a pack and runs selective invalidation.
 */
function mutateSingleLeaf(packId, key, value, sourceLabel) {
  const state = appState.packs[packId];
  const nextFacts = { ...state.facts };
  if (isFactPresent(value)) {
    nextFacts[key] = value;
  } else {
    delete nextFacts[key];
  }
  applyFactTransition(packId, nextFacts, [key], sourceLabel);
}

/**
 * Streams a single derived node via POST /api/pull-goal-node (NDJSON ReadableStream)
 * honoring AbortSignal.
 */
async function pullSingleDerivedNode(packId, nodeId, signal) {
  const state = appState.packs[packId];

  if (appState.engineMode === 'builtin' && 'LanguageModel' in globalThis && (appState.builtInAiCapability === 'available' || appState.builtInAiCapability === 'readily')) {
    try {
      const pack = getGoalPack(packId);
      const node = pack.nodes.find((n) => n.id === nodeId);
      const solved = solveGoalFrontier(packId, state.facts, state.cache);
      const nodeState = solved.nodeStates[nodeId];
      if (node && nodeState && nodeState.blockedBy.length === 0) {
        const session = await globalThis.LanguageModel.create({
          systemPrompt: 'Produce a concise 1-sentence technical summary based strictly on the provided canonical JSON facts.',
          signal,
        });
        const summary = await session.prompt(
          `Goal node: ${node.label}. Canonical facts: ${JSON.stringify(solved.canonicalFacts)}`,
          { signal },
        );
        if (typeof session.destroy === 'function') session.destroy();
        const baseArtifact = synthesizeDerivedArtifact(packId, nodeId, solved.canonicalFacts, state.cache);
        const artifact = { ...baseArtifact, summary: String(summary).trim() || baseArtifact.summary };
        state.cache[nodeId] = {
          nodeId,
          value: artifact,
          inputSignature: nodeState.inputSignature,
          revision: state.revision,
        };
        state.lastInvalidated = state.lastInvalidated.filter((id) => id !== nodeId);
        appendTrace('BUILTIN_AI_PULL', `Pulled ${nodeId} via LanguageModel`, { packId, nodeId, artifact }, 'ok');
        renderAll();
        return true;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      appendTrace(
        'BUILTIN_AI_FALLBACK',
        `LanguageModel pull failed (${err instanceof Error ? err.message : String(err)}); falling back to Worker /api/pull-goal-node.`,
        null,
        'warn',
      );
    }
  }

  const response = await fetch('/api/pull-goal-node', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      packId,
      nodeId,
      facts: state.facts,
      cache: state.cache,
      revision: state.revision,
      stepDelayMs: 55,
    }),
  });

  if (!response.ok || !response.body) {
    const errPayload = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
    appendTrace('PULL_BLOCKED', `POST /api/pull-goal-node (${nodeId}) -> ${response.status}`, errPayload, 'err');
    return false;
  }

  const applyNdjsonLine = (line) => {
    if (!line) return;
    const frame = JSON.parse(line);
    appendTrace('NDJSON_FRAME', `${frame.type} (${nodeId})`, frame, frame.type === 'pull-complete' ? 'ok' : 'warn');
    if (frame.type === 'pull-complete' && frame.cacheEntry) {
      state.cache[nodeId] = frame.cacheEntry;
      state.lastInvalidated = state.lastInvalidated.filter((id) => id !== nodeId);
      renderAll();
    }
  };

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      applyNdjsonLine(buffer.trim());
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      applyNdjsonLine(line);
      newlineIndex = buffer.indexOf('\n');
    }
  }

  return true;
}

/**
 * Pulls all currently ready derived nodes wave-by-wave (respecting topological prerequisites)
 * with AbortController cancellation support.
 */
async function pullAllReadyNodes(packId) {
  if (appState.activePullController) {
    appState.activePullController.abort();
  }
  const controller = new AbortController();
  appState.activePullController = controller;
  dom.complexAbortBtn.disabled = false;

  try {
    for (let wave = 0; wave < 6; wave += 1) {
      const state = appState.packs[packId];
      const solved = solveGoalFrontier(packId, state.facts, state.cache);
      if (solved.readyToPull.length === 0) break;

      for (const nodeId of solved.readyToPull) {
        if (controller.signal.aborted) break;
        await pullSingleDerivedNode(packId, nodeId, controller.signal);
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      appendTrace('PULL_ABORTED', `AbortController aborted active NDJSON stream for ${packId}.`, { packId }, 'err');
    } else {
      appendTrace('PULL_ERROR', err instanceof Error ? err.message : String(err), null, 'err');
    }
  } finally {
    if (appState.activePullController === controller) {
      appState.activePullController = null;
      dom.complexAbortBtn.disabled = true;
    }
    renderAll();
  }
}

/**
 * Renders the 6-cell summary metric strip for a pack.
 */
function renderMetricsStrip(container, packId, solved, state) {
  clearNode(container);
  const items = [
    ['Active Nodes', String(solved.activeNodes.length)],
    ['Satisfied', String(solved.satisfied.length)],
    ['Missing Leaves', String(solved.missingLeaves.length)],
    ['Ready To Pull', String(solved.readyToPull.length)],
    ['Invalidated', String(state.lastInvalidated.length)],
    ['Reused Cached', String(solved.reusedCached.length)],
  ];
  for (const [label, val] of items) {
    const box = el('div', 'metric-box');
    box.appendChild(el('span', 'metric-label', label));
    box.appendChild(el('span', 'metric-val', val));
    container.appendChild(box);
  }
}

/**
 * Renders a minimal missing-frontier form containing ONLY unsatisfied active leaves.
 */
function renderFrontierForm(formEl, countEl, packId, solved) {
  clearNode(formEl);
  const pack = getGoalPack(packId);
  const activeLeavesCount = pack.nodes.filter(
    (n) => n.kind === 'leaf' && solved.activeNodes.includes(n.id),
  ).length;
  const satisfiedLeavesCount = solved.satisfiedLeaves.length;

  countEl.textContent = `Asking ${solved.missingLeaves.length} of ${activeLeavesCount} active leaf inputs (${satisfiedLeavesCount} already satisfied).`;

  if (solved.missingLeaves.length === 0) {
    const done = el(
      'div',
      'frontier-empty',
      '0 missing inputs — all active leaf constraints are satisfied. Edit any fact chip or toggle a conditional flag to test invalidation.',
    );
    formEl.appendChild(done);
    return;
  }

  for (const leafId of solved.missingLeaves) {
    const node = pack.nodes.find((n) => n.id === leafId);
    if (!node) continue;

    const fieldWrap = el('div', 'frontier-field');
    const inputId = `${formEl.id}-input-${node.id}`;

    if (node.inputType === 'boolean') {
      fieldWrap.appendChild(el('span', 'field-label', `${node.label} (${node.id})`));
      const btnGroup = el('div', 'bool-group');
      const trueBtn = el('button', 'btn btn-sm', 'true (Yes)');
      trueBtn.type = 'button';
      trueBtn.addEventListener('click', () => {
        mutateSingleLeaf(packId, node.id, true, 'MissingFrontierForm');
      });
      const falseBtn = el('button', 'btn btn-sm', 'false (No)');
      falseBtn.type = 'button';
      falseBtn.addEventListener('click', () => {
        mutateSingleLeaf(packId, node.id, false, 'MissingFrontierForm');
      });
      btnGroup.appendChild(trueBtn);
      btnGroup.appendChild(falseBtn);
      fieldWrap.appendChild(btnGroup);
    } else if (node.inputType === 'select' && node.options) {
      const label = el('label', 'field-label', `${node.label} (${node.id})`);
      label.setAttribute('for', inputId);
      fieldWrap.appendChild(label);
      const select = el('select');
      select.id = inputId;
      const blankOpt = el('option', '', 'Select required value...');
      blankOpt.value = '';
      select.appendChild(blankOpt);
      for (const opt of node.options) {
        const optionEl = el('option', '', opt);
        optionEl.value = opt;
        select.appendChild(optionEl);
      }
      select.addEventListener('change', () => {
        if (select.value) {
          mutateSingleLeaf(packId, node.id, select.value, 'MissingFrontierForm');
        }
      });
      fieldWrap.appendChild(select);
    } else {
      const label = el('label', 'field-label', `${node.label} (${node.id})`);
      label.setAttribute('for', inputId);
      fieldWrap.appendChild(label);
      const input = el('input');
      input.type = 'text';
      input.id = inputId;
      input.placeholder = node.placeholder || 'Enter value...';
      const applyBtn = el('button', 'btn btn-sm btn-primary', 'Commit');
      applyBtn.type = 'button';

      const commitText = () => {
        if (input.value.trim()) {
          mutateSingleLeaf(packId, node.id, input.value.trim(), 'MissingFrontierForm');
        }
      };
      applyBtn.addEventListener('click', commitText);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitText();
        }
      });

      const row = el('div', 'button-row');
      row.appendChild(input);
      row.appendChild(applyBtn);
      fieldWrap.appendChild(row);
    }

    fieldWrap.appendChild(el('span', 'field-help', node.helpText));
    formEl.appendChild(fieldWrap);
  }
}

/**
 * Renders satisfied leaf chips with inline edit/toggle capability.
 */
function renderSatisfiedFactsGrid(container, packId, solved) {
  clearNode(container);
  const pack = getGoalPack(packId);

  for (const leafId of solved.satisfiedLeaves) {
    const node = pack.nodes.find((n) => n.id === leafId);
    const state = solved.nodeStates[leafId];
    if (!node || !state) continue;

    const isCached = state.status === 'cached';
    const chip = el('div', isCached ? 'fact-chip fact-chip-cached' : 'fact-chip');
    const head = el('div', 'fact-chip-head');
    head.appendChild(el('span', '', node.id));
    head.appendChild(el('span', `badge badge-${state.status}`, state.status));
    chip.appendChild(head);

    chip.appendChild(el('div', 'fact-chip-val', String(state.value)));

    const actions = el('div', 'button-row');
    if (node.inputType === 'boolean') {
      const toggleBtn = el('button', 'btn btn-sm', `Toggle -> ${String(!state.value)}`);
      toggleBtn.type = 'button';
      toggleBtn.addEventListener('click', () => {
        mutateSingleLeaf(packId, node.id, !state.value, 'LeafChipToggle');
      });
      actions.appendChild(toggleBtn);
    } else if (node.inputType === 'select' && node.options) {
      const nextVal = node.options[(node.options.indexOf(String(state.value)) + 1) % node.options.length];
      const cycleBtn = el('button', 'btn btn-sm', `Cycle -> ${nextVal}`);
      cycleBtn.type = 'button';
      cycleBtn.addEventListener('click', () => {
        mutateSingleLeaf(packId, node.id, nextVal, 'LeafChipCycle');
      });
      actions.appendChild(cycleBtn);
    } else {
      const clearBtn = el('button', 'btn btn-sm', 'Clear');
      clearBtn.type = 'button';
      clearBtn.addEventListener('click', () => {
        mutateSingleLeaf(packId, node.id, '', 'LeafChipClear');
      });
      actions.appendChild(clearBtn);
    }
    chip.appendChild(actions);
    container.appendChild(chip);
  }
}

/**
 * Renders progressive unlocking artifact cards for all derived nodes in a pack.
 */
function renderArtifactsGrid(container, packId, solved, state) {
  clearNode(container);
  const pack = getGoalPack(packId);
  const derivedNodes = pack.nodes
    .filter((n) => n.kind === 'derived')
    .sort((a, b) => (a.artifactOrder ?? 0) - (b.artifactOrder ?? 0));

  for (const node of derivedNodes) {
    const nodeState = solved.nodeStates[node.id];
    const isInvalidated = state.lastInvalidated.includes(node.id);
    const visualStatus = isInvalidated ? 'invalidated' : (nodeState?.status ?? 'blocked');

    let cardClass = 'artifact-card';
    if (visualStatus === 'cached') cardClass += ' artifact-card-cached';
    else if (visualStatus === 'ready') cardClass += ' artifact-card-ready';
    else if (visualStatus === 'invalidated') cardClass += ' artifact-card-invalidated';
    else if (visualStatus === 'conditional-inactive') cardClass += ' artifact-card-inactive';

    const card = el('article', cardClass);
    const head = el('div', 'artifact-card-head');
    head.appendChild(el('h4', '', node.artifactTitle || node.label));
    head.appendChild(el('span', `badge badge-${visualStatus}`, visualStatus));
    card.appendChild(head);

    if (visualStatus === 'conditional-inactive') {
      card.appendChild(
        el('p', 'artifact-summary', `Dormant conditional sub-goal. Activates only when ${node.when?.description}.`),
      );
      container.appendChild(card);
      continue;
    }

    const cachedEntry = state.cache[node.id];
    if (visualStatus === 'cached' && cachedEntry?.value && typeof cachedEntry.value === 'object') {
      const artifact = cachedEntry.value;
      card.appendChild(el('p', 'artifact-summary', String(artifact.summary || '')));
      if (artifact.fields && typeof artifact.fields === 'object') {
        const fieldsBox = el('div', 'artifact-fields');
        for (const [k, v] of Object.entries(artifact.fields)) {
          fieldsBox.appendChild(el('div', '', `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`));
        }
        card.appendChild(fieldsBox);
      }
      container.appendChild(card);
      continue;
    }

    if (isInvalidated) {
      card.appendChild(
        el(
          'p',
          'artifact-summary',
          `Invalidated by upstream change in [${state.lastChangedKeys.join(', ')}].`,
        ),
      );
    }

    if (nodeState && nodeState.blockedBy.length > 0) {
      card.appendChild(
        el(
          'p',
          'artifact-blocked-note',
          `Blocked by unsatisfied prerequisites: ${nodeState.blockedBy.join(', ')}`,
        ),
      );
    } else if (solved.readyToPull.includes(node.id)) {
      card.appendChild(
        el(
          'p',
          'artifact-summary',
          `All prerequisites satisfied [${nodeState.activeDeps.join(', ')}]. Ready to stream via /api/pull-goal-node.`,
        ),
      );
      const pullBtn = el('button', 'btn btn-teal btn-sm', isInvalidated ? `Re-pull ${node.id}` : `Pull ${node.id}`);
      pullBtn.type = 'button';
      pullBtn.addEventListener('click', () => {
        const controller = new AbortController();
        pullSingleDerivedNode(packId, node.id, controller.signal);
      });
      card.appendChild(pullBtn);
    }

    container.appendChild(card);
  }
}

/**
 * Renders the live color-coded SVG Backward-Chaining Dependency Tree for Tab 2.
 */
function renderDagSvg(container, packId, solved, state) {
  clearNode(container);
  const pack = getGoalPack(packId);

  const columns = new Map();
  for (const node of pack.nodes) {
    if (!columns.has(node.column)) columns.set(node.column, []);
    columns.get(node.column).push(node);
  }

  const cardW = 198;
  const cardH = 52;
  const colGap = 48;
  const rowGap = 14;
  const padX = 18;
  const padY = 18;

  const numCols = Math.max(...pack.nodes.map((n) => n.column)) + 1;
  const maxRows = Math.max(...Array.from(columns.values()).map((arr) => arr.length));
  const width = padX * 2 + numCols * cardW + (numCols - 1) * colGap;
  const height = Math.max(260, padY * 2 + maxRows * cardH + (maxRows - 1) * rowGap);

  /** @type {Map<string, { x: number, y: number, w: number, h: number }>} */
  const boxCoords = new Map();
  for (let col = 0; col < numCols; col += 1) {
    const colNodes = columns.get(col) || [];
    const totalColHeight = colNodes.length * cardH + Math.max(0, colNodes.length - 1) * rowGap;
    const startY = Math.round((height - totalColHeight) / 2);
    const x = padX + col * (cardW + colGap);
    colNodes.forEach((node, idx) => {
      const y = startY + idx * (cardH + rowGap);
      boxCoords.set(node.id, { x, y, w: cardW, h: cardH });
    });
  }

  const svg = svgEl('svg', {
    class: 'dag-svg',
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': `${pack.title} backward-chaining dependency graph`,
  });

  // Render edges before nodes so nodes stay crisp on top.
  for (const node of pack.nodes) {
    const targetBox = boxCoords.get(node.id);
    if (!targetBox) continue;
    const targetState = solved.nodeStates[node.id];
    const targetInvalidated = state.lastInvalidated.includes(node.id);
    const targetInactive = targetState?.status === 'conditional-inactive';

    const sources = new Set(node.deps || []);
    if (node.when?.factKey) sources.add(node.when.factKey);

    for (const srcId of sources) {
      const srcBox = boxCoords.get(srcId);
      if (!srcBox) continue;
      const srcState = solved.nodeStates[srcId];
      const srcInactive = srcState?.status === 'conditional-inactive';

      const x1 = srcBox.x + srcBox.w;
      const y1 = srcBox.y + srcBox.h / 2;
      const x2 = targetBox.x;
      const y2 = targetBox.y + targetBox.h / 2;
      const cx = Math.round((x1 + x2) / 2);

      let edgeClass = 'dag-edge';
      if (targetInactive || srcInactive) {
        edgeClass = 'dag-edge-inactive';
      } else if (targetInvalidated) {
        edgeClass = 'dag-edge-invalidated';
      } else if (srcState && (srcState.status === 'satisfied' || srcState.status === 'cached')) {
        edgeClass = 'dag-edge-active';
      }

      svg.appendChild(
        svgEl('path', {
          class: edgeClass,
          d: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
        }),
      );
    }
  }

  for (const node of pack.nodes) {
    const box = boxCoords.get(node.id);
    if (!box) continue;
    const nodeState = solved.nodeStates[node.id];
    const isInvalidated = state.lastInvalidated.includes(node.id);
    const visualStatus = isInvalidated ? 'invalidated' : (nodeState?.status ?? 'blocked');
    const isSelected = state.selectedNodeId === node.id;

    const group = svgEl('g', {
      class: `dag-node-group node-${visualStatus}`,
      tabindex: '0',
      role: 'button',
      'aria-label': `${node.id} (${visualStatus})`,
    });

    const rect = svgEl('rect', {
      class: isSelected ? 'dag-node-rect dag-node-selected' : 'dag-node-rect',
      x: box.x,
      y: box.y,
      width: box.w,
      height: box.h,
    });

    const titleText = svgEl(
      'text',
      { class: 'dag-node-id', x: box.x + 10, y: box.y + 21 },
      `${node.id}`,
    );

    const metaLabel = node.when && visualStatus === 'conditional-inactive'
      ? `dormant (${node.when.description})`
      : `${node.kind} · ${visualStatus}`;
    const metaText = svgEl(
      'text',
      { class: 'dag-node-meta', x: box.x + 10, y: box.y + 39 },
      metaLabel.length > 29 ? `${metaLabel.slice(0, 28)}…` : metaLabel,
    );

    group.appendChild(rect);
    group.appendChild(titleText);
    group.appendChild(metaText);

    const selectHandler = () => {
      state.selectedNodeId = node.id;
      renderComplexTab();
    };
    group.addEventListener('click', selectHandler);
    group.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectHandler();
      }
    });

    svg.appendChild(group);
  }

  container.appendChild(svg);
}

function renderNodeInspector(packId, solved, state) {
  clearNode(dom.complexNodeInspector);
  const pack = getGoalPack(packId);
  const targetId = state.selectedNodeId || pack.nodes[pack.nodes.length - 1].id;
  const node = pack.nodes.find((n) => n.id === targetId);
  const nodeState = solved.nodeStates[targetId];
  if (!node || !nodeState) return;

  const isInvalidated = state.lastInvalidated.includes(node.id);
  const status = isInvalidated ? 'invalidated' : nodeState.status;

  const line1 = el('div');
  line1.appendChild(el('strong', '', `${node.id} (${node.label}) `));
  line1.appendChild(el('span', `badge badge-${status}`, status));
  dom.complexNodeInspector.appendChild(line1);

  const details = [
    `kind: ${node.kind}`,
    `activeDeps: [${nodeState.activeDeps.join(', ') || 'none'}]`,
    `blockedBy: [${nodeState.blockedBy.join(', ') || 'none'}]`,
  ];
  if (node.when) details.push(`predicate: ${node.when.description}`);
  if (nodeState.inputSignature) details.push(`signature: ${nodeState.inputSignature}`);

  dom.complexNodeInspector.appendChild(el('div', 'field-help', details.join(' · ')));
}

function renderSimpleTab() {
  const packId = 'book-trip';
  const state = appState.packs[packId];
  const solved = solveGoalFrontier(packId, state.facts, state.cache);

  if (document.activeElement !== dom.simpleIntake) {
    dom.simpleIntake.value = state.intakeText;
  }

  const destNext = state.facts.destination === 'Paris' ? 'Tokyo' : 'Paris';
  dom.simpleDestBtn.textContent = `Change Destination: ${state.facts.destination || 'Tokyo'} -> ${destNext}`;

  const intlLabel = state.facts.international === true
    ? 'Toggle International -> Domestic'
    : 'Toggle Domestic -> International';
  dom.simpleIntlBtn.textContent = intlLabel;

  renderMetricsStrip(dom.simpleMetrics, packId, solved, state);
  renderFrontierForm(dom.simpleFrontierForm, dom.simpleFrontierCount, packId, solved);
  renderSatisfiedFactsGrid(dom.simpleFactsGrid, packId, solved);
  renderArtifactsGrid(dom.simpleArtifactsGrid, packId, solved, state);

  clearNode(dom.simpleInvalidationSummary);
  const rows = [
    `changedKeys: [${state.lastChangedKeys.join(', ') || 'none'}]`,
    `invalidated derived: [${state.lastInvalidated.join(', ') || 'none'}]`,
    `reused/cached nodes: [${solved.reusedCached.join(', ') || 'none'}]`,
    `inactive conditional: [${solved.inactiveConditional.join(', ') || 'none'}]`,
  ];
  for (const r of rows) {
    dom.simpleInvalidationSummary.appendChild(el('div', '', r));
  }
}

function renderComplexTab() {
  const packId = appState.activeComplexPackId;
  const pack = getGoalPack(packId);
  const state = appState.packs[packId];
  const solved = solveGoalFrontier(packId, state.facts, state.cache);

  clearNode(dom.complexPackSwitcher);
  for (const id of GOAL_PACK_ORDER) {
    const p = GOAL_PACKS[id];
    const btn = el('button', id === packId ? 'btn btn-sm btn-active' : 'btn btn-sm', p.shortLabel);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      appState.activeComplexPackId = id;
      renderAll();
    });
    dom.complexPackSwitcher.appendChild(btn);
  }

  if (document.activeElement !== dom.complexIntake) {
    dom.complexIntake.value = state.intakeText;
  }
  dom.complexPackDesc.textContent = pack.description;

  renderComplexMutationButtons(packId, state);
  renderMetricsStrip(dom.complexMetrics, packId, solved, state);
  renderFrontierForm(dom.complexFrontierForm, dom.complexFrontierCount, packId, solved);
  renderSatisfiedFactsGrid(dom.complexFactsGrid, packId, solved);
  renderDagSvg(dom.complexDagContainer, packId, solved, state);
  renderNodeInspector(packId, solved, state);
  renderArtifactsGrid(dom.complexArtifactsGrid, packId, solved, state);

  dom.complexPullReadyBtn.disabled = solved.readyToPull.length === 0;
}

function renderComplexMutationButtons(packId, state) {
  clearNode(dom.complexMutationButtons);

  if (packId === 'book-trip') {
    const destBtn = el(
      'button',
      'btn btn-sm',
      `Change Destination: ${state.facts.destination || 'Tokyo'} -> ${state.facts.destination === 'Paris' ? 'Tokyo' : 'Paris'}`,
    );
    destBtn.type = 'button';
    destBtn.addEventListener('click', handleBookTripDestinationToggle);

    const intlBtn = el(
      'button',
      'btn btn-sm',
      state.facts.international === true ? 'Set international = false' : 'Set international = true',
    );
    intlBtn.type = 'button';
    intlBtn.addEventListener('click', () => {
      mutateSingleLeaf('book-trip', 'international', state.facts.international !== true, 'MutationButton');
    });

    dom.complexMutationButtons.appendChild(destBtn);
    dom.complexMutationButtons.appendChild(intlBtn);
  } else if (packId === 'sev1-postmortem') {
    const dataBtn = el(
      'button',
      'btn btn-sm',
      state.facts.customerDataExposed === true
        ? 'Set customerDataExposed = false (prune DPA)'
        : 'Set customerDataExposed = true (activate DPA + SecOps)',
    );
    dataBtn.type = 'button';
    dataBtn.addEventListener('click', () => {
      mutateSingleLeaf('sev1-postmortem', 'customerDataExposed', state.facts.customerDataExposed !== true, 'MutationButton');
    });

    const delayBtn = el(
      'button',
      'btn btn-sm',
      state.facts.detectionDelayMins === '9 mins'
        ? 'Edit detectionDelayMins -> 4 mins'
        : 'Edit detectionDelayMins -> 9 mins',
    );
    delayBtn.type = 'button';
    delayBtn.addEventListener('click', () => {
      const next = state.facts.detectionDelayMins === '9 mins' ? '4 mins' : '9 mins';
      mutateSingleLeaf('sev1-postmortem', 'detectionDelayMins', next, 'MutationButton');
    });

    dom.complexMutationButtons.appendChild(dataBtn);
    dom.complexMutationButtons.appendChild(delayBtn);
  } else if (packId === 'feature-launch') {
    const piiBtn = el(
      'button',
      'btn btn-sm',
      state.facts.collectsPii === true
        ? 'Set collectsPii = false (prune privacy gate)'
        : 'Set collectsPii = true (activate privacyReviewId + retention)',
    );
    piiBtn.type = 'button';
    piiBtn.addEventListener('click', () => {
      mutateSingleLeaf('feature-launch', 'collectsPii', state.facts.collectsPii !== true, 'MutationButton');
    });

    const pctBtn = el(
      'button',
      'btn btn-sm',
      state.facts.targetRolloutPct === '5%'
        ? 'Edit targetRolloutPct -> 25%'
        : 'Edit targetRolloutPct -> 5%',
    );
    pctBtn.type = 'button';
    pctBtn.addEventListener('click', () => {
      const next = state.facts.targetRolloutPct === '5%' ? '25%' : '5%';
      mutateSingleLeaf('feature-launch', 'targetRolloutPct', next, 'MutationButton');
    });

    dom.complexMutationButtons.appendChild(piiBtn);
    dom.complexMutationButtons.appendChild(pctBtn);
  }
}

function renderSchemaMemoSnapshot() {
  const packId = appState.activeTab === 'simple' ? 'book-trip' : appState.activeComplexPackId;
  const state = appState.packs[packId];
  const solved = solveGoalFrontier(packId, state.facts, state.cache);

  const snapshot = {
    packId,
    revision: state.revision,
    canonicalFacts: solved.canonicalFacts,
    missingLeaves: solved.missingLeaves,
    readyToPull: solved.readyToPull,
    blocked: solved.blocked,
    inactiveConditional: solved.inactiveConditional,
    memoTable: Object.fromEntries(
      Object.entries(state.cache).map(([k, v]) => [k, { revision: v.revision, inputSignature: v.inputSignature }]),
    ),
  };

  highlightElement(dom.schemaMemoView, JSON.stringify(snapshot, null, 2), 'json');
}

function renderAll() {
  renderSimpleTab();
  renderComplexTab();
  renderSchemaMemoSnapshot();
}

/**
 * Handles the 1-click "Change Destination: Tokyo -> Paris" test.
 * If derived nodes are not yet populated in cache, warms the missing leaves and Tokyo cache first
 * so the selective invalidation of flightEstimate + visaCheck + itinerary is immediately observable.
 */
async function handleBookTripDestinationToggle() {
  const state = appState.packs['book-trip'];
  const hasCachedDerived = ['flightEstimate', 'visaCheck', 'itinerary'].some((id) => Object.hasOwn(state.cache, id));

  if (!hasCachedDerived) {
    const seeded = {
      ...state.facts,
      pace: state.facts.pace || 'balanced',
      international: state.facts.international !== undefined ? state.facts.international : true,
      passportExpiry: state.facts.passportExpiry || '2029-08-01',
    };
    state.facts = seeded;
    state.cache = commitFactsToCache('book-trip', seeded, state.cache, state.revision);

    const solvedPre = solveGoalFrontier('book-trip', state.facts, state.cache);
    for (const id of ['flightEstimate', 'visaCheck']) {
      if (solvedPre.readyToPull.includes(id)) {
        const artifact = synthesizeDerivedArtifact('book-trip', id, state.facts, state.cache);
        state.cache[id] = {
          nodeId: id,
          value: artifact,
          inputSignature: solvedPre.nodeStates[id].inputSignature,
          revision: state.revision,
        };
      }
    }
    const solvedFinalPre = solveGoalFrontier('book-trip', state.facts, state.cache);
    if (solvedFinalPre.readyToPull.includes('itinerary')) {
      const artifact = synthesizeDerivedArtifact('book-trip', 'itinerary', state.facts, state.cache);
      state.cache.itinerary = {
        nodeId: 'itinerary',
        value: artifact,
        inputSignature: solvedFinalPre.nodeStates.itinerary.inputSignature,
        revision: state.revision,
      };
    }

    appendTrace(
      'CACHE_PRIMED',
      'Completed missing leaves (pace, international, passportExpiry) and warmed derived cache before destination edit.',
      { cachedNodes: Object.keys(state.cache) },
      'ok',
    );
  }

  const nextDest = state.facts.destination === 'Paris' ? 'Tokyo' : 'Paris';
  mutateSingleLeaf('book-trip', 'destination', nextDest, '1-Click Destination Test');
}

function wireEvents() {
  dom.engineWorkerBtn.addEventListener('click', () => setEngineMode('worker'));
  dom.engineBuiltinBtn.addEventListener('click', () => setEngineMode('builtin'));

  dom.tabBtnSimple.addEventListener('click', () => setActiveTab('simple'));
  dom.tabBtnComplex.addEventListener('click', () => setActiveTab('complex'));

  const tabBtns = [dom.tabBtnSimple, dom.tabBtnComplex];
  tabBtns.forEach((btn, idx) => {
    btn.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
        ev.preventDefault();
        const nextIdx = (idx + 1) % tabBtns.length;
        setActiveTab(nextIdx === 0 ? 'simple' : 'complex');
        tabBtns[nextIdx].focus();
      } else if (ev.key === 'Home') {
        ev.preventDefault();
        setActiveTab('simple');
        tabBtns[0].focus();
      } else if (ev.key === 'End') {
        ev.preventDefault();
        setActiveTab('complex');
        tabBtns[1].focus();
      }
    });
  });

  dom.simpleExtractBtn.addEventListener('click', () => {
    runExtractFacts('book-trip', dom.simpleIntake.value, false);
  });

  dom.simpleParaphraseBtn.addEventListener('click', () => {
    const state = appState.packs['book-trip'];
    const paraphrased = buildParaphraseForCurrentFacts('book-trip', state.facts);
    dom.simpleIntake.value = paraphrased;
    runExtractFacts('book-trip', paraphrased, true);
  });

  dom.simpleDestBtn.addEventListener('click', handleBookTripDestinationToggle);

  dom.simpleIntlBtn.addEventListener('click', () => {
    const state = appState.packs['book-trip'];
    const nextBool = state.facts.international !== true;
    mutateSingleLeaf('book-trip', 'international', nextBool, '1-Click Conditional Toggle');
  });

  dom.simplePullBtn.addEventListener('click', () => pullAllReadyNodes('book-trip'));

  dom.simpleResetBtn.addEventListener('click', () => {
    appState.packs['book-trip'] = createPackState('book-trip');
    appendTrace('RESET', 'Reset book-trip scenario to initial default intake.', null, 'ok');
    renderAll();
  });

  dom.complexExtractBtn.addEventListener('click', () => {
    runExtractFacts(appState.activeComplexPackId, dom.complexIntake.value, false);
  });

  dom.complexParaphraseBtn.addEventListener('click', () => {
    const packId = appState.activeComplexPackId;
    const state = appState.packs[packId];
    const paraphrased = buildParaphraseForCurrentFacts(packId, state.facts);
    dom.complexIntake.value = paraphrased;
    runExtractFacts(packId, paraphrased, true);
  });

  dom.complexPullReadyBtn.addEventListener('click', () => pullAllReadyNodes(appState.activeComplexPackId));

  dom.complexAbortBtn.addEventListener('click', () => {
    if (appState.activePullController) {
      appState.activePullController.abort();
    }
  });

  dom.complexResetBtn.addEventListener('click', () => {
    const id = appState.activeComplexPackId;
    appState.packs[id] = createPackState(id);
    appendTrace('RESET', `Reset ${id} pack to initial default intake.`, null, 'ok');
    renderAll();
  });

  dom.clearTraceBtn.addEventListener('click', () => {
    appState.traceEntries = [];
    renderWireTrace();
  });

  dom.quickTry1.addEventListener('click', async () => {
    setActiveTab('simple');
    appState.packs['book-trip'] = createPackState('book-trip');
    const pack = getGoalPack('book-trip');
    dom.simpleIntake.value = pack.defaultIntake;
    await runExtractFacts('book-trip', pack.defaultIntake, false);
  });

  dom.quickTry2.addEventListener('click', async () => {
    setActiveTab('simple');
    await pullAllReadyNodes('book-trip');
    const state = appState.packs['book-trip'];
    const paraphrased = buildParaphraseForCurrentFacts('book-trip', state.facts);
    dom.simpleIntake.value = paraphrased;
    await runExtractFacts('book-trip', paraphrased, true);
  });

  dom.quickTry3.addEventListener('click', () => {
    setActiveTab('complex');
    appState.activeComplexPackId = 'sev1-postmortem';
    renderAll();
    mutateSingleLeaf('sev1-postmortem', 'customerDataExposed', true, 'Quick Try 3');
  });
}

async function init() {
  for (const codeBlock of document.querySelectorAll('pre.code-view > code')) {
    if (codeBlock.id !== 'wire-trace-log' && codeBlock.id !== 'schema-memo-view') {
      highlightElement(codeBlock);
    }
  }
  wireEvents();
  await detectBuiltInAi();
  appendTrace(
    'INIT',
    'Initialized reactive-goal-ui solver with 3 schemas (book-trip [10], sev1-postmortem [14], feature-launch [13]).',
    { defaultPack: 'book-trip', initialMissingLeaves: ['pace', 'international'] },
    'ok',
  );
  renderAll();
}

init();
