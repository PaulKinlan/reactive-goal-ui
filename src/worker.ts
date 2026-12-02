import {
  GOAL_PACKS,
  GOAL_PACK_ORDER,
  extractFactsFromText,
  solveGoalFrontier,
  synthesizeDerivedArtifact,
} from '../public/lib/goal-solver.js';
import type { CacheEntry, FactSource } from '../public/lib/goal-solver.d.ts';

const DOCUMENT_CSP = [
  "default-src 'self'",
  "script-src 'self' https://llmchannel.dev",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "frame-src 'self' https://llmchannel.dev",
  "connect-src 'self' http://localhost:11434 http://127.0.0.1:11434",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*",
].join('; ') + ';';

/**
 * Applies strict security headers for HTML documents.
 * @param baseHeaders
 */
function withDocumentSecurityHeaders(baseHeaders: Headers): Headers {
  const headers = new Headers(baseHeaders);
  headers.set('Content-Security-Policy', DOCUMENT_CSP);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  headers.set('Cache-Control', 'no-cache');
  headers.delete('X-Frame-Options');
  return headers;
}

function isNoCacheStaticAsset(pathname: string): boolean {
  return (
    pathname === '/styles.css' ||
    pathname === '/app.js' ||
    pathname.startsWith('/lib/')
  );
}

/**
 * @param data
 * @param status
 */
function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/**
 * Sleeps for `ms` unless `signal` aborts first. Resolves `false` if aborted.
 * @param ms
 * @param signal
 */
function waitWithSignal(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);

  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Parses a JSON body bounded cleanly for Worker endpoints.
 * @param request
 */
async function readJsonBody(request: Request): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const raw = await request.text();
    if (!raw.trim()) {
      return { ok: false, error: 'Request body must be non-empty JSON.' };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Request JSON must be an object.' };
    }
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, error: 'Malformed JSON request body.' };
  }
}

/**
 * @param request
 */
async function handleExtractFacts(request: Request): Promise<Response> {
  const parsed = await readJsonBody(request);
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error }, 400);
  }

  const packId = typeof parsed.body.packId === 'string' ? parsed.body.packId : '';
  const text = typeof parsed.body.text === 'string' ? parsed.body.text : '';
  const prevFacts = (parsed.body.prevFacts && typeof parsed.body.prevFacts === 'object' && !Array.isArray(parsed.body.prevFacts))
    ? (parsed.body.prevFacts as Record<string, unknown>)
    : {};
  const rawSources = (parsed.body.factSources && typeof parsed.body.factSources === 'object' && !Array.isArray(parsed.body.factSources))
    ? (parsed.body.factSources as Record<string, unknown>)
    : {};
  const factSources: Record<string, FactSource> = {};
  for (const [k, v] of Object.entries(rawSources)) {
    if (v === 'extracted' || v === 'human') {
      factSources[k] = v;
    }
  }
  const cache = (parsed.body.cache && typeof parsed.body.cache === 'object' && !Array.isArray(parsed.body.cache))
    ? (parsed.body.cache as Record<string, CacheEntry>)
    : {};

  if (!Object.hasOwn(GOAL_PACKS, packId)) {
    return jsonResponse({ error: `Unknown packId "${packId}".` }, 400);
  }
  if (!text.trim()) {
    return jsonResponse({ error: 'Field "text" must be a non-empty string.' }, 400);
  }

  const started = performance.now();
  const extraction = extractFactsFromText(packId, text, prevFacts, factSources);
  const frontier = solveGoalFrontier(packId, extraction.canonicalFacts, cache, extraction.diff.changedKeys);
  const durationMs = Number((performance.now() - started).toFixed(2));

  return jsonResponse({
    packId,
    extractor: 'worker-deterministic',
    extractedFacts: extraction.extractedFacts,
    canonicalFacts: extraction.canonicalFacts,
    factSources: extraction.factSources,
    conflicts: extraction.conflicts,
    clearedKeys: extraction.clearedKeys,
    diff: extraction.diff,
    frontierSummary: {
      missingLeaves: frontier.missingLeaves,
      readyToPull: frontier.readyToPull,
      invalidated: frontier.invalidated,
      reusedCached: frontier.reusedCached,
      inactiveConditional: frontier.inactiveConditional,
    },
    durationMs,
  });
}

/**
 * @param request
 */
async function handlePullGoalNode(request: Request): Promise<Response> {
  if (request.signal?.aborted) {
    return jsonResponse({ error: 'Request aborted before pull started.' }, 499);
  }

  const parsed = await readJsonBody(request);
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error }, 400);
  }

  const packId = typeof parsed.body.packId === 'string' ? parsed.body.packId : '';
  const nodeId = typeof parsed.body.nodeId === 'string' ? parsed.body.nodeId : '';
  const facts = (parsed.body.facts && typeof parsed.body.facts === 'object' && !Array.isArray(parsed.body.facts))
    ? (parsed.body.facts as Record<string, unknown>)
    : {};
  const cache = (parsed.body.cache && typeof parsed.body.cache === 'object' && !Array.isArray(parsed.body.cache))
    ? (parsed.body.cache as Record<string, CacheEntry>)
    : {};
  const revision = typeof parsed.body.revision === 'number' && Number.isFinite(parsed.body.revision)
    ? parsed.body.revision
    : 1;
  const rawDelay = typeof parsed.body.stepDelayMs === 'number' && Number.isFinite(parsed.body.stepDelayMs)
    ? parsed.body.stepDelayMs
    : 55;
  const stepDelayMs = Math.max(0, Math.min(200, rawDelay));

  if (!Object.hasOwn(GOAL_PACKS, packId)) {
    return jsonResponse({ error: `Unknown packId "${packId}".` }, 400);
  }

  const pack = GOAL_PACKS[packId];
  const node = pack.nodes.find((n) => n.id === nodeId);
  if (!node || node.kind !== 'derived') {
    return jsonResponse({ error: `Unknown or non-derived nodeId "${nodeId}" in pack "${packId}".` }, 400);
  }

  const frontier = solveGoalFrontier(packId, facts, cache);
  const nodeState = frontier.nodeStates[nodeId];

  if (!nodeState || nodeState.status === 'conditional-inactive') {
    return jsonResponse(
      {
        error: `Derived node "${nodeId}" is inactive under current predicate state.`,
        nodeId,
        when: nodeState?.whenDescription ?? null,
      },
      422,
    );
  }

  if (nodeState.blockedBy.length > 0) {
    return jsonResponse(
      {
        error: `Derived node "${nodeId}" is blocked by unsatisfied prerequisites.`,
        nodeId,
        blockedBy: nodeState.blockedBy,
      },
      422,
    );
  }

  const encoder = new TextEncoder();
  const signal = request.signal;
  const started = performance.now();
  let aborted = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const onAbort = () => {
        aborted = true;
        try {
          controller.close();
        } catch {
          // Stream already closed.
        }
      };

      signal?.addEventListener('abort', onAbort, { once: true });

      const emit = (payload: Record<string, unknown>): boolean => {
        if (aborted || signal?.aborted) return false;
        controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        return true;
      };

      try {
        if (!emit({
          type: 'pull-start',
          packId,
          nodeId,
          activeDeps: nodeState.activeDeps,
          inputSignature: nodeState.inputSignature,
          timestamp: new Date().toISOString(),
        })) {
          return;
        }

        if (!(await waitWithSignal(stepDelayMs, signal))) return;

        if (!emit({
          type: 'pull-check',
          nodeId,
          status: 'prerequisites-verified',
          activeDeps: nodeState.activeDeps,
        })) {
          return;
        }

        if (!(await waitWithSignal(stepDelayMs, signal))) return;

        const artifact = synthesizeDerivedArtifact(packId, nodeId, frontier.canonicalFacts, cache);
        if (!emit({
          type: 'pull-synthesize',
          nodeId,
          artifact,
        })) {
          return;
        }

        if (!(await waitWithSignal(stepDelayMs, signal))) return;

        const cacheEntry: CacheEntry = {
          nodeId,
          value: artifact,
          inputSignature: nodeState.inputSignature,
          revision,
        };
        const durationMs = Number((performance.now() - started).toFixed(2));
        if (!emit({
          type: 'pull-complete',
          nodeId,
          cacheEntry,
          durationMs,
        })) {
          return;
        }

        controller.close();
      } finally {
        signal?.removeEventListener('abort', onAbort);
      }
    },
    cancel() {
      aborted = true;
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    try {
      if (url.pathname === '/api/health') {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return jsonResponse({ error: 'Method not allowed. Use GET.' }, 405);
        }
        return jsonResponse({
          ok: true,
          service: 'reactive-goal-ui',
          packs: GOAL_PACK_ORDER,
          timestamp: new Date().toISOString(),
        });
      }

      if (url.pathname === '/api/extract-facts') {
        if (request.method !== 'POST') {
          return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405);
        }
        return await handleExtractFacts(request);
      }

      if (url.pathname === '/api/pull-goal-node') {
        if (request.method !== 'POST') {
          return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405);
        }
        return await handlePullGoalNode(request);
      }

      if (url.pathname.startsWith('/api/')) {
        return jsonResponse({ error: `Unknown API route: ${url.pathname}` }, 404);
      }

      if (url.pathname === '/' || url.pathname === '/index.html') {
        const assetRequest = new Request(new URL('/', request.url), request);
        const assetResponse = await env.ASSETS.fetch(assetRequest);
        return new Response(assetResponse.body, {
          status: assetResponse.status,
          statusText: assetResponse.statusText,
          headers: withDocumentSecurityHeaders(assetResponse.headers),
        });
      }

      const staticResponse = await env.ASSETS.fetch(request);
      const headers = new Headers(staticResponse.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      headers.set('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
      headers.delete('X-Frame-Options');
      if (isNoCacheStaticAsset(url.pathname)) {
        headers.set('Cache-Control', 'no-cache');
      }
      return new Response(staticResponse.body, {
        status: staticResponse.status,
        statusText: staticResponse.statusText,
        headers,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(JSON.stringify({ message: 'worker_request_failed', path: url.pathname, error: message }));
      return jsonResponse({ error: 'Internal Worker error.' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
