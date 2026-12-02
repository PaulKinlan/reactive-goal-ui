import {
  GOAL_PACKS,
  GOAL_PACK_ORDER,
  buildParaphraseForCurrentFacts,
  canonicalFactDiff,
  commitFactsToCache,
  compileFrontierWebMcpSchema,
  extractFactsFromText,
  getGoalPack,
  isFactPresent,
  mergeExtractedFactsWithProvenance,
  solveGoalFrontier,
  synthesizeDerivedArtifact,
} from './lib/goal-solver.js';
import { highlightElement, tokenizeCode } from './lib/syntax-highlight.js';
import { initMeridianTravel } from './lib/travel-ui.js';

/**
 * @typedef {import('./lib/goal-solver.d.ts').CacheEntry} CacheEntry
 * @typedef {import('./lib/goal-solver.d.ts').FactConflict} FactConflict
 * @typedef {import('./lib/goal-solver.d.ts').FactSource} FactSource
 * @typedef {import('./lib/goal-solver.d.ts').GoalFrontierResult} GoalFrontierResult
 * @typedef {import('./lib/goal-solver.d.ts').GoalNode} GoalNode
 */

/**
 * @typedef {{
 *   availability?: () => Promise<string>;
 *   create: (options: {
 *     initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
 *     signal?: AbortSignal;
 *   }) => Promise<{
 *     prompt: (input: string, options?: { signal?: AbortSignal }) => Promise<string>;
 *     destroy?: () => void;
 *   }>;
 * }} BuiltInLanguageModelApi
 */

/**
 * @typedef {{
 *   registerTool?: (tool: {
 *     name: string;
 *     description: string;
 *     inputSchema: Record<string, unknown>;
 *     execute: (args: Record<string, unknown>) => Promise<unknown>;
 *   }) => void;
 *   unregisterTool?: (name: string) => void;
 * }} ModelContextApi
 */

/**
 * @typedef {{
 *   packId: string;
 *   intakeText: string;
 *   facts: Record<string, unknown>;
 *   factSources: Record<string, FactSource>;
 *   conflicts: FactConflict[];
 *   cache: Record<string, CacheEntry>;
 *   revision: number;
 *   lastInvalidated: string[];
 *   lastReusedCached: string[];
 *   lastChangedKeys: string[];
 *   selectedNodeId: string | null;
 * }} PackRuntimeState
 */

/**
 * @typedef {{
 *   ts: string;
 *   eventType: string;
 *   summary: string;
 *   payload: unknown;
 *   level: 'ok' | 'warn' | 'err';
 * }} TraceEntry
 */

/**
 * Helper to create an HTML element with optional className and textContent.
 * Pure DOM node construction only — zero unsafe HTML string sinks.
 *
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[K]}
 */
function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

/**
 * Creates a decorative 20x20 directional arrow SVG with zero <text> nodes.
 * @returns {SVGSVGElement}
 */
function createDecorativeArrowSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'arch-arrow');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M12 4v14m0 0-5-5m5 5 5-5');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

/**
 * @param {Node | null} node
 */
function clearNode(node) {
  if (!node) return;
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/**
 * @returns {BuiltInLanguageModelApi | null}
 */
function getLanguageModelApi() {
  const candidate = /** @type {{ LanguageModel?: BuiltInLanguageModelApi }} */ (globalThis).LanguageModel;
  return candidate && typeof candidate.create === 'function' ? candidate : null;
}

/**
 * @returns {ModelContextApi | null}
 */
function getModelContextApi() {
  const candidate = /** @type {{ modelContext?: ModelContextApi }} */ (/** @type {unknown} */ (navigator)).modelContext;
  return candidate && typeof candidate === 'object' ? candidate : null;
}

/**
 * Initializes embed compact mode (`?embed=1` or framed context) and rAF-throttled ResizeObserver height bridge.
 */
function initEmbedBridge() {
  const params = new URLSearchParams(window.location.search);
  let isFramed = false;
  try {
    isFramed = window.self !== window.top;
  } catch {
    isFramed = true;
  }
  const isEmbed = params.get('embed') === '1' || isFramed;
  if (isEmbed) {
    document.documentElement.dataset.embed = '1';
  }
  if (!isEmbed) return;

  let rafId = 0;
  let lastHeight = 0;

  const postHeight = () => {
    rafId = 0;
    const height = Math.ceil(document.documentElement.scrollHeight);
    if (height > 0 && height !== lastHeight) {
      lastHeight = height;
      window.parent.postMessage({ type: 'aifocus:lab-height', height }, '*');
    }
  };

  const schedulePostHeight = () => {
    if (rafId !== 0) return;
    rafId = window.requestAnimationFrame(postHeight);
  };

  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(schedulePostHeight);
    observer.observe(document.documentElement);
    if (document.body) {
      observer.observe(document.body);
    }
  }
  window.addEventListener('resize', schedulePostHeight, { passive: true });
  schedulePostHeight();
}

/**
 * Builds initial state container for one goal pack.
 * @param {string} packId
 * @returns {PackRuntimeState}
 */
function createPackState(packId) {
  const pack = getGoalPack(packId);
  const initialExtraction = extractFactsFromText(packId, pack.defaultIntake, {}, {});
  const initialCache = commitFactsToCache(packId, initialExtraction.canonicalFacts, {}, 1);
  return {
    packId,
    intakeText: pack.defaultIntake,
    facts: { ...initialExtraction.canonicalFacts },
    factSources: { ...initialExtraction.factSources },
    conflicts: [],
    cache: initialCache,
    revision: 1,
    lastInvalidated: [],
    lastReusedCached: [],
    lastChangedKeys: Object.keys(initialExtraction.canonicalFacts),
    selectedNodeId: null,
  };
}

/** @type {{
 *   activeTab: 'simple' | 'complex';
 *   activeComplexPackId: string;
 *   engineMode: 'worker' | 'builtin';
 *   builtInAiCapability: string;
 *   activePullController: AbortController | null;
 *   activeExtractController: AbortController | null;
 *   registeredWebMcpTool: string | null;
 *   traceEntries: TraceEntry[];
 *   packs: Record<string, PackRuntimeState>;
 * }} */
const appState = {
  activeTab: 'simple',
  activeComplexPackId: 'book-trip',
  engineMode: 'worker',
  builtInAiCapability: 'checking',
  activePullController: null,
  activeExtractController: null,
  registeredWebMcpTool: null,
  traceEntries: [],
  packs: {
    'book-trip': createPackState('book-trip'),
    'sev1-postmortem': createPackState('sev1-postmortem'),
    'feature-launch': createPackState('feature-launch'),
  },
};

/**
 * @template {HTMLElement} T
 * @param {string} id
 * @returns {T}
 */
function requireEl(id) {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing required DOM element: #${id}`);
  }
  return /** @type {T} */ (node);
}

const dom = {
  engineWorkerBtn: /** @type {HTMLButtonElement} */ (requireEl('engine-worker-btn')),
  engineBuiltinBtn: /** @type {HTMLButtonElement} */ (requireEl('engine-builtin-btn')),
  builtinAiStatus: requireEl('builtin-ai-status'),
  tabBtnSimple: /** @type {HTMLButtonElement} */ (requireEl('tab-btn-simple')),
  tabBtnComplex: /** @type {HTMLButtonElement} */ (requireEl('tab-btn-complex')),
  tabPanelSimple: requireEl('tab-panel-simple'),
  tabPanelComplex: requireEl('tab-panel-complex'),
  quickTry1: /** @type {HTMLButtonElement} */ (requireEl('quick-try-1')),
  quickTry2: /** @type {HTMLButtonElement} */ (requireEl('quick-try-2')),
  quickTry3: /** @type {HTMLButtonElement} */ (requireEl('quick-try-3')),

  simpleMetrics: requireEl('simple-metrics'),
  simpleIntake: /** @type {HTMLTextAreaElement} */ (requireEl('simple-intake')),
  simpleExtractBtn: /** @type {HTMLButtonElement} */ (requireEl('simple-extract-btn')),
  simpleParaphraseBtn: /** @type {HTMLButtonElement} */ (requireEl('simple-paraphrase-btn')),
  simpleDestBtn: /** @type {HTMLButtonElement} */ (requireEl('simple-dest-btn')),
  simpleIntlBtn: /** @type {HTMLButtonElement} */ (requireEl('simple-intl-btn')),
  simplePullBtn: /** @type {HTMLButtonElement} */ (requireEl('simple-pull-btn')),
  simpleNoisyBtn: /** @type {HTMLButtonElement} */ (requireEl('simple-noisy-btn')),
  simpleResetBtn: /** @type {HTMLButtonElement} */ (requireEl('simple-reset-btn')),
  simpleFrontierCount: requireEl('simple-frontier-count'),
  simpleFrontierForm: /** @type {HTMLFormElement} */ (requireEl('simple-frontier-form')),
  simpleConflictBanner: requireEl('simple-conflict-banner'),
  simpleFactsGrid: requireEl('simple-facts-grid'),
  simpleInvalidationSummary: requireEl('simple-invalidation-summary'),
  simpleArtifactsGrid: requireEl('simple-artifacts-grid'),

  complexPackSwitcher: requireEl('complex-pack-switcher'),
  complexMetrics: requireEl('complex-metrics'),
  complexIntake: /** @type {HTMLTextAreaElement} */ (requireEl('complex-intake')),
  complexExtractBtn: /** @type {HTMLButtonElement} */ (requireEl('complex-extract-btn')),
  complexParaphraseBtn: /** @type {HTMLButtonElement} */ (requireEl('complex-paraphrase-btn')),
  complexMutationButtons: requireEl('complex-mutation-buttons'),
  complexFrontierCount: requireEl('complex-frontier-count'),
  complexFrontierForm: /** @type {HTMLFormElement} */ (requireEl('complex-frontier-form')),
  complexConflictBanner: requireEl('complex-conflict-banner'),
  complexFactsGrid: requireEl('complex-facts-grid'),
  complexPackDesc: requireEl('complex-pack-desc'),
  complexDagContainer: requireEl('complex-dag-container'),
  complexNodeInspector: requireEl('complex-node-inspector'),
  complexArtifactsGrid: requireEl('complex-artifacts-grid'),
  complexPullReadyBtn: /** @type {HTMLButtonElement} */ (requireEl('complex-pull-ready-btn')),
  complexAbortBtn: /** @type {HTMLButtonElement} */ (requireEl('complex-abort-btn')),
  complexResetBtn: /** @type {HTMLButtonElement} */ (requireEl('complex-reset-btn')),

  wireTraceLog: requireEl('wire-trace-log'),
  clearTraceBtn: /** @type {HTMLButtonElement} */ (requireEl('clear-trace-btn')),
  webmcpSyncBtn: /** @type {HTMLButtonElement} */ (requireEl('webmcp-sync-btn')),
  webmcpStatus: requireEl('webmcp-status'),
  webmcpSchemaView: requireEl('webmcp-schema-view'),
  schemaMemoView: requireEl('schema-memo-view'),
};

/**
 * Appends a structured trace line into the dark wire inspector with syntax token spans.
 * @param {string} eventType
 * @param {string} summary
 * @param {unknown} [payload]
 * @param {'ok' | 'warn' | 'err'} [level]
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
  const lm = getLanguageModelApi();
  if (!lm) {
    appState.builtInAiCapability = 'unavailable';
    dom.builtinAiStatus.textContent = '"LanguageModel" in globalThis: false (fallback to Worker /api/*)';
    return;
  }

  try {
    if (typeof lm.availability === 'function') {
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

/**
 * @param {'worker' | 'builtin'} mode
 */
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

/**
 * @param {'simple' | 'complex'} tab
 */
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
 * Executes fact extraction using Chrome Built-in AI (if enabled + available) or Worker POST /api/extract-facts.
 * Preserves human-entered facts, clears deleted extracted facts, and records provenance conflicts.
 *
 * @param {string} packId
 * @param {string} text
 * @param {boolean} [isParaphraseTest]
 */
async function runExtractFacts(packId, text, isParaphraseTest = false) {
  if (appState.activeExtractController) {
    appState.activeExtractController.abort();
  }
  const extractController = new AbortController();
  appState.activeExtractController = extractController;

  const state = appState.packs[packId];
  state.intakeText = text;
  const prevFacts = { ...state.facts };
  const prevSources = { ...state.factSources };

  const lm = getLanguageModelApi();
  if (
    appState.engineMode === 'builtin' &&
    lm &&
    (appState.builtInAiCapability === 'available' || appState.builtInAiCapability === 'readily')
  ) {
    try {
      const pack = getGoalPack(packId);
      const leafIds = pack.nodes.filter((n) => n.kind === 'leaf').map((n) => n.id);
      const session = await lm.create({
        initialPrompts: [
          {
            role: 'system',
            content: `Extract only explicitly stated facts as flat JSON keys from: ${leafIds.join(', ')}. Omit missing keys.`,
          },
        ],
        signal: extractController.signal,
      });
      const rawReply = await session.prompt(text, { signal: extractController.signal });
      if (typeof session.destroy === 'function') session.destroy();
      const jsonMatch = String(rawReply).match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = /** @type {Record<string, unknown>} */ (JSON.parse(jsonMatch[0]));
        const merged = mergeExtractedFactsWithProvenance(packId, prevFacts, parsed, prevSources);
        state.factSources = { ...merged.factSources };
        state.conflicts = [...merged.conflicts];
        applyFactTransition(packId, merged.canonicalFacts, merged.diff.changedKeys, 'builtin-ai-languagemodel', {
          isParaphraseTest,
          clearedKeys: merged.clearedKeys,
          conflicts: merged.conflicts,
          diff: merged.diff,
        });
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        appendTrace('EXTRACT_ABORTED', `Aborted superseded LanguageModel extraction for ${packId}.`, { packId }, 'warn');
        return;
      }
      appendTrace(
        'BUILTIN_AI_FALLBACK',
        `LanguageModel extraction failed (${err instanceof Error ? err.message : String(err)}); falling back to Worker /api/extract-facts.`,
        null,
        'warn',
      );
    }
  }

  try {
    const res = await fetch('/api/extract-facts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: extractController.signal,
      body: JSON.stringify({
        packId,
        text,
        prevFacts,
        factSources: prevSources,
        cache: state.cache,
      }),
    });

    const payload = /** @type {{
      canonicalFacts: Record<string, unknown>;
      factSources?: Record<string, FactSource>;
      conflicts?: FactConflict[];
      clearedKeys?: string[];
      diff: { changedKeys: string[]; unchangedKeys: string[]; removedKeys: string[]; addedKeys: string[]; earlyCutoff: boolean };
      durationMs?: number;
      error?: string;
    }} */ (await res.json());

    if (!res.ok) {
      appendTrace('HTTP_ERROR', `POST /api/extract-facts -> ${res.status}`, payload, 'err');
      return;
    }

    if (payload.factSources) {
      state.factSources = { ...payload.factSources };
    }
    state.conflicts = Array.isArray(payload.conflicts) ? [...payload.conflicts] : [];

    if (state.conflicts.length > 0) {
      appendTrace(
        'PROVENANCE_CONFLICT',
        `Preserved ${state.conflicts.length} human-entered fact(s) against conflicting extraction without overwriting.`,
        { packId, conflicts: state.conflicts },
        'warn',
      );
    }

    applyFactTransition(packId, payload.canonicalFacts, payload.diff.changedKeys, 'POST /api/extract-facts', {
      status: res.status,
      durationMs: payload.durationMs,
      isParaphraseTest,
      clearedKeys: payload.clearedKeys ?? [],
      conflicts: state.conflicts,
      diff: payload.diff,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    appendTrace('HTTP_ERROR', err instanceof Error ? err.message : String(err), null, 'err');
  } finally {
    if (appState.activeExtractController === extractController) {
      appState.activeExtractController = null;
    }
  }
}

/**
 * Applies a fact update cleanly, evaluates selective transitive invalidations,
 * updates revision/cache signatures, and logs exact early-cutoff telemetry.
 *
 * @param {string} packId
 * @param {Record<string, unknown>} nextFacts
 * @param {string[] | undefined} explicitChangedKeys
 * @param {string} sourceLabel
 * @param {Record<string, unknown>} [meta]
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

  /** @type {Record<string, CacheEntry>} */
  const nextCache = {};
  for (const [id, entry] of Object.entries(state.cache)) {
    if (solvedAfterChange.invalidated.includes(id)) continue;
    if (solvedAfterChange.deactivated.includes(id)) continue;
    if (changedKeys.includes(id)) continue;
    nextCache[id] = { ...entry };
  }

  state.facts = { ...solvedAfterChange.canonicalFacts };
  for (const key of Object.keys(state.factSources)) {
    if (!Object.hasOwn(state.facts, key)) {
      delete state.factSources[key];
    }
  }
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
      ...meta,
    },
    solvedAfterChange.invalidated.length > 0 ? 'warn' : 'ok',
  );

  renderAll();
}

/**
 * Mutates a single leaf key in a pack, records provenance (`human` by default), and runs selective invalidation.
 *
 * @param {string} packId
 * @param {string} key
 * @param {unknown} value
 * @param {string} sourceLabel
 * @param {FactSource} [provenance]
 */
function mutateSingleLeaf(packId, key, value, sourceLabel, provenance = 'human') {
  const state = appState.packs[packId];
  const nextFacts = { ...state.facts };
  if (isFactPresent(value)) {
    nextFacts[key] = value;
    state.factSources[key] = provenance;
  } else {
    delete nextFacts[key];
    delete state.factSources[key];
  }
  state.conflicts = state.conflicts.filter((c) => c.key !== key);
  applyFactTransition(packId, nextFacts, [key], sourceLabel, { provenance });
}

/**
 * Toggles a satisfied leaf's provenance between pinned `'human'` and `'extracted'`.
 *
 * @param {string} packId
 * @param {string} key
 */
function toggleLeafProvenance(packId, key) {
  const state = appState.packs[packId];
  if (!Object.hasOwn(state.facts, key)) return;
  const nextSource = state.factSources[key] === 'human' ? 'extracted' : 'human';
  state.factSources[key] = nextSource;
  if (nextSource === 'extracted') {
    state.conflicts = state.conflicts.filter((c) => c.key !== key);
  }
  appendTrace(
    'PROVENANCE_PIN',
    `Set ${key} provenance -> ${nextSource} (${nextSource === 'human' ? 'pinned against noisy re-extraction' : 'tracks intake prose deletions/updates'}).`,
    { packId, key, source: nextSource, value: state.facts[key] },
    'ok',
  );
  renderAll();
}

/**
 * Runs the 1-click Noisy-Extraction Falsification test in Tab 1:
 * Establishes a human-pinned `destination` (e.g. "Tokyo"), then simulates a misclassified
 * extraction returning a conflicting city ("Kyoto") and proves that human provenance
 * blocks silent overwrites and surfaces a deterministic conflict instead of oscillating the form.
 */
function handleNoisyExtractionFalsification() {
  const packId = 'book-trip';
  const state = appState.packs[packId];

  const humanDest = typeof state.facts.destination === 'string' && state.facts.destination.trim()
    ? state.facts.destination
    : 'Tokyo';
  state.facts.destination = humanDest;
  state.factSources.destination = 'human';

  const noisyDest = humanDest === 'Kyoto' ? 'Osaka' : 'Kyoto';
  const simulatedRawExtraction = {
    ...state.facts,
    destination: noisyDest,
  };

  const result = mergeExtractedFactsWithProvenance(
    packId,
    state.facts,
    simulatedRawExtraction,
    state.factSources,
  );

  state.factSources = { ...result.factSources };
  state.conflicts = [...result.conflicts];
  state.lastInvalidated = [];
  state.lastChangedKeys = [];

  appendTrace(
    'FALSIFY_NOISY_EXTRACTION',
    `Simulated misclassified extraction destination="${noisyDest}" against human-pinned destination="${humanDest}" -> preserved human value, 0 silent overwrites, 1 conflict flagged.`,
    {
      packId,
      humanDestination: humanDest,
      noisyExtractedDestination: noisyDest,
      conflicts: result.conflicts,
      earlyCutoff: result.diff.earlyCutoff,
      changedKeys: result.diff.changedKeys,
    },
    'warn',
  );

  renderAll();
}

/**
 * Streams a single derived node via POST /api/pull-goal-node (NDJSON ReadableStream)
 * honoring AbortSignal.
 *
 * @param {string} packId
 * @param {string} nodeId
 * @param {AbortSignal} signal
 * @returns {Promise<boolean>}
 */
async function pullSingleDerivedNode(packId, nodeId, signal) {
  const state = appState.packs[packId];
  const lm = getLanguageModelApi();

  if (
    appState.engineMode === 'builtin' &&
    lm &&
    (appState.builtInAiCapability === 'available' || appState.builtInAiCapability === 'readily')
  ) {
    try {
      const pack = getGoalPack(packId);
      const node = pack.nodes.find((n) => n.id === nodeId);
      const solved = solveGoalFrontier(packId, state.facts, state.cache);
      const nodeState = solved.nodeStates[nodeId];
      if (node && nodeState && nodeState.blockedBy.length === 0) {
        const session = await lm.create({
          initialPrompts: [
            {
              role: 'system',
              content: 'Produce a concise 1-sentence technical summary based strictly on the provided canonical JSON facts.',
            },
          ],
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

  /**
   * @param {string} line
   */
  const applyNdjsonLine = (line) => {
    if (!line) return;
    const frame = /** @type {{ type: string; cacheEntry?: CacheEntry }} */ (JSON.parse(line));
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
 *
 * @param {string} packId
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
 *
 * @param {HTMLElement} container
 * @param {string} _packId
 * @param {GoalFrontierResult} solved
 * @param {PackRuntimeState} state
 */
function renderMetricsStrip(container, _packId, solved, state) {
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
 * Renders any active provenance conflicts with explicit Keep Human / Accept Extracted controls.
 *
 * @param {HTMLElement} bannerEl
 * @param {string} packId
 * @param {PackRuntimeState} state
 */
function renderConflictBanner(bannerEl, packId, state) {
  clearNode(bannerEl);
  if (state.conflicts.length === 0) {
    bannerEl.hidden = true;
    return;
  }
  bannerEl.hidden = false;

  for (const conflict of state.conflicts) {
    const item = el('div', 'conflict-item');
    item.appendChild(
      el(
        'div',
        'conflict-title',
        `Provenance conflict on "${conflict.key}": human-pinned value preserved`,
      ),
    );
    item.appendChild(
      el(
        'p',
        'conflict-detail',
        `Human-entered value "${String(conflict.humanValue)}" was kept instead of overwriting with extracted value "${String(conflict.extractedValue)}" (0 silent overwrites).`,
      ),
    );

    const actions = el('div', 'button-row');
    const keepBtn = el('button', 'btn btn-sm btn-primary', `Keep Human (${String(conflict.humanValue)})`);
    keepBtn.type = 'button';
    keepBtn.addEventListener('click', () => {
      state.conflicts = state.conflicts.filter((c) => c.key !== conflict.key);
      appendTrace(
        'CONFLICT_RESOLVED',
        `Kept human-pinned ${conflict.key}="${String(conflict.humanValue)}" and dismissed noisy extraction "${String(conflict.extractedValue)}".`,
        { packId, key: conflict.key, resolution: 'kept-human', value: conflict.humanValue },
        'ok',
      );
      renderAll();
    });

    const acceptBtn = el('button', 'btn btn-sm', `Accept Extracted (${String(conflict.extractedValue)})`);
    acceptBtn.type = 'button';
    acceptBtn.addEventListener('click', () => {
      mutateSingleLeaf(packId, conflict.key, conflict.extractedValue, 'ConflictAcceptExtracted', 'extracted');
    });

    actions.appendChild(keepBtn);
    actions.appendChild(acceptBtn);
    item.appendChild(actions);
    bannerEl.appendChild(item);
  }
}

/**
 * Renders a minimal missing-frontier form containing ONLY unsatisfied active leaves.
 *
 * @param {HTMLFormElement} formEl
 * @param {HTMLElement} countEl
 * @param {string} packId
 * @param {GoalFrontierResult} solved
 */
function renderFrontierForm(formEl, countEl, packId, solved) {
  clearNode(formEl);
  const pack = getGoalPack(packId);
  const totalStaticLeaves = pack.nodes.filter((n) => n.kind === 'leaf').length;
  const activeLeavesCount = pack.nodes.filter(
    (n) => n.kind === 'leaf' && solved.activeNodes.includes(n.id),
  ).length;
  const satisfiedLeavesCount = solved.satisfiedLeaves.length;

  countEl.textContent = `Asking ${solved.missingLeaves.length} of ${activeLeavesCount} active leaf inputs (${satisfiedLeavesCount} already satisfied; ${totalStaticLeaves - solved.missingLeaves.length} fields omitted vs. ${totalStaticLeaves}-field static wizard).`;

  if (solved.missingLeaves.length === 0) {
    const done = el(
      'div',
      'frontier-empty',
      '0 missing inputs — all active leaf constraints are satisfied. Edit any fact chip, delete text from intake and re-extract, or toggle a conditional flag to test invalidation.',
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
        mutateSingleLeaf(packId, node.id, true, 'MissingFrontierForm', 'human');
      });
      const falseBtn = el('button', 'btn btn-sm', 'false (No)');
      falseBtn.type = 'button';
      falseBtn.addEventListener('click', () => {
        mutateSingleLeaf(packId, node.id, false, 'MissingFrontierForm', 'human');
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
          mutateSingleLeaf(packId, node.id, select.value, 'MissingFrontierForm', 'human');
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
          mutateSingleLeaf(packId, node.id, input.value.trim(), 'MissingFrontierForm', 'human');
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
 * Renders satisfied leaf chips with inline edit/toggle and provenance pinning capability.
 *
 * @param {HTMLElement} container
 * @param {string} packId
 * @param {GoalFrontierResult} solved
 * @param {PackRuntimeState} packState
 */
function renderSatisfiedFactsGrid(container, packId, solved, packState) {
  clearNode(container);
  const pack = getGoalPack(packId);

  for (const leafId of solved.satisfiedLeaves) {
    const node = pack.nodes.find((n) => n.id === leafId);
    const nodeState = solved.nodeStates[leafId];
    if (!node || !nodeState) continue;

    const provenance = packState.factSources[leafId] ?? 'extracted';
    const isCached = nodeState.status === 'cached';
    const isHuman = provenance === 'human';
    let chipClass = 'fact-chip';
    if (isCached) chipClass += ' fact-chip-cached';
    if (isHuman) chipClass += ' fact-chip-human';

    const chip = el('div', chipClass);
    const head = el('div', 'fact-chip-head');
    head.appendChild(el('span', '', node.id));
    const badges = el('div', 'fact-chip-badges');
    badges.appendChild(
      el('span', `badge badge-${provenance}`, isHuman ? 'human (pinned)' : 'extracted'),
    );
    badges.appendChild(el('span', `badge badge-${nodeState.status}`, nodeState.status));
    head.appendChild(badges);
    chip.appendChild(head);

    chip.appendChild(el('div', 'fact-chip-val', String(nodeState.value)));

    const actions = el('div', 'button-row');
    if (node.inputType === 'boolean') {
      const toggleBtn = el('button', 'btn btn-sm', `Toggle -> ${String(!nodeState.value)}`);
      toggleBtn.type = 'button';
      toggleBtn.addEventListener('click', () => {
        mutateSingleLeaf(packId, node.id, !nodeState.value, 'LeafChipToggle', 'human');
      });
      actions.appendChild(toggleBtn);
    } else if (node.inputType === 'select' && node.options) {
      const nextVal = node.options[(node.options.indexOf(String(nodeState.value)) + 1) % node.options.length];
      const cycleBtn = el('button', 'btn btn-sm', `Cycle -> ${nextVal}`);
      cycleBtn.type = 'button';
      cycleBtn.addEventListener('click', () => {
        mutateSingleLeaf(packId, node.id, nextVal, 'LeafChipCycle', 'human');
      });
      actions.appendChild(cycleBtn);
    } else {
      const clearBtn = el('button', 'btn btn-sm', 'Clear');
      clearBtn.type = 'button';
      clearBtn.addEventListener('click', () => {
        mutateSingleLeaf(packId, node.id, '', 'LeafChipClear', 'human');
      });
      actions.appendChild(clearBtn);
    }

    const pinBtn = el('button', 'btn btn-sm', isHuman ? 'Unpin' : 'Pin human');
    pinBtn.type = 'button';
    pinBtn.title = isHuman
      ? 'Release human pin so intake text updates/deletions control this leaf'
      : 'Pin this leaf as human-entered so noisy re-extraction cannot overwrite it';
    pinBtn.addEventListener('click', () => {
      toggleLeafProvenance(packId, node.id);
    });
    actions.appendChild(pinBtn);

    chip.appendChild(actions);
    container.appendChild(chip);
  }
}

/**
 * Renders progressive unlocking artifact cards for all derived nodes in a pack.
 *
 * @param {HTMLElement} container
 * @param {string} packId
 * @param {GoalFrontierResult} solved
 * @param {PackRuntimeState} state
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
      const artifact = /** @type {{ summary?: unknown; fields?: Record<string, unknown> }} */ (cachedEntry.value);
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
 * Renders the live responsive HTML/CSS @container arch-diagram Backward-Chaining Dependency Tree for Tab 2.
 * Uses semantic button cards + decorative arrow connectors with ZERO <text> inside <svg>.
 *
 * @param {HTMLElement} container
 * @param {string} packId
 * @param {GoalFrontierResult} solved
 * @param {PackRuntimeState} state
 */
function renderDagGrid(container, packId, solved, state) {
  clearNode(container);
  const pack = getGoalPack(packId);

  /** @type {Map<number, GoalNode[]>} */
  const columns = new Map();
  for (const node of pack.nodes) {
    const colArr = columns.get(node.column) ?? [];
    colArr.push(node);
    columns.set(node.column, colArr);
  }

  const numCols = Math.max(...pack.nodes.map((n) => n.column)) + 1;
  const stageTitles = ['Stage 0: Leaf Facts', 'Stage 1: Conditional & Tier-1', 'Stage 2: Tier-2 Derived', 'Stage 3: Target Goal'];

  const selectedId = state.selectedNodeId || pack.nodes[pack.nodes.length - 1].id;
  const selectedNode = pack.nodes.find((n) => n.id === selectedId);
  const selectedDeps = new Set([
    ...(selectedNode?.deps ?? []),
    ...(selectedNode?.when?.factKey ? [selectedNode.when.factKey] : []),
  ]);
  const selectedDependents = new Set(
    pack.nodes
      .filter((n) => (n.deps ?? []).includes(selectedId) || n.when?.factKey === selectedId)
      .map((n) => n.id),
  );

  const grid = el('div', 'dag-columns');
  grid.setAttribute('role', 'region');
  grid.setAttribute('aria-label', `${pack.title} backward-chaining dependency graph`);

  for (let col = 0; col < numCols; col += 1) {
    if (col > 0) {
      const connector = el('div', 'dag-stage-connector');
      connector.setAttribute('aria-hidden', 'true');
      connector.appendChild(createDecorativeArrowSvg());
      grid.appendChild(connector);
    }

    const colNodes = columns.get(col) ?? [];
    const stage = el('section', 'dag-stage');
    const stageHead = el('div', 'dag-stage-head');
    stageHead.appendChild(el('span', '', stageTitles[col] ?? `Stage ${col}`));
    stageHead.appendChild(el('span', '', `${colNodes.length}`));
    stage.appendChild(stageHead);

    const nodesList = el('div', 'dag-stage-nodes');
    for (const node of colNodes) {
      const nodeState = solved.nodeStates[node.id];
      const isInvalidated = state.lastInvalidated.includes(node.id);
      const visualStatus = isInvalidated ? 'invalidated' : (nodeState?.status ?? 'blocked');
      const isSelected = selectedId === node.id;

      let cardClass = `dag-card node-${visualStatus}`;
      if (isSelected) cardClass += ' dag-card-selected';
      else if (selectedDeps.has(node.id)) cardClass += ' dag-card-dep';
      else if (selectedDependents.has(node.id)) cardClass += ' dag-card-dependent';

      const btn = el('button', cardClass);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.setAttribute('aria-label', `${node.id} (${node.kind}, ${visualStatus})`);

      const cardHead = el('div', 'dag-card-head');
      cardHead.appendChild(el('code', 'dag-card-id', node.id));
      cardHead.appendChild(el('span', `badge badge-${visualStatus}`, visualStatus));
      btn.appendChild(cardHead);

      btn.appendChild(el('div', 'dag-card-label', node.label));

      const edgesRow = el('div', 'dag-card-edges');
      if (node.kind === 'leaf') {
        const prov = state.factSources[node.id];
        if (prov) {
          edgesRow.appendChild(el('span', 'dag-edge-chip', `source: ${prov}`));
        }
      } else if (node.deps && node.deps.length > 0) {
        edgesRow.appendChild(el('span', 'dag-edge-chip', `deps: ${node.deps.join(', ')}`));
      }
      if (node.when) {
        edgesRow.appendChild(el('span', 'dag-edge-chip', `when: ${node.when.description}`));
      }
      if (edgesRow.childNodes.length > 0) {
        btn.appendChild(edgesRow);
      }

      btn.addEventListener('click', () => {
        state.selectedNodeId = node.id;
        renderComplexTab();
      });

      nodesList.appendChild(btn);
    }

    stage.appendChild(nodesList);
    grid.appendChild(stage);
  }

  container.appendChild(grid);
}

/**
 * @param {string} packId
 * @param {GoalFrontierResult} solved
 * @param {PackRuntimeState} state
 */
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
  if (node.kind === 'leaf' && state.factSources[node.id]) {
    line1.appendChild(document.createTextNode(' '));
    line1.appendChild(el('span', `badge badge-${state.factSources[node.id]}`, `source: ${state.factSources[node.id]}`));
  }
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
  dom.simpleDestBtn.textContent = `Change Destination: ${String(state.facts.destination || 'Tokyo')} -> ${destNext}`;

  const intlLabel = state.facts.international === true
    ? 'Toggle International -> Domestic'
    : 'Toggle Domestic -> International';
  dom.simpleIntlBtn.textContent = intlLabel;

  renderMetricsStrip(dom.simpleMetrics, packId, solved, state);
  renderFrontierForm(dom.simpleFrontierForm, dom.simpleFrontierCount, packId, solved);
  renderConflictBanner(dom.simpleConflictBanner, packId, state);
  renderSatisfiedFactsGrid(dom.simpleFactsGrid, packId, solved, state);
  renderArtifactsGrid(dom.simpleArtifactsGrid, packId, solved, state);

  clearNode(dom.simpleInvalidationSummary);
  const pinnedKeys = Object.entries(state.factSources)
    .filter(([, src]) => src === 'human')
    .map(([k]) => k);
  const rows = [
    `changedKeys: [${state.lastChangedKeys.join(', ') || 'none'}]`,
    `invalidated derived: [${state.lastInvalidated.join(', ') || 'none'}]`,
    `reused/cached nodes: [${solved.reusedCached.join(', ') || 'none'}]`,
    `inactive conditional: [${solved.inactiveConditional.join(', ') || 'none'}]`,
    `human-pinned leaves: [${pinnedKeys.join(', ') || 'none'}] · active conflicts: ${state.conflicts.length}`,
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
  renderConflictBanner(dom.complexConflictBanner, packId, state);
  renderSatisfiedFactsGrid(dom.complexFactsGrid, packId, solved, state);
  renderDagGrid(dom.complexDagContainer, packId, solved, state);
  renderNodeInspector(packId, solved, state);
  renderArtifactsGrid(dom.complexArtifactsGrid, packId, solved, state);

  dom.complexPullReadyBtn.disabled = solved.readyToPull.length === 0;
}

/**
 * @param {string} packId
 * @param {PackRuntimeState} state
 */
function renderComplexMutationButtons(packId, state) {
  clearNode(dom.complexMutationButtons);

  if (packId === 'book-trip') {
    const destBtn = el(
      'button',
      'btn btn-sm',
      `Change Destination: ${String(state.facts.destination || 'Tokyo')} -> ${state.facts.destination === 'Paris' ? 'Tokyo' : 'Paris'}`,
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
      mutateSingleLeaf('book-trip', 'international', state.facts.international !== true, 'MutationButton', 'human');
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
      mutateSingleLeaf('sev1-postmortem', 'customerDataExposed', state.facts.customerDataExposed !== true, 'MutationButton', 'human');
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
      mutateSingleLeaf('sev1-postmortem', 'detectionDelayMins', next, 'MutationButton', 'human');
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
      mutateSingleLeaf('feature-launch', 'collectsPii', state.facts.collectsPii !== true, 'MutationButton', 'human');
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
      mutateSingleLeaf('feature-launch', 'targetRolloutPct', next, 'MutationButton', 'human');
    });

    dom.complexMutationButtons.appendChild(piiBtn);
    dom.complexMutationButtons.appendChild(pctBtn);
  }
}

/**
 * Renders the live WebMCP JSON Schema derived strictly from `solved.missingLeaves`
 * and updates `navigator.modelContext` status.
 */
function renderWebMcpSchemaView() {
  const packId = appState.activeTab === 'simple' ? 'book-trip' : appState.activeComplexPackId;
  const state = appState.packs[packId];
  const solved = solveGoalFrontier(packId, state.facts, state.cache);
  const toolSchema = compileFrontierWebMcpSchema(packId, solved);

  highlightElement(dom.webmcpSchemaView, JSON.stringify(toolSchema, null, 2), 'json');

  const mc = getModelContextApi();
  const propCount = toolSchema.inputSchema.required.length;
  if (mc && typeof mc.registerTool === 'function') {
    dom.webmcpStatus.textContent = `navigator.modelContext available · exposing ${propCount} missing leaf parameter(s) (${toolSchema.frontierMeta.omittedFieldCount} omitted)`;
  } else {
    dom.webmcpStatus.textContent = `navigator.modelContext: unavailable in this browser · compiled ${propCount} missing leaf parameter(s) (${toolSchema.frontierMeta.omittedFieldCount} omitted vs. static schema)`;
  }
}

/**
 * Registers the current frontier WebMCP tool schema on `navigator.modelContext` when supported.
 */
function syncWebMcpTool() {
  const packId = appState.activeTab === 'simple' ? 'book-trip' : appState.activeComplexPackId;
  const state = appState.packs[packId];
  const solved = solveGoalFrontier(packId, state.facts, state.cache);
  const toolSchema = compileFrontierWebMcpSchema(packId, solved);
  const mc = getModelContextApi();

  if (!mc || typeof mc.registerTool !== 'function') {
    appendTrace(
      'WEBMCP_PREVIEW',
      `navigator.modelContext unavailable; compiled preview schema "${toolSchema.name}" with ${toolSchema.inputSchema.required.length} missing leaf field(s).`,
      toolSchema,
      'warn',
    );
    return;
  }

  try {
    if (appState.registeredWebMcpTool && typeof mc.unregisterTool === 'function') {
      mc.unregisterTool(appState.registeredWebMcpTool);
    }
    mc.registerTool({
      name: toolSchema.name,
      description: toolSchema.description,
      inputSchema: toolSchema.inputSchema,
      execute: async (args) => {
        const nextFacts = { ...state.facts };
        /** @type {string[]} */
        const updatedKeys = [];
        for (const key of toolSchema.inputSchema.required) {
          if (Object.hasOwn(args, key) && isFactPresent(args[key])) {
            nextFacts[key] = args[key];
            state.factSources[key] = 'human';
            updatedKeys.push(key);
          }
        }
        applyFactTransition(packId, nextFacts, updatedKeys, 'WebMCPToolExecute');
        return { updatedKeys, remainingMissingLeaves: solveGoalFrontier(packId, state.facts, state.cache).missingLeaves };
      },
    });
    appState.registeredWebMcpTool = toolSchema.name;
    appendTrace(
      'WEBMCP_REGISTER',
      `Registered "${toolSchema.name}" via navigator.modelContext.registerTool() with ${toolSchema.inputSchema.required.length} parameter(s).`,
      toolSchema,
      'ok',
    );
  } catch (err) {
    appendTrace(
      'WEBMCP_ERROR',
      `registerTool failed (${err instanceof Error ? err.message : String(err)}).`,
      null,
      'err',
    );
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
    factSources: state.factSources,
    conflicts: state.conflicts,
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
  renderWebMcpSchemaView();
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
    state.factSources.pace = state.factSources.pace ?? 'human';
    state.factSources.international = state.factSources.international ?? 'human';
    state.factSources.passportExpiry = state.factSources.passportExpiry ?? 'human';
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
  mutateSingleLeaf('book-trip', 'destination', nextDest, '1-Click Destination Test', 'human');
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
    mutateSingleLeaf('book-trip', 'international', nextBool, '1-Click Conditional Toggle', 'human');
  });

  dom.simplePullBtn.addEventListener('click', () => pullAllReadyNodes('book-trip'));
  dom.simpleNoisyBtn.addEventListener('click', handleNoisyExtractionFalsification);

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

  dom.webmcpSyncBtn.addEventListener('click', syncWebMcpTool);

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
    mutateSingleLeaf('sev1-postmortem', 'customerDataExposed', true, 'Quick Try 3', 'human');
  });
}

async function init() {
  initEmbedBridge();
  for (const codeBlock of document.querySelectorAll('pre.code-view > code')) {
    if (
      codeBlock.id !== 'wire-trace-log' &&
      codeBlock.id !== 'schema-memo-view' &&
      codeBlock.id !== 'webmcp-schema-view' &&
      codeBlock.id !== 'travel-webmcp-view'
    ) {
      highlightElement(codeBlock);
    }
  }
  wireEvents();
  initMeridianTravel({
    appendTrace,
    getLanguageModelApi,
    getModelContextApi,
  });
  await detectBuiltInAi();
  appendTrace(
    'INIT',
    'Initialized Meridian Travel + reactive-goal-ui solver (book-trip [10], sev1-postmortem [14], feature-launch [13]).',
    { travelDefault: 'lisbon-weekend', solverDefaultPack: 'book-trip', initialMissingLeaves: ['pace', 'international'] },
    'ok',
  );
  renderAll();
}

init();
