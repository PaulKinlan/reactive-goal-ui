/**
 * Meridian Travel interactive consumer UI controller.
 * Pure DOM node construction only — zero unsafe HTML string sinks.
 */

import {
  TRAVEL_INTENT_SCHEMAS,
  TRAVEL_PRESETS,
  applyHumanTravelEdit,
  compileTravelWebMcpSchema,
  filterFlights,
  filterHolidays,
  formatTravelChipValue,
  lookupBookingRecord,
  lookupFlightStatus,
  parseTravelUtterance,
  reconcileTravelState,
  solveTravelMissingFields,
} from './travel-engine.js';
import { highlightElement } from './syntax-highlight.js';

/**
 * @typedef {import('./travel-engine.d.ts').TravelIntentId} TravelIntentId
 * @typedef {import('./travel-engine.d.ts').TravelState} TravelState
 */

/**
 * @typedef {{
 *   ready?: boolean;
 *   model?: { id?: string; name?: string };
 *   left?: number;
 *   choose: () => Promise<void>;
 *   chat: {
 *     completions: {
 *       create: (req: Record<string, unknown>) => Promise<{
 *         choices?: Array<{ message?: { content?: string } }>;
 *       }>;
 *     };
 *   };
 * }} PortAuthorityClient
 */

/**
 * @typedef {{
 *   lang: string;
 *   continuous: boolean;
 *   interimResults: boolean;
 *   onstart: (() => void) | null;
 *   onend: (() => void) | null;
 *   onerror: ((ev: { error?: string }) => void) | null;
 *   onresult: ((ev: {
 *     results: ArrayLike<{
 *       isFinal?: boolean;
 *       0?: { transcript?: string };
 *     }>;
 *   }) => void) | null;
 *   start: () => void;
 *   stop: () => void;
 * }} SpeechRecognitionLike
 */

/**
 * @typedef {{
 *   appendTrace: (eventType: string, summary: string, payload?: unknown, level?: 'ok' | 'warn' | 'err') => void;
 *   getLanguageModelApi: () => {
 *     availability?: () => Promise<string>;
 *     create: (options: {
 *       initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
 *     }) => Promise<{ prompt: (input: string) => Promise<string>; destroy?: () => void }>;
 *   } | null;
 *   getModelContextApi: () => {
 *     registerTool?: (tool: {
 *       name: string;
 *       description: string;
 *       inputSchema: Record<string, unknown>;
 *       execute: (args: Record<string, unknown>) => Promise<unknown>;
 *     }) => void;
 *     unregisterTool?: (name: string) => void;
 *   } | null;
 * }} TravelUiDeps
 */

/**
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
 * @param {Node | null} node
 */
function clearNode(node) {
  if (!node) return;
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/**
 * @template {HTMLElement} T
 * @param {string} id
 * @returns {T}
 */
function reqEl(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing Meridian Travel DOM element: #${id}`);
  return /** @type {T} */ (node);
}

/**
 * @returns {boolean}
 */
function isNestedIframe() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * @returns {(new () => SpeechRecognitionLike) | null}
 */
function getSpeechRecognitionCtor() {
  const w = /** @type {{ SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }} */ (
    /** @type {unknown} */ (window)
  );
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Initializes the Meridian Travel consumer UI and binds it to the shared trace & WebMCP hooks.
 * @param {TravelUiDeps} deps
 */
export function initMeridianTravel(deps) {
  const tdom = {
    intentBadge: reqEl('travel-intent-badge'),
    latencyBadge: reqEl('travel-latency-badge'),
    queryInput: /** @type {HTMLInputElement} */ (reqEl('travel-query-input')),
    micBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-mic-btn')),
    micLabel: reqEl('travel-mic-label'),
    parseBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-parse-btn')),
    clearBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-clear-btn')),
    voiceStatus: reqEl('travel-voice-status'),
    presetsRow: reqEl('travel-presets-row'),

    engLocalBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-eng-local')),
    engBuiltinBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-eng-builtin')),
    engPaBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-eng-pa')),
    engOllamaBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-eng-ollama')),
    engineStatus: reqEl('travel-engine-status'),
    paPanel: reqEl('travel-pa-panel'),
    paConnectBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-pa-connect-btn')),
    paStatus: reqEl('travel-pa-status'),
    paIframeNotice: reqEl('travel-pa-iframe-notice'),
    ollamaPanel: reqEl('travel-ollama-panel'),
    ollamaModel: /** @type {HTMLInputElement} */ (reqEl('travel-ollama-model')),
    ollamaRunBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-ollama-run-btn')),
    ollamaStatus: reqEl('travel-ollama-status'),

    conflictBanner: reqEl('travel-conflict-banner'),
    cachePill: reqEl('travel-cache-pill'),
    pillsRow: reqEl('travel-pills-row'),
    missingCard: /** @type {HTMLElement} */ (reqEl('travel-missing-form').parentElement),
    missingHeading: reqEl('travel-missing-heading'),
    missingSubtitle: reqEl('travel-missing-subtitle'),
    missingBadge: reqEl('travel-missing-badge'),
    missingForm: /** @type {HTMLFormElement} */ (reqEl('travel-missing-form')),

    confirmationBanner: reqEl('travel-confirmation-banner'),
    resultsTitle: reqEl('travel-results-title'),
    resultsSubtitle: reqEl('travel-results-subtitle'),
    resultsMeta: reqEl('travel-results-meta'),
    resultsContainer: reqEl('travel-results-container'),
    telemetryLine: reqEl('travel-telemetry-line'),
    openInspectorBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-open-inspector-btn')),
    underHoodDrawer: /** @type {HTMLDetailsElement} */ (reqEl('under-hood-drawer')),

    travelWebMcpSyncBtn: /** @type {HTMLButtonElement} */ (reqEl('travel-webmcp-sync-btn')),
    travelWebMcpStatus: reqEl('travel-webmcp-status'),
    travelWebMcpView: reqEl('travel-webmcp-view'),
  };

  /** @type {{
   *   engine: 'local' | 'builtin' | 'port-authority' | 'ollama';
   *   activePresetId: string | null;
   *   travel: TravelState;
   *   portAuthority: PortAuthorityClient | null;
   *   recognition: SpeechRecognitionLike | null;
   *   isListening: boolean;
   *   cancelGuardChecked: boolean;
   *   registeredTravelTool: string | null;
   *   inputDebounceId: number;
   * }} */
  const uiState = {
    engine: 'local',
    activePresetId: 'lisbon-weekend',
    travel: createInitialTravelState(),
    portAuthority: null,
    recognition: null,
    isListening: false,
    cancelGuardChecked: false,
    registeredTravelTool: null,
    inputDebounceId: 0,
  };

  /**
   * @returns {TravelState}
   */
  function createInitialTravelState() {
    const t0 = performance.now();
    const initialPrompt = TRAVEL_PRESETS[0].prompt;
    const parsed = parseTravelUtterance(initialPrompt, null);
    const ms = Math.max(0.1, performance.now() - t0);
    return reconcileTravelState(null, parsed, initialPrompt, 'Instant Local', ms);
  }

  /**
   * Runs synchronous Instant Local parsing (<10 ms) with provenance & cache reconciliation.
   * @param {string} text
   * @param {{ forceFresh?: boolean; seedFlightBaseline?: boolean; engineLabel?: string }} [opts]
   */
  function runLocalParse(text, opts = {}) {
    const trimmed = text.trim();
    const t0 = performance.now();

    let baseState = opts.forceFresh ? null : uiState.travel;
    if (opts.seedFlightBaseline && (!baseState || baseState.intent !== 'flight-search' || Object.keys(baseState.facts).length === 0)) {
      const seedPrompt = TRAVEL_PRESETS[0].prompt;
      const seedParsed = parseTravelUtterance(seedPrompt, null);
      baseState = reconcileTravelState(null, seedParsed, seedPrompt, 'Instant Local', 0.2);
    }

    if (!trimmed) {
      uiState.travel = {
        intent: 'flight-search',
        queryText: '',
        facts: {},
        factSources: {},
        conflicts: [],
        reusedFromCache: [],
        changedKeys: [],
        addedKeys: [],
        missingFieldIds: solveTravelMissingFields('flight-search', {}).map((f) => f.id),
        engineLabel: 'Instant Local',
        lastParseMs: 0.1,
        revision: uiState.travel.revision + 1,
        selectedOfferId: null,
        actionCompleted: null,
      };
      uiState.cancelGuardChecked = false;
      renderTravel();
      return;
    }

    const parsed = parseTravelUtterance(trimmed, baseState?.intent ?? null);
    const ms = Math.max(0.1, performance.now() - t0);
    const next = reconcileTravelState(baseState, parsed, trimmed, opts.engineLabel ?? 'Instant Local', ms);
    uiState.travel = next;
    if (next.intent !== 'cancel-refund') {
      uiState.cancelGuardChecked = false;
    }

    deps.appendTrace(
      'TRAVEL_PARSE',
      `[${next.engineLabel} ${next.lastParseMs.toFixed(1)}ms] intent=${next.intent} · cached=${next.reusedFromCache.length} · changed=[${next.changedKeys.join(', ') || 'none'}] · missing=[${next.missingFieldIds.join(', ') || 'none'}]`,
      {
        intent: next.intent,
        facts: next.facts,
        reusedFromCache: next.reusedFromCache,
        changedKeys: next.changedKeys,
        addedKeys: next.addedKeys,
        conflicts: next.conflicts,
        missingFieldIds: next.missingFieldIds,
      },
      next.conflicts.length > 0 ? 'warn' : 'ok',
    );

    renderTravel();
  }

  /**
   * Parses an LLM JSON response and reconciles it through the same canonical provenance guard.
   * @param {string} rawText
   * @param {string} llmReply
   * @param {string} engineLabel
   * @param {number} durationMs
   * @returns {boolean}
   */
  function applyLlmJsonExtraction(rawText, llmReply, engineLabel, durationMs) {
    const match = llmReply.match(/\{[\s\S]*\}/);
    if (!match) return false;
    const obj = /** @type {Record<string, unknown>} */ (JSON.parse(match[0]));
    const fallback = parseTravelUtterance(rawText, uiState.travel.intent);

    const validIntents = new Set(['flight-search', 'holiday-package', 'flight-checkin', 'cancel-refund']);
    const rawIntent = typeof obj.intent === 'string' && validIntents.has(obj.intent)
      ? /** @type {TravelIntentId} */ (obj.intent)
      : fallback.intent;

    const extractedObj = (obj.facts && typeof obj.facts === 'object' && !Array.isArray(obj.facts))
      ? /** @type {Record<string, unknown>} */ (obj.facts)
      : obj;

    const mergedExtracted = { ...fallback.extracted };
    for (const [k, v] of Object.entries(extractedObj)) {
      if (k === 'intent' || k === 'isFollowUp') continue;
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        mergedExtracted[k] = v;
      }
    }

    const isFollowUp = typeof obj.isFollowUp === 'boolean' ? obj.isFollowUp : fallback.isFollowUp;
    const next = reconcileTravelState(
      uiState.travel,
      { intent: rawIntent, extracted: mergedExtracted, isFollowUp },
      rawText,
      engineLabel,
      durationMs,
    );
    uiState.travel = next;
    deps.appendTrace(
      'TRAVEL_LLM_PARSE',
      `[${engineLabel} ${durationMs.toFixed(0)}ms] intent=${next.intent} · cached=${next.reusedFromCache.length} · missing=[${next.missingFieldIds.join(', ') || 'none'}]`,
      { intent: next.intent, facts: next.facts, reusedFromCache: next.reusedFromCache, conflicts: next.conflicts },
      next.conflicts.length > 0 ? 'warn' : 'ok',
    );
    renderTravel();
    return true;
  }

  /**
   * Builds a strict JSON extraction system prompt for optional browser LLM backends.
   * @returns {string}
   */
  function buildLlmSystemPrompt() {
    return [
      'Extract travel booking or action fields as JSON only. Return an object with keys:',
      '{"intent":"flight-search"|"holiday-package"|"flight-checkin"|"cancel-refund","isFollowUp":boolean,"facts":{...}}.',
      'Supported facts keys: origin, destination, month, tripLength, nights, maxBudget, directOnly, adults, children, childAge, sportsEquipment, cabinClass, returnFlexibility, boardBasis, flightNumber, surname, seatPreference, bookingRef, bookingType, refundRequested, refundReason.',
      'Omit keys not stated in the user input. Output raw JSON only.',
    ].join(' ');
  }

  /**
   * Executes extraction via the currently selected engine (Instant Local, Built-in AI, Port Authority, or Local Ollama).
   * @param {string} text
   */
  async function runActiveEngineParse(text) {
    const trimmed = text.trim();
    if (!trimmed) {
      runLocalParse('');
      return;
    }

    if (uiState.engine === 'local') {
      runLocalParse(trimmed);
      return;
    }

    const t0 = performance.now();

    if (uiState.engine === 'builtin') {
      const lm = deps.getLanguageModelApi();
      if (!lm) {
        tdom.engineStatus.textContent = 'Chrome Built-in AI unavailable in this browser — fell back to Instant Local Parser.';
        runLocalParse(trimmed, { engineLabel: 'Instant Local (fallback)' });
        return;
      }
      try {
        tdom.engineStatus.textContent = 'Running Chrome Built-in LanguageModel extraction...';
        const session = await lm.create({
          initialPrompts: [{ role: 'system', content: buildLlmSystemPrompt() }],
        });
        const reply = await session.prompt(trimmed);
        if (typeof session.destroy === 'function') session.destroy();
        const ok = applyLlmJsonExtraction(trimmed, String(reply), 'Chrome LanguageModel', performance.now() - t0);
        if (ok) {
          tdom.engineStatus.textContent = `Extracted with Chrome Built-in LanguageModel (${(performance.now() - t0).toFixed(0)} ms).`;
          return;
        }
      } catch (err) {
        tdom.engineStatus.textContent = `Built-in AI failed (${err instanceof Error ? err.message : String(err)}) — used Instant Local fallback.`;
      }
      runLocalParse(trimmed, { engineLabel: 'Instant Local (fallback)' });
      return;
    }

    if (uiState.engine === 'port-authority') {
      if (!uiState.portAuthority?.ready) {
        tdom.engineStatus.textContent = 'Port Authority not connected yet — click Connect above (used Instant Local for now).';
        runLocalParse(trimmed, { engineLabel: 'Instant Local (PA idle)' });
        return;
      }
      try {
        tdom.engineStatus.textContent = 'Extracting via Port Authority AI Router...';
        const res = await uiState.portAuthority.chat.completions.create({
          messages: [
            { role: 'system', content: buildLlmSystemPrompt() },
            { role: 'user', content: trimmed },
          ],
          temperature: 0,
          max_tokens: 300,
        });
        const content = res?.choices?.[0]?.message?.content ?? '';
        const modelName = uiState.portAuthority.model?.name || uiState.portAuthority.model?.id || 'Port Authority';
        const ok = applyLlmJsonExtraction(trimmed, content, `Port Authority (${modelName})`, performance.now() - t0);
        if (ok) {
          tdom.engineStatus.textContent = `Extracted via Port Authority (${modelName}) in ${(performance.now() - t0).toFixed(0)} ms.`;
          return;
        }
      } catch (err) {
        tdom.engineStatus.textContent = `Port Authority error (${err instanceof Error ? err.message : String(err)}) — used Instant Local fallback.`;
      }
      runLocalParse(trimmed, { engineLabel: 'Instant Local (fallback)' });
      return;
    }

    if (uiState.engine === 'ollama') {
      const model = tdom.ollamaModel.value.trim() || 'qwen2.5:7b';
      try {
        tdom.ollamaStatus.textContent = `Calling http://localhost:11434/v1/chat/completions (${model})...`;
        const res = await fetch('http://localhost:11434/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            temperature: 0,
            messages: [
              { role: 'system', content: buildLlmSystemPrompt() },
              { role: 'user', content: trimmed },
            ],
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = /** @type {{ choices?: Array<{ message?: { content?: string } }> }} */ (await res.json());
        const content = data?.choices?.[0]?.message?.content ?? '';
        const ok = applyLlmJsonExtraction(trimmed, content, `Ollama (${model})`, performance.now() - t0);
        if (ok) {
          tdom.ollamaStatus.textContent = `Extracted with local Ollama (${model}) in ${(performance.now() - t0).toFixed(0)} ms.`;
          tdom.engineStatus.textContent = `Local Ollama (${model}) ready.`;
          return;
        }
      } catch (err) {
        tdom.ollamaStatus.textContent = `Ollama unreachable (${err instanceof Error ? err.message : String(err)}) — fell back to Instant Local Parser.`;
        tdom.engineStatus.textContent = 'Local Ollama unreachable — using Instant Local Parser fallback.';
      }
      runLocalParse(trimmed, { engineLabel: 'Instant Local (Ollama fallback)' });
    }
  }

  /**
   * Switches active travel parser engine.
   * @param {'local' | 'builtin' | 'port-authority' | 'ollama'} nextEngine
   */
  async function setTravelEngine(nextEngine) {
    uiState.engine = nextEngine;
    const buttons = [
      [tdom.engLocalBtn, nextEngine === 'local'],
      [tdom.engBuiltinBtn, nextEngine === 'builtin'],
      [tdom.engPaBtn, nextEngine === 'port-authority'],
      [tdom.engOllamaBtn, nextEngine === 'ollama'],
    ];
    for (const [btn, active] of buttons) {
      const b = /** @type {HTMLButtonElement} */ (btn);
      b.classList.toggle('btn-active', Boolean(active));
      b.setAttribute('aria-pressed', String(Boolean(active)));
    }

    tdom.paPanel.hidden = nextEngine !== 'port-authority';
    tdom.ollamaPanel.hidden = nextEngine !== 'ollama';

    if (nextEngine === 'local') {
      tdom.engineStatus.textContent = 'Instant deterministic canonical parser (<10 ms live-as-you-type).';
    } else if (nextEngine === 'builtin') {
      const lm = deps.getLanguageModelApi();
      if (!lm) {
        tdom.engineStatus.textContent = 'globalThis.LanguageModel not present in this browser; falls back to Instant Local Parser.';
      } else {
        try {
          const avail = typeof lm.availability === 'function' ? await lm.availability() : 'available';
          tdom.engineStatus.textContent = `Chrome Built-in LanguageModel detected (availability: ${String(avail)}). Click Search to extract.`;
        } catch {
          tdom.engineStatus.textContent = 'Chrome Built-in LanguageModel detected. Click Search to extract.';
        }
      }
    } else if (nextEngine === 'port-authority') {
      if (isNestedIframe()) {
        tdom.paIframeNotice.hidden = false;
        tdom.paStatus.textContent = 'Refused inside nested iframe (open full screen).';
      } else {
        tdom.paIframeNotice.hidden = true;
      }
      tdom.engineStatus.textContent = 'Port Authority AI Router (https://llmchannel.dev/router.js) — lazy-loaded on Connect.';
    } else if (nextEngine === 'ollama') {
      tdom.engineStatus.textContent = 'Local Ollama (http://localhost:11434) — click Extract with Ollama or Search.';
    }
  }

  /**
   * Lazy-loads https://llmchannel.dev/router.js only when explicitly requested outside a nested iframe.
   */
  async function connectPortAuthority() {
    if (isNestedIframe()) {
      tdom.paIframeNotice.hidden = false;
      tdom.paStatus.textContent = 'Refused in nested iframe — open full screen to connect.';
      deps.appendTrace('PORT_AUTHORITY', 'Blocked Port Authority connect inside nested iframe; showed full-screen notice.', null, 'warn');
      return;
    }

    try {
      tdom.paStatus.textContent = 'Loading https://llmchannel.dev/router.js...';
      const routerUrl = 'https://llmchannel.dev/router.js';
      const mod = /** @type {{ connect: () => Promise<PortAuthorityClient> }} */ (await import(/* @vite-ignore */ routerUrl));
      if (!uiState.portAuthority) {
        uiState.portAuthority = await mod.connect();
      }
      await uiState.portAuthority.choose();
      if (!uiState.portAuthority.ready) {
        tdom.paStatus.textContent = 'Model selection cancelled.';
        return;
      }
      const label = uiState.portAuthority.model?.name || uiState.portAuthority.model?.id || 'Connected';
      tdom.paStatus.textContent = `Connected: ${label}`;
      tdom.engineStatus.textContent = `Port Authority connected (${label}). Click Search to extract.`;
      deps.appendTrace('PORT_AUTHORITY', `Connected Port Authority AI Router (${label}).`, { model: label }, 'ok');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      tdom.paStatus.textContent = `Connection failed: ${msg}`;
      deps.appendTrace('PORT_AUTHORITY_ERR', `Port Authority connection failed: ${msg}`, null, 'err');
    }
  }

  /**
   * Toggles Web Speech API live microphone dictation with graceful fallback.
   */
  function toggleVoiceRecognition() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      tdom.voiceStatus.textContent = 'Web Speech API (SpeechRecognition) is unavailable in this browser. Type directly or click one of the 5 presets below.';
      deps.appendTrace('VOICE_UNAVAILABLE', 'SpeechRecognition API not supported in this browser.', null, 'warn');
      return;
    }

    if (uiState.isListening && uiState.recognition) {
      uiState.recognition.stop();
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = 'en-GB';
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        uiState.isListening = true;
        tdom.micBtn.classList.add('is-listening');
        tdom.micBtn.setAttribute('aria-pressed', 'true');
        tdom.micLabel.textContent = 'Listening...';
        tdom.voiceStatus.classList.add('is-listening');
        tdom.voiceStatus.textContent = 'Listening via microphone... Speak a destination, budget, check-in, or cancellation.';
      };

      recognition.onresult = (ev) => {
        let transcript = '';
        for (let i = 0; i < ev.results.length; i += 1) {
          const item = ev.results[i];
          if (item && item[0]?.transcript) {
            transcript += item[0].transcript;
          }
        }
        const cleaned = transcript.trim();
        if (cleaned) {
          tdom.queryInput.value = cleaned;
          uiState.activePresetId = null;
          runLocalParse(cleaned, { engineLabel: 'Voice + Instant Local' });
        }
      };

      recognition.onerror = (ev) => {
        const errCode = ev?.error || 'unknown';
        tdom.voiceStatus.classList.remove('is-listening');
        tdom.voiceStatus.textContent = `Voice capture ended (${errCode}). Type directly or choose a preset below.`;
        deps.appendTrace('VOICE_ERROR', `SpeechRecognition error: ${errCode}`, { error: errCode }, 'warn');
      };

      recognition.onend = () => {
        uiState.isListening = false;
        tdom.micBtn.classList.remove('is-listening');
        tdom.micBtn.setAttribute('aria-pressed', 'false');
        tdom.micLabel.textContent = 'Voice';
        tdom.voiceStatus.classList.remove('is-listening');
        if (tdom.voiceStatus.textContent?.startsWith('Listening')) {
          tdom.voiceStatus.textContent = 'Voice transcript applied live. Edit text or adjust any chip to pin it.';
        }
      };

      uiState.recognition = recognition;
      recognition.start();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      tdom.voiceStatus.textContent = `Microphone could not start (${msg}). Type directly or click a preset.`;
    }
  }

  /**
   * Applies a preset button cleanly.
   * @param {string} presetId
   */
  function activatePreset(presetId) {
    const preset = TRAVEL_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    uiState.activePresetId = preset.id;
    tdom.queryInput.value = preset.prompt;
    uiState.cancelGuardChecked = false;

    if (preset.mode === 'followup') {
      runLocalParse(preset.prompt, { forceFresh: false, seedFlightBaseline: true });
    } else {
      runLocalParse(preset.prompt, { forceFresh: true });
    }
  }

  /**
   * Cycles or toggles a filter chip value on click, marking it as human-pinned.
   * @param {string} fieldId
   */
  function adjustChipHuman(fieldId) {
    const t = uiState.travel;
    const schema = TRAVEL_INTENT_SCHEMAS[t.intent];
    const def = schema.fields.find((f) => f.id === fieldId);
    if (!def) return;

    const current = t.facts[fieldId];
    /** @type {unknown} */
    let nextVal = current;

    if (def.inputType === 'boolean') {
      nextVal = !(current === true);
    } else if (def.cycleValues && def.cycleValues.length > 0) {
      const idx = def.cycleValues.indexOf(String(current));
      nextVal = def.cycleValues[(idx + 1) % def.cycleValues.length];
    } else if (def.options && def.options.length > 0) {
      const idx = def.options.indexOf(String(current));
      nextVal = def.options[(idx + 1) % def.options.length];
    } else {
      // Pin current value in place
      nextVal = current;
    }

    uiState.travel = applyHumanTravelEdit(t, fieldId, nextVal);
    deps.appendTrace(
      'TRAVEL_PIN',
      `Human edited ${fieldId} -> "${String(nextVal)}" (Pinned against future prose re-extraction).`,
      { intent: uiState.travel.intent, key: fieldId, value: nextVal, provenance: 'human' },
      'ok',
    );
    renderTravel();
  }

  /**
   * Removes a chip from the active filter set.
   * @param {string} fieldId
   */
  function removeChip(fieldId) {
    uiState.travel = applyHumanTravelEdit(uiState.travel, fieldId, undefined);
    deps.appendTrace(
      'TRAVEL_CLEAR_CHIP',
      `Removed filter chip "${fieldId}" -> missing=[${uiState.travel.missingFieldIds.join(', ') || 'none'}]`,
      { intent: uiState.travel.intent, clearedKey: fieldId },
      'warn',
    );
    renderTravel();
  }

  function renderPresets() {
    clearNode(tdom.presetsRow);
    for (const preset of TRAVEL_PRESETS) {
      const btn = el('button', uiState.activePresetId === preset.id ? 'preset-btn is-active' : 'preset-btn');
      btn.type = 'button';
      btn.dataset.presetId = preset.id;
      btn.appendChild(el('span', 'preset-btn-title', preset.label));
      btn.appendChild(el('span', 'preset-btn-sub', preset.subtitle));
      btn.addEventListener('click', () => activatePreset(preset.id));
      tdom.presetsRow.appendChild(btn);
    }
  }

  function renderTravelConflicts() {
    clearNode(tdom.conflictBanner);
    const conflicts = uiState.travel.conflicts;
    if (conflicts.length === 0) {
      tdom.conflictBanner.hidden = true;
      return;
    }
    tdom.conflictBanner.hidden = false;

    for (const conflict of conflicts) {
      const item = el('div', 'conflict-item');
      item.appendChild(
        el(
          'div',
          'conflict-title',
          `Pinned filter protected: kept your manual "${formatTravelChipValue(uiState.travel.intent, conflict.key, conflict.humanValue)}"`,
        ),
      );
      item.appendChild(
        el(
          'p',
          'conflict-detail',
          `New text extracted "${formatTravelChipValue(uiState.travel.intent, conflict.key, conflict.extractedValue)}", but your Pinned DOM edit was preserved with 0 silent overwrites.`,
        ),
      );

      const actions = el('div', 'button-row');
      const keepBtn = el('button', 'btn btn-sm btn-primary', `Keep Pinned (${String(conflict.humanValue)})`);
      keepBtn.type = 'button';
      keepBtn.addEventListener('click', () => {
        uiState.travel = {
          ...uiState.travel,
          conflicts: uiState.travel.conflicts.filter((c) => c.key !== conflict.key),
        };
        renderTravel();
      });

      const useBtn = el('button', 'btn btn-sm', `Use Text (${String(conflict.extractedValue)})`);
      useBtn.type = 'button';
      useBtn.addEventListener('click', () => {
        const next = applyHumanTravelEdit(uiState.travel, conflict.key, conflict.extractedValue);
        next.factSources[conflict.key] = 'extracted';
        uiState.travel = next;
        renderTravel();
      });

      actions.appendChild(keepBtn);
      actions.appendChild(useBtn);
      item.appendChild(actions);
      tdom.conflictBanner.appendChild(item);
    }
  }

  function renderTravelPills() {
    clearNode(tdom.pillsRow);
    const t = uiState.travel;
    const schema = TRAVEL_INTENT_SCHEMAS[t.intent];
    const activeKeys = schema.fields.map((f) => f.id).filter((id) => Object.hasOwn(t.facts, id));

    const cachedCount = activeKeys.filter((k) => t.reusedFromCache.includes(k)).length;
    tdom.cachePill.textContent = cachedCount > 0 ? `${cachedCount} kept from cache` : `${activeKeys.length} active`;

    if (activeKeys.length === 0) {
      tdom.pillsRow.appendChild(el('span', 'field-help', 'No active filters yet — type a destination, holiday, check-in, or cancellation above.'));
      return;
    }

    for (const key of activeKeys) {
      const val = t.facts[key];
      const isPinned = t.factSources[key] === 'human';
      const isCached = t.reusedFromCache.includes(key) && !t.changedKeys.includes(key) && !t.addedKeys.includes(key);
      const isUpdated = t.changedKeys.includes(key) || t.addedKeys.includes(key);

      let cls = 'travel-pill';
      if (isPinned) cls += ' travel-pill-pinned';
      else if (isCached) cls += ' travel-pill-cached';
      else if (isUpdated && t.revision > 1) cls += ' travel-pill-updated';

      const pill = el('div', cls);
      const editBtn = el('button', 'travel-pill-edit', formatTravelChipValue(t.intent, key, val));
      editBtn.type = 'button';
      editBtn.title = 'Click to adjust value and pin against prose re-extraction';
      editBtn.addEventListener('click', () => adjustChipHuman(key));
      pill.appendChild(editBtn);

      if (isPinned) {
        pill.appendChild(el('span', 'travel-pill-tag travel-pill-tag-pinned', 'Pinned'));
      } else if (isCached) {
        pill.appendChild(el('span', 'travel-pill-tag travel-pill-tag-cached', 'Kept from cache'));
      } else if (isUpdated && t.revision > 1) {
        pill.appendChild(el('span', 'travel-pill-tag travel-pill-tag-updated', t.addedKeys.includes(key) ? 'Added' : 'Updated'));
      }

      const removeBtn = el('button', 'travel-pill-remove', '×');
      removeBtn.type = 'button';
      removeBtn.setAttribute('aria-label', `Remove ${key} filter`);
      removeBtn.addEventListener('click', () => removeChip(key));
      pill.appendChild(removeBtn);

      tdom.pillsRow.appendChild(pill);
    }
  }

  function renderStillNeededForm() {
    clearNode(tdom.missingForm);
    const t = uiState.travel;
    const missing = solveTravelMissingFields(t.intent, t.facts);
    const schema = TRAVEL_INTENT_SCHEMAS[t.intent];
    const totalFields = schema.fields.length;
    const satisfiedCount = Object.keys(t.facts).length;

    tdom.missingCard.classList.toggle('has-missing', missing.length > 0);
    tdom.missingCard.classList.toggle('all-complete', missing.length === 0);

    tdom.missingHeading.textContent = missing.length > 0 ? `Still needed (${missing.length})` : 'All required inputs supplied';
    tdom.missingSubtitle.textContent = missing.length > 0
      ? `${satisfiedCount} filter(s) already extracted from text (${totalFields - missing.length} controls omitted).`
      : '0 missing fields — ready to book or confirm below.';
    tdom.missingBadge.textContent = `${missing.length} missing`;
    tdom.missingBadge.className = missing.length > 0 ? 'badge badge-missing' : 'badge badge-satisfied';

    if (missing.length === 0) {
      tdom.missingForm.appendChild(
        el('div', 'frontier-empty', 'Every required field for this goal is satisfied. Click any chip on the left to adjust and pin.'),
      );
      return;
    }

    for (const field of missing) {
      const wrap = el('div', 'travel-missing-field');
      const inputId = `travel-missing-${t.intent}-${field.id}`;

      const label = el('label', 'field-label', field.label);
      label.setAttribute('for', inputId);
      wrap.appendChild(label);

      if (field.conditionalLabel) {
        wrap.appendChild(el('span', 'badge badge-ready', field.conditionalLabel));
      }

      if (field.inputType === 'select' && field.options) {
        const select = el('select');
        select.id = inputId;
        const placeholderOpt = el('option', '', `Choose ${field.label.toLowerCase()}...`);
        placeholderOpt.value = '';
        select.appendChild(placeholderOpt);
        for (const opt of field.options) {
          const optionEl = el('option', '', opt);
          optionEl.value = opt;
          select.appendChild(optionEl);
        }
        select.addEventListener('change', () => {
          if (select.value) {
            uiState.travel = applyHumanTravelEdit(uiState.travel, field.id, select.value);
            deps.appendTrace('TRAVEL_MISSING_FILL', `Supplied missing "${field.id}" = "${select.value}" (Pinned).`, { field: field.id, value: select.value }, 'ok');
            renderTravel();
          }
        });
        wrap.appendChild(select);
      } else {
        const row = el('div', 'button-row');
        const input = el('input');
        input.type = 'text';
        input.id = inputId;
        input.placeholder = field.placeholder || `Enter ${field.label.toLowerCase()}...`;
        if (t.intent === 'flight-checkin' && field.id === 'bookingRef') {
          input.maxLength = 6;
        }
        const applyBtn = el('button', 'btn btn-sm btn-primary', 'Apply');
        applyBtn.type = 'button';

        const commit = () => {
          const val = input.value.trim();
          if (!val) return;
          uiState.travel = applyHumanTravelEdit(uiState.travel, field.id, val);
          deps.appendTrace('TRAVEL_MISSING_FILL', `Supplied missing "${field.id}" = "${val}" (Pinned).`, { field: field.id, value: val }, 'ok');
          renderTravel();
        };
        applyBtn.addEventListener('click', commit);
        input.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commit();
          }
        });
        row.appendChild(input);
        row.appendChild(applyBtn);

        if (t.intent === 'flight-checkin' && field.id === 'bookingRef') {
          const sampleBtn = el('button', 'btn btn-sm', 'Use X7K9M2');
          sampleBtn.type = 'button';
          sampleBtn.addEventListener('click', () => {
            uiState.travel = applyHumanTravelEdit(uiState.travel, 'bookingRef', 'X7K9M2');
            deps.appendTrace('TRAVEL_MISSING_FILL', 'Supplied sample 6-char bookingRef "X7K9M2" (Pinned).', { field: 'bookingRef', value: 'X7K9M2' }, 'ok');
            renderTravel();
          });
          row.appendChild(sampleBtn);
        }

        wrap.appendChild(row);
      }

      wrap.appendChild(el('span', 'field-help', field.helpText));
      tdom.missingForm.appendChild(wrap);
    }
  }

  function renderConfirmationBanner() {
    clearNode(tdom.confirmationBanner);
    const done = uiState.travel.actionCompleted;
    if (!done) {
      tdom.confirmationBanner.hidden = true;
      return;
    }
    tdom.confirmationBanner.hidden = false;
    const textWrap = el('div');
    textWrap.appendChild(el('p', 'travel-confirmation-title', done.title));
    textWrap.appendChild(el('p', 'travel-confirmation-detail', done.detail));
    tdom.confirmationBanner.appendChild(textWrap);

    const right = el('div', 'button-row');
    right.appendChild(el('span', 'badge badge-satisfied', done.code));
    const dismissBtn = el('button', 'btn btn-sm', 'Dismiss');
    dismissBtn.type = 'button';
    dismissBtn.addEventListener('click', () => {
      uiState.travel = { ...uiState.travel, actionCompleted: null };
      renderConfirmationBanner();
    });
    right.appendChild(dismissBtn);
    tdom.confirmationBanner.appendChild(right);
  }

  function renderTravelResults() {
    clearNode(tdom.resultsContainer);
    clearNode(tdom.resultsMeta);

    const t = uiState.travel;

    if (t.intent === 'flight-search') {
      const flights = filterFlights(t.facts);
      const adults = Math.max(1, Number.parseInt(String(t.facts.adults ?? '1'), 10) || 1);
      const sports = typeof t.facts.sportsEquipment === 'string' ? t.facts.sportsEquipment : '';
      const originLabel = String(t.facts.origin ?? 'Any origin');
      const destLabel = String(t.facts.destination ?? 'Any destination');

      tdom.resultsTitle.textContent = `${flights.length} Matching Flight${flights.length === 1 ? '' : 's'} (${originLabel} -> ${destLabel})`;
      tdom.resultsSubtitle.textContent = [
        t.facts.month ? String(t.facts.month) : 'Flexible month',
        t.facts.tripLength ? String(t.facts.tripLength) : null,
        `${adults} ${adults === 1 ? 'adult' : 'adults'}`,
        t.facts.directOnly === true ? 'Direct only' : 'Direct & 1-stop',
        t.facts.maxBudget ? `Under £${Number(t.facts.maxBudget).toLocaleString('en-GB')}` : 'Any budget',
        sports ? `Includes ${sports}` : null,
      ].filter(Boolean).join(' · ');

      if (t.facts.cabinClass) {
        tdom.resultsMeta.appendChild(el('span', 'badge badge-ready', `Cabin: ${String(t.facts.cabinClass)}`));
      }
      if (sports) {
        tdom.resultsMeta.appendChild(el('span', 'badge badge-cached', `Conditional fee: ${sports}`));
      }

      if (flights.length === 0) {
        const empty = el('div', 'travel-empty-state');
        empty.appendChild(el('div', '', 'No flights match this combination of route, stops, and budget.'));
        const relaxBtn = el('button', 'btn btn-sm btn-primary', 'Raise budget or allow 1 stop');
        relaxBtn.type = 'button';
        relaxBtn.addEventListener('click', () => {
          let updated = applyHumanTravelEdit(uiState.travel, 'maxBudget', '750');
          updated = applyHumanTravelEdit(updated, 'directOnly', false);
          uiState.travel = updated;
          renderTravel();
        });
        empty.appendChild(relaxBtn);
        tdom.resultsContainer.appendChild(empty);
        return;
      }

      const grid = el('div', 'travel-cards-grid');
      for (const fl of flights) {
        const isSelected = t.selectedOfferId === fl.id;
        const card = el('article', isSelected ? 'offer-card is-selected' : 'offer-card');

        const top = el('div', 'offer-top');
        const airWrap = el('div');
        airWrap.appendChild(el('div', 'offer-airline', fl.airline));
        airWrap.appendChild(el('div', 'offer-code', `${fl.flightCode} · ${fl.originCity} -> ${fl.destinationCity}`));
        top.appendChild(airWrap);
        top.appendChild(el('span', fl.stops === 0 ? 'badge badge-satisfied' : 'badge badge-missing', fl.stopLabel));
        card.appendChild(top);

        const routeRow = el('div', 'offer-route-row');
        const dep = el('div');
        dep.appendChild(el('div', 'offer-time', fl.departTime));
        dep.appendChild(el('div', 'offer-airport', fl.origin));
        const dur = el('div', 'offer-duration');
        dur.appendChild(el('div', '', fl.duration));
        dur.appendChild(el('div', '', `${fl.origin} -> ${fl.destination}`));
        const arr = el('div');
        arr.appendChild(el('div', 'offer-time', fl.arriveTime));
        arr.appendChild(el('div', 'offer-airport', fl.destination));
        routeRow.appendChild(dep);
        routeRow.appendChild(dur);
        routeRow.appendChild(arr);
        card.appendChild(routeRow);

        const meta = el('div', 'offer-meta-list');
        meta.appendChild(el('span', 'badge', fl.baggageNote));
        if (sports) {
          meta.appendChild(el('span', 'badge badge-ready', `${sports} hold +£${fl.sportsAppliedGbp}`));
        }
        card.appendChild(meta);

        const bottom = el('div', 'offer-bottom');
        const priceWrap = el('div');
        priceWrap.appendChild(el('div', 'offer-price', `£${fl.computedTotalGbp.toLocaleString('en-GB')}`));
        priceWrap.appendChild(
          el(
            'div',
            'offer-price-note',
            adults > 1 || sports
              ? `£${fl.perAdultGbp} × ${adults}${sports ? ` + £${fl.sportsAppliedGbp} ${sports.toLowerCase()}` : ''} total`
              : `${String(t.facts.cabinClass ?? 'Economy')} return · ${String(t.facts.returnFlexibility ?? 'Fixed dates')}`,
          ),
        );
        bottom.appendChild(priceWrap);

        const selectBtn = el('button', isSelected ? 'btn btn-teal btn-sm' : 'btn btn-primary btn-sm', isSelected ? 'Selected' : 'Select');
        selectBtn.type = 'button';
        selectBtn.addEventListener('click', () => {
          uiState.travel = {
            ...uiState.travel,
            selectedOfferId: fl.id,
            actionCompleted: {
              title: `Flight Selected: ${fl.airline} ${fl.flightCode} (${fl.origin} -> ${fl.destination})`,
              detail: `${fl.departTime}–${fl.arriveTime} (${fl.stopLabel}) · ${adults} ${adults === 1 ? 'adult' : 'adults'}${sports ? ` + ${sports}` : ''} · Total £${fl.computedTotalGbp.toLocaleString('en-GB')}`,
              code: `HOLD-${fl.flightCode}`,
            },
          };
          deps.appendTrace('TRAVEL_SELECT_FLIGHT', `Selected ${fl.flightCode} (${fl.origin}->${fl.destination}) £${fl.computedTotalGbp}`, fl, 'ok');
          renderTravel();
        });
        bottom.appendChild(selectBtn);
        card.appendChild(bottom);
        grid.appendChild(card);
      }

      tdom.resultsContainer.appendChild(grid);
      return;
    }

    if (t.intent === 'holiday-package') {
      const packages = filterHolidays(t.facts);
      tdom.resultsTitle.textContent = `${packages.length} Matching Holiday Package${packages.length === 1 ? '' : 's'}`;
      tdom.resultsSubtitle.textContent = [
        t.facts.destination ? String(t.facts.destination) : 'Mediterranean',
        t.facts.nights ? String(t.facts.nights) : '7 nights',
        t.facts.month ? String(t.facts.month) : 'Summer',
        t.facts.boardBasis ? String(t.facts.boardBasis) : 'All board types',
        t.facts.maxBudget ? `Under £${Number(t.facts.maxBudget).toLocaleString('en-GB')}` : null,
      ].filter(Boolean).join(' · ');

      if (t.facts.childAge) {
        tdom.resultsMeta.appendChild(el('span', 'badge badge-satisfied', `Child age confirmed: ${String(t.facts.childAge)}`));
      } else if (Number(t.facts.children ?? 0) > 0) {
        tdom.resultsMeta.appendChild(el('span', 'badge badge-missing', 'Child age needed for final seat price'));
      }

      if (packages.length === 0) {
        const empty = el('div', 'travel-empty-state');
        empty.appendChild(el('div', '', 'No holiday packages match this budget and board basis.'));
        const relaxBtn = el('button', 'btn btn-sm btn-primary', 'Increase budget to £2,800');
        relaxBtn.type = 'button';
        relaxBtn.addEventListener('click', () => {
          uiState.travel = applyHumanTravelEdit(uiState.travel, 'maxBudget', '2800');
          renderTravel();
        });
        empty.appendChild(relaxBtn);
        tdom.resultsContainer.appendChild(empty);
        return;
      }

      const grid = el('div', 'travel-cards-grid');
      for (const pkg of packages) {
        const isSelected = t.selectedOfferId === pkg.id;
        const card = el('article', isSelected ? 'offer-card is-selected' : 'offer-card');

        const top = el('div', 'offer-top');
        const nameWrap = el('div');
        nameWrap.appendChild(el('div', 'offer-airline', `${pkg.resortName} (${pkg.stars}★)`));
        nameWrap.appendChild(el('div', 'offer-code', `${pkg.location} · ${pkg.nights} nights`));
        top.appendChild(nameWrap);
        top.appendChild(el('span', 'badge badge-satisfied', pkg.boardBasis));
        card.appendChild(top);

        card.appendChild(el('div', 'offer-route-row', pkg.route));

        const list = el('ul', 'offer-highlights');
        for (const h of pkg.highlights) {
          list.appendChild(el('li', '', h));
        }
        card.appendChild(list);

        const bottom = el('div', 'offer-bottom');
        const priceWrap = el('div');
        priceWrap.appendChild(el('div', 'offer-price', `£${pkg.totalPriceGbp.toLocaleString('en-GB')}`));
        priceWrap.appendChild(
          el(
            'div',
            'offer-price-note',
            `Total for ${String(t.facts.adults ?? '2')} adults${Number(t.facts.children ?? 0) > 0 ? ` + ${String(t.facts.children)} child` : ''} · flights + hotel`,
          ),
        );
        bottom.appendChild(priceWrap);

        const selectBtn = el('button', isSelected ? 'btn btn-teal btn-sm' : 'btn btn-primary btn-sm', isSelected ? 'Selected' : 'Select holiday');
        selectBtn.type = 'button';
        selectBtn.addEventListener('click', () => {
          uiState.travel = {
            ...uiState.travel,
            selectedOfferId: pkg.id,
            actionCompleted: {
              title: `Holiday Package Held: ${pkg.resortName} (${pkg.location})`,
              detail: `${pkg.boardBasis} · ${pkg.nights} nights · ${pkg.route} · Total £${pkg.totalPriceGbp.toLocaleString('en-GB')}${t.facts.childAge ? ` · Child age: ${String(t.facts.childAge)}` : ''}`,
              code: `ATOL-${pkg.id.toUpperCase()}`,
            },
          };
          deps.appendTrace('TRAVEL_SELECT_HOLIDAY', `Selected ${pkg.resortName} £${pkg.totalPriceGbp}`, pkg, 'ok');
          renderTravel();
        });
        bottom.appendChild(selectBtn);
        card.appendChild(bottom);
        grid.appendChild(card);
      }

      tdom.resultsContainer.appendChild(grid);
      return;
    }

    if (t.intent === 'flight-checkin') {
      const flightStatus = lookupFlightStatus(String(t.facts.flightNumber ?? 'BA452'));
      const bookingRef = typeof t.facts.bookingRef === 'string' ? t.facts.bookingRef : '';
      const refValid = /^[A-Z0-9]{6}$/.test(bookingRef);
      const seatPref = String(t.facts.seatPreference ?? 'Window');
      const surname = String(t.facts.surname ?? 'Passenger');

      tdom.resultsTitle.textContent = `Online Check-In · ${flightStatus.flightNumber}`;
      tdom.resultsSubtitle.textContent = `${flightStatus.airline} · ${flightStatus.originTerminal} -> ${flightStatus.destinationTerminal}`;
      tdom.resultsMeta.appendChild(el('span', 'badge badge-ready', flightStatus.checkinStatus));

      const card = el('article', 'action-card');
      const kvGrid = el('div', 'action-summary-grid');
      const pairs = [
        ['Flight', `${flightStatus.flightNumber} (${flightStatus.airline})`],
        ['Route & Departure', `${flightStatus.origin} -> ${flightStatus.destination} · ${flightStatus.departTime}`],
        ['Passenger Surname', surname],
        ['Seat Preference', `${seatPref} (${seatPref === 'Window' ? 'Seat 14A' : seatPref === 'Aisle' ? 'Seat 14C' : 'Seat 12B'})`],
        ['Booking Reference (6 chars)', refValid ? bookingRef : 'Missing — enter in "Still needed"'],
      ];
      for (const [k, v] of pairs) {
        const kv = el('div', 'action-kv');
        kv.appendChild(el('span', 'action-kv-label', k));
        kv.appendChild(el('span', 'action-kv-val', v));
        kvGrid.appendChild(kv);
      }
      card.appendChild(kvGrid);

      const actionRow = el('div', 'button-row');
      const checkinBtn = el('button', 'btn btn-primary', refValid ? 'Complete Online Check-In' : 'Enter 6-Character Booking Ref to Unlock Check-In');
      checkinBtn.type = 'button';
      checkinBtn.disabled = !refValid;
      checkinBtn.addEventListener('click', () => {
        const seatCode = seatPref === 'Window' ? '14A' : seatPref === 'Aisle' ? '14C' : '12B';
        uiState.travel = {
          ...uiState.travel,
          actionCompleted: {
            title: `Checked In: ${flightStatus.flightNumber} · ${surname}`,
            detail: `Booking ${bookingRef} · Seat ${seatCode} (${seatPref}) · Boarding ${flightStatus.boardingTime} at ${flightStatus.gateHint} (${flightStatus.originTerminal}).`,
            code: `BP-${bookingRef}`,
          },
        };
        deps.appendTrace('TRAVEL_CHECKIN_COMPLETE', `Completed check-in for ${flightStatus.flightNumber} (${surname}, ${bookingRef}, seat ${seatCode}).`, { flightNumber: flightStatus.flightNumber, surname, bookingRef, seatCode }, 'ok');
        renderTravel();
      });
      actionRow.appendChild(checkinBtn);
      card.appendChild(actionRow);

      tdom.resultsContainer.appendChild(card);
      return;
    }

    // Guarded Cancel & Refund Action Card (NEVER auto-submits!)
    const booking = lookupBookingRecord(String(t.facts.bookingRef ?? 'REF-8821'));
    tdom.resultsTitle.textContent = `Cancel & Refund Confirmation · ${booking.bookingRef}`;
    tdom.resultsSubtitle.textContent = `${booking.propertyTitle} · ${booking.dates}`;
    tdom.resultsMeta.appendChild(el('span', 'badge badge-invalidated', 'Explicit confirmation required'));

    const card = el('article', 'action-card action-card-danger');
    const kvGrid = el('div', 'action-summary-grid');
    const pairs = [
      ['Booking Reference', booking.bookingRef],
      ['Reservation', booking.propertyTitle],
      ['Stay & Room', `${booking.dates} · ${booking.roomSummary}`],
      ['Amount Paid', `£${booking.amountPaidGbp.toFixed(2)} (${booking.paymentMethod})`],
      ['Estimated Refund', `£${booking.refundableGbp.toFixed(2)} (100% eligible)`],
      ['Reason', String(t.facts.refundReason ?? 'Optional — choose in "Still needed"')],
    ];
    for (const [k, v] of pairs) {
      const kv = el('div', 'action-kv');
      kv.appendChild(el('span', 'action-kv-label', k));
      kv.appendChild(el('span', 'action-kv-val', v));
      kvGrid.appendChild(kv);
    }
    card.appendChild(kvGrid);

    const policy = el('div', 'action-policy-box');
    policy.appendChild(el('strong', '', 'Refund Policy Summary: '));
    policy.appendChild(document.createTextNode(booking.policySummary));
    card.appendChild(policy);

    const guardLabel = el('label', 'action-guard-check');
    const guardCheck = el('input');
    guardCheck.type = 'checkbox';
    guardCheck.checked = uiState.cancelGuardChecked;
    guardCheck.addEventListener('change', () => {
      uiState.cancelGuardChecked = guardCheck.checked;
      renderTravelResults();
    });
    guardLabel.appendChild(guardCheck);
    guardLabel.appendChild(
      document.createTextNode(
        `I confirm permanent cancellation of ${booking.bookingRef} (${booking.propertyTitle}) and request a £${booking.refundableGbp.toFixed(2)} refund. Natural-language parsing never auto-submits cancellations.`,
      ),
    );
    card.appendChild(guardLabel);

    const actionRow = el('div', 'button-row');
    const confirmBtn = el(
      'button',
      'btn btn-danger',
      `Confirm Cancellation & Request £${booking.refundableGbp.toFixed(2)} Refund`,
    );
    confirmBtn.type = 'button';
    confirmBtn.disabled = !uiState.cancelGuardChecked;
    confirmBtn.addEventListener('click', () => {
      uiState.travel = {
        ...uiState.travel,
        actionCompleted: {
          title: `Booking ${booking.bookingRef} Cancelled — Refund Initiated`,
          detail: `£${booking.refundableGbp.toFixed(2)} refund queued to ${booking.paymentMethod} (3–5 business days). Reason: ${String(t.facts.refundReason ?? 'Not specified')}.`,
          code: `RF-2026-${booking.bookingRef.replace(/[^A-Z0-9]/g, '')}`,
        },
      };
      deps.appendTrace('TRAVEL_CANCEL_CONFIRMED', `Explicitly confirmed cancellation for ${booking.bookingRef} (£${booking.refundableGbp.toFixed(2)} refund).`, booking, 'warn');
      renderTravel();
    });
    actionRow.appendChild(confirmBtn);
    card.appendChild(actionRow);

    tdom.resultsContainer.appendChild(card);
  }

  function renderTravelWebMcp() {
    const schema = compileTravelWebMcpSchema(uiState.travel);
    highlightElement(tdom.travelWebMcpView, JSON.stringify(schema, null, 2), 'json');
    const mc = deps.getModelContextApi();
    const count = schema.inputSchema.required.length;
    if (mc && typeof mc.registerTool === 'function') {
      tdom.travelWebMcpStatus.textContent = `navigator.modelContext ready · ${schema.name} (${count} missing param${count === 1 ? '' : 's'})`;
    } else {
      tdom.travelWebMcpStatus.textContent = `Preview compiled · ${schema.name} (${count} missing param${count === 1 ? '' : 's'}; ${schema.frontierMeta.satisfiedCount} satisfied)`;
    }
  }

  function syncTravelWebMcp() {
    const schema = compileTravelWebMcpSchema(uiState.travel);
    const mc = deps.getModelContextApi();
    if (!mc || typeof mc.registerTool !== 'function') {
      deps.appendTrace('TRAVEL_WEBMCP_PREVIEW', `Compiled ${schema.name} with ${schema.inputSchema.required.length} missing param(s).`, schema, 'warn');
      return;
    }
    try {
      if (uiState.registeredTravelTool && typeof mc.unregisterTool === 'function') {
        mc.unregisterTool(uiState.registeredTravelTool);
      }
      mc.registerTool({
        name: schema.name,
        description: schema.description,
        inputSchema: schema.inputSchema,
        execute: async (args) => {
          let next = uiState.travel;
          for (const key of schema.inputSchema.required) {
            if (Object.hasOwn(args, key) && args[key] !== undefined && String(args[key]).trim() !== '') {
              next = applyHumanTravelEdit(next, key, args[key]);
            }
          }
          uiState.travel = next;
          renderTravel();
          return { intent: next.intent, remainingMissing: next.missingFieldIds };
        },
      });
      uiState.registeredTravelTool = schema.name;
      deps.appendTrace('TRAVEL_WEBMCP_REGISTER', `Registered "${schema.name}" on navigator.modelContext.`, schema, 'ok');
    } catch (err) {
      deps.appendTrace('TRAVEL_WEBMCP_ERR', `Failed to register travel WebMCP tool: ${err instanceof Error ? err.message : String(err)}`, null, 'err');
    }
  }

  function renderTravel() {
    const t = uiState.travel;
    const schema = TRAVEL_INTENT_SCHEMAS[t.intent];

    if (document.activeElement !== tdom.queryInput) {
      tdom.queryInput.value = t.queryText;
    }

    tdom.intentBadge.textContent = schema.badge;
    tdom.intentBadge.className = t.intent === 'cancel-refund'
      ? 'badge badge-invalidated'
      : t.intent === 'flight-checkin'
        ? 'badge badge-ready'
        : 'badge badge-satisfied';

    tdom.latencyBadge.textContent = `${t.engineLabel} · ${t.lastParseMs.toFixed(1)} ms`;

    const pinnedCount = Object.values(t.factSources).filter((s) => s === 'human').length;
    tdom.telemetryLine.textContent = `Rev ${t.revision} · Parse ${t.lastParseMs.toFixed(1)} ms · Kept from cache: ${t.reusedFromCache.length} · Human-pinned: ${pinnedCount} · Still needed: ${t.missingFieldIds.length}`;

    renderPresets();
    renderTravelConflicts();
    renderTravelPills();
    renderStillNeededForm();
    renderConfirmationBanner();
    renderTravelResults();
    renderTravelWebMcp();
  }

  // Wire events
  tdom.queryInput.addEventListener('input', () => {
    uiState.activePresetId = null;
    if (uiState.engine !== 'local') return;
    if (uiState.inputDebounceId) window.clearTimeout(uiState.inputDebounceId);
    uiState.inputDebounceId = window.setTimeout(() => {
      runLocalParse(tdom.queryInput.value);
    }, 35);
  });

  tdom.queryInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      runActiveEngineParse(tdom.queryInput.value);
    }
  });

  tdom.parseBtn.addEventListener('click', () => {
    runActiveEngineParse(tdom.queryInput.value);
  });

  tdom.clearBtn.addEventListener('click', () => {
    uiState.activePresetId = null;
    tdom.queryInput.value = '';
    runLocalParse('', { forceFresh: true });
    tdom.queryInput.focus();
  });

  tdom.micBtn.addEventListener('click', toggleVoiceRecognition);

  tdom.engLocalBtn.addEventListener('click', () => setTravelEngine('local'));
  tdom.engBuiltinBtn.addEventListener('click', () => setTravelEngine('builtin'));
  tdom.engPaBtn.addEventListener('click', () => setTravelEngine('port-authority'));
  tdom.engOllamaBtn.addEventListener('click', () => setTravelEngine('ollama'));
  tdom.paConnectBtn.addEventListener('click', connectPortAuthority);
  tdom.ollamaRunBtn.addEventListener('click', () => runActiveEngineParse(tdom.queryInput.value));

  tdom.openInspectorBtn.addEventListener('click', () => {
    tdom.underHoodDrawer.open = true;
    tdom.underHoodDrawer.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  tdom.travelWebMcpSyncBtn.addEventListener('click', syncTravelWebMcp);

  // Initial voice capability status
  if (!getSpeechRecognitionCtor()) {
    tdom.voiceStatus.textContent = 'Live-as-you-type parsing active (<10 ms). Web Speech API unavailable in this browser — type or pick any preset below.';
  }

  // Initial render
  tdom.queryInput.value = uiState.travel.queryText;
  renderTravel();
}
