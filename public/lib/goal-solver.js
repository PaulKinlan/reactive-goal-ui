/**
 * Pure ESM backward-chaining goal constraint solver and canonical fact extractor.
 * Shared across the Cloudflare Worker, browser UI, and Node test suite.
 */

const CITY_ALIASES = new Map([
  ['london', 'London'],
  ['lhr', 'London'],
  ['lgw', 'London'],
  ['lon', 'London'],
  ['tokyo', 'Tokyo'],
  ['tyo', 'Tokyo'],
  ['nrt', 'Tokyo'],
  ['hnd', 'Tokyo'],
  ['paris', 'Paris'],
  ['par', 'Paris'],
  ['cdg', 'Paris'],
  ['ory', 'Paris'],
  ['new york', 'New York'],
  ['nyc', 'New York'],
  ['jfk', 'New York'],
  ['lga', 'New York'],
  ['ewr', 'New York'],
  ['san francisco', 'San Francisco'],
  ['sfo', 'San Francisco'],
  ['berlin', 'Berlin'],
  ['ber', 'Berlin'],
  ['edinburgh', 'Edinburgh'],
  ['edi', 'Edinburgh'],
  ['manchester', 'Manchester'],
  ['man', 'Manchester'],
]);

const MONTH_MAP = new Map([
  ['jan', '01'], ['january', '01'],
  ['feb', '02'], ['february', '02'],
  ['mar', '03'], ['march', '03'],
  ['apr', '04'], ['april', '04'],
  ['may', '05'],
  ['jun', '06'], ['june', '06'],
  ['jul', '07'], ['july', '07'],
  ['aug', '08'], ['august', '08'],
  ['sep', '09'], ['sept', '09'], ['september', '09'],
  ['oct', '10'], ['october', '10'],
  ['nov', '11'], ['november', '11'],
  ['dec', '12'], ['december', '12'],
]);

const WORD_NUMBERS = new Map([
  ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5],
  ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9], ['ten', 10],
  ['eleven', 11], ['twelve', 12], ['thirteen', 13], ['fourteen', 14],
]);

/**
 * @param {string} str
 * @returns {string}
 */
function titleCase(str) {
  return str
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : ''))
    .join(' ');
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isFactPresent(value) {
  if (value === undefined || value === null) return false;
  if (typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return value.trim().length > 0;
  return true;
}

/**
 * @param {string} raw
 * @returns {string}
 */
function normalizeCity(raw) {
  const cleaned = raw.trim().replace(/[.,;]+$/, '').replace(/\s+/g, ' ');
  const mapped = CITY_ALIASES.get(cleaned.toLowerCase());
  return mapped ?? titleCase(cleaned);
}

/**
 * @param {string} raw
 * @returns {string}
 */
function normalizeCurrency(raw) {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const symbolMatch = cleaned.match(/^([£$€])\s*([\d,]+(?:\.\d+)?)$/);
  if (symbolMatch) {
    const code = symbolMatch[1] === '£' ? 'GBP' : symbolMatch[1] === '$' ? 'USD' : 'EUR';
    return `${code} ${symbolMatch[2].replace(/,/g, '')}`;
  }
  const codeFirst = cleaned.match(/^(GBP|USD|EUR)\s*([\d,]+(?:\.\d+)?)$/i);
  if (codeFirst) {
    return `${codeFirst[1].toUpperCase()} ${codeFirst[2].replace(/,/g, '')}`;
  }
  const numFirst = cleaned.match(/^([\d,]+(?:\.\d+)?)\s*(GBP|USD|EUR|pounds?|dollars?|euros?)$/i);
  if (numFirst) {
    const unit = numFirst[2].toLowerCase();
    const code = unit.startsWith('pound') || unit === 'gbp'
      ? 'GBP'
      : unit.startsWith('dollar') || unit === 'usd'
        ? 'USD'
        : 'EUR';
    return `${code} ${numFirst[1].replace(/,/g, '')}`;
  }
  return cleaned;
}

/**
 * @param {string} token
 * @returns {number | null}
 */
function parseDurationCount(token) {
  const lower = token.toLowerCase().trim();
  if (/^\d+$/.test(lower)) return Number.parseInt(lower, 10);
  return WORD_NUMBERS.get(lower) ?? null;
}

/**
 * @param {string} raw
 * @returns {string}
 */
function normalizeDates(raw) {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const isoMatch = cleaned.match(/^(\d{4}-\d{2}-\d{2})\s*(?:\/|\(|for)?\s*(\d+)\s*(?:nights?|days?|n|d)\)?$/i);
  if (isoMatch) {
    return `${isoMatch[1]} (${isoMatch[2]} nights)`;
  }

  const monthDayFirst = cleaned.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?(?:.*?\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)[-\s]+(?:nights?|days?))?/i,
  );
  if (monthDayFirst) {
    const mm = MONTH_MAP.get(monthDayFirst[1].toLowerCase());
    const dd = monthDayFirst[2].padStart(2, '0');
    const yyyy = monthDayFirst[3] ?? '2026';
    const dur = monthDayFirst[4] ? parseDurationCount(monthDayFirst[4]) : null;
    if (mm) {
      return dur ? `${yyyy}-${mm}-${dd} (${dur} nights)` : `${yyyy}-${mm}-${dd}`;
    }
  }

  const dayMonthFirst = cleaned.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s*(\d{4}))?(?:.*?\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)[-\s]+(?:nights?|days?))?/i,
  );
  if (dayMonthFirst) {
    const mm = MONTH_MAP.get(dayMonthFirst[2].toLowerCase());
    const dd = dayMonthFirst[1].padStart(2, '0');
    const yyyy = dayMonthFirst[3] ?? '2026';
    const dur = dayMonthFirst[4] ? parseDurationCount(dayMonthFirst[4]) : null;
    if (mm) {
      return dur ? `${yyyy}-${mm}-${dd} (${dur} nights)` : `${yyyy}-${mm}-${dd}`;
    }
  }

  return cleaned;
}

/**
 * @param {string} raw
 * @returns {string}
 */
function normalizeDuration(raw) {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const m = cleaned.match(/^(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:mins?|minutes?|m)$/i);
  if (m) {
    const count = parseDurationCount(m[1]);
    if (count !== null) return `${count} mins`;
  }
  return cleaned;
}

/**
 * @param {string} raw
 * @returns {string}
 */
function normalizePercent(raw) {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const m = cleaned.match(/^(\d+(?:\.\d+)?)\s*(?:%|percent|pct)$/i);
  if (m) return `${m[1]}%`;
  return cleaned;
}

/**
 * @param {unknown} raw
 * @returns {boolean | undefined}
 */
function normalizeBoolean(raw) {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'true' || lower === 'yes' || lower === '1') return true;
    if (lower === 'false' || lower === 'no' || lower === '0') return false;
  }
  return undefined;
}

/**
 * @param {import('./goal-solver.js').GoalNode} node
 * @param {unknown} value
 * @returns {unknown}
 */
export function canonicalizeFact(node, value) {
  if (!isFactPresent(value)) return undefined;

  if (node.normalizer === 'boolean' || node.inputType === 'boolean') {
    return normalizeBoolean(value);
  }

  const str = String(value).trim().replace(/\s+/g, ' ');
  if (!str) return undefined;

  switch (node.normalizer) {
    case 'city':
      return normalizeCity(str);
    case 'currency':
      return normalizeCurrency(str);
    case 'dates':
      return normalizeDates(str);
    case 'duration':
      return normalizeDuration(str);
    case 'percent':
      return normalizePercent(str);
    case 'enum': {
      if (node.options?.length) {
        const match = node.options.find((opt) => opt.toLowerCase() === str.toLowerCase());
        return match ?? str.toLowerCase();
      }
      return str.toLowerCase();
    }
    default:
      return str;
  }
}

/** @type {Record<string, import('./goal-solver.js').GoalPack>} */
export const GOAL_PACKS = {
  'book-trip': {
    id: 'book-trip',
    title: 'Book a Trip',
    shortLabel: 'Book a Trip [10 constraints]',
    description: 'Plan a single-leg trip from natural-language intake while gating passport and visa checks behind international status.',
    defaultIntake: 'Fly from London to Tokyo on Nov 12 for 5 days, budget £2500',
    paraphrasedIntake: 'Departing LHR on 12 November for five nights, heading to NRT with a 2,500 GBP spend cap.',
    nodes: [
      {
        id: 'origin',
        label: 'Origin City',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'city',
        placeholder: 'e.g. London',
        helpText: 'Departure city or airport code.',
      },
      {
        id: 'destination',
        label: 'Destination City',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'city',
        placeholder: 'e.g. Tokyo',
        helpText: 'Arrival city or airport code.',
      },
      {
        id: 'dates',
        label: 'Dates & Duration',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'dates',
        placeholder: 'e.g. 2026-11-12 (5 nights)',
        helpText: 'Departure date and stay duration.',
      },
      {
        id: 'budget',
        label: 'Total Budget',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'currency',
        placeholder: 'e.g. GBP 2500',
        helpText: 'Spend ceiling including transport and lodging.',
      },
      {
        id: 'pace',
        label: 'Daily Pace',
        kind: 'leaf',
        column: 0,
        inputType: 'select',
        normalizer: 'enum',
        options: ['relaxed', 'balanced', 'packed'],
        helpText: 'Activity density per day.',
      },
      {
        id: 'international',
        label: 'International Travel',
        kind: 'leaf',
        column: 0,
        inputType: 'boolean',
        normalizer: 'boolean',
        helpText: 'Activates passport validity and entry visa predicates when true.',
      },
      {
        id: 'passportExpiry',
        label: 'Passport Expiry Date',
        kind: 'leaf',
        column: 1,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. 2029-08-01',
        helpText: 'Required only when international === true.',
        when: {
          factKey: 'international',
          equals: true,
          description: 'international === true',
          fn: (facts) => facts.international === true,
        },
      },
      {
        id: 'flightEstimate',
        label: 'Flight Estimate',
        kind: 'derived',
        column: 1,
        deps: ['origin', 'destination', 'dates'],
        artifactTitle: '1. Flight Route & Fare Band',
        artifactOrder: 1,
        helpText: 'Derived strictly from origin, destination, and dates.',
      },
      {
        id: 'visaCheck',
        label: 'Visa & Entry Check',
        kind: 'derived',
        column: 2,
        deps: ['origin', 'destination', 'international', 'passportExpiry'],
        artifactTitle: '2. Passport & Entry Compliance',
        artifactOrder: 2,
        helpText: 'Active only when international === true.',
        when: {
          factKey: 'international',
          equals: true,
          description: 'international === true',
          fn: (facts) => facts.international === true,
        },
      },
      {
        id: 'itinerary',
        label: 'Final Trip Itinerary',
        kind: 'derived',
        column: 3,
        deps: ['flightEstimate', 'budget', 'pace', 'international', 'visaCheck'],
        artifactTitle: '3. Day-by-Day Trip Itinerary',
        artifactOrder: 3,
        helpText: 'Combines flight band, budget allocation, pace, and active entry checks.',
      },
    ],
  },

  'sev1-postmortem': {
    id: 'sev1-postmortem',
    title: 'SEV-1 Incident Postmortem Builder',
    shortLabel: 'SEV-1 Incident Postmortem Builder [14 constraints]',
    description: 'Assemble an operational postmortem where customer-data exposure triggers DPA clock and security sign-off gates.',
    defaultIntake: 'Incident INC-2026-0419 on edge-auth-router caused 14% HTTP 502 rate in EU-West for 28m. Detected after 4 mins, mitigated by rolling back canary worker revision 482.',
    paraphrasedIntake: 'SEV-1 INC-2026-0419 affected edge-auth-router with 14% HTTP 502 rate in EU-West for 28m; detection latency was four minutes and mitigation rolled back canary worker revision 482.',
    nodes: [
      {
        id: 'incidentId',
        label: 'Incident ID',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. INC-2026-0419',
        helpText: 'Canonical incident identifier.',
      },
      {
        id: 'affectedService',
        label: 'Affected Service',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. edge-auth-router',
        helpText: 'Primary failing Worker or service.',
      },
      {
        id: 'impactSummary',
        label: 'Customer Impact',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. 14% HTTP 502 rate in EU-West for 28m',
        helpText: 'Observed error rate, blast radius, and duration.',
      },
      {
        id: 'detectionDelayMins',
        label: 'Detection Delay',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'duration',
        placeholder: 'e.g. 4 mins',
        helpText: 'Elapsed minutes from fault onset to page.',
      },
      {
        id: 'rootCauseCategory',
        label: 'Root Cause Class',
        kind: 'leaf',
        column: 0,
        inputType: 'select',
        normalizer: 'enum',
        options: ['config-drift', 'capacity-exhaustion', 'dependency-failure', 'bad-deploy'],
        helpText: 'Primary technical classification.',
      },
      {
        id: 'mitigationAction',
        label: 'Mitigation Action',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. Rolled back canary worker revision 482',
        helpText: 'Immediate action that restored service.',
      },
      {
        id: 'customerDataExposed',
        label: 'Customer Data Exposed',
        kind: 'leaf',
        column: 0,
        inputType: 'boolean',
        normalizer: 'boolean',
        helpText: 'Activates DPA notification and security sign-off gates when true.',
      },
      {
        id: 'dpaNotification',
        label: 'DPA 72h Clock Status',
        kind: 'leaf',
        column: 1,
        inputType: 'select',
        normalizer: 'enum',
        options: ['72h-clock-started', 'not-applicable-redacted', 'pending-counsel'],
        helpText: 'Required only when customerDataExposed === true.',
        when: {
          factKey: 'customerDataExposed',
          equals: true,
          description: 'customerDataExposed === true',
          fn: (facts) => facts.customerDataExposed === true,
        },
      },
      {
        id: 'securitySignoff',
        label: 'Security Lead Sign-off',
        kind: 'leaf',
        column: 1,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. SecOps Lead C. Patel',
        helpText: 'Required only when customerDataExposed === true.',
        when: {
          factKey: 'customerDataExposed',
          equals: true,
          description: 'customerDataExposed === true',
          fn: (facts) => facts.customerDataExposed === true,
        },
      },
      {
        id: 'timelineSummary',
        label: 'Incident Timeline',
        kind: 'derived',
        column: 1,
        deps: ['incidentId', 'affectedService', 'impactSummary', 'detectionDelayMins'],
        artifactTitle: '1. Detection & Impact Timeline',
        artifactOrder: 1,
        helpText: 'Independent of root cause class and mitigation details.',
      },
      {
        id: 'rootCauseAnalysis',
        label: 'Root Cause Analysis',
        kind: 'derived',
        column: 1,
        deps: ['affectedService', 'rootCauseCategory', 'mitigationAction'],
        artifactTitle: '2. Root Cause & Recovery Path',
        artifactOrder: 2,
        helpText: 'Depends on service, classification, and mitigation.',
      },
      {
        id: 'complianceAddendum',
        label: 'DPA & SecOps Addendum',
        kind: 'derived',
        column: 2,
        deps: ['incidentId', 'customerDataExposed', 'dpaNotification', 'securitySignoff'],
        artifactTitle: '3. Regulatory & Security Addendum',
        artifactOrder: 3,
        helpText: 'Active only when customerDataExposed === true.',
        when: {
          factKey: 'customerDataExposed',
          equals: true,
          description: 'customerDataExposed === true',
          fn: (facts) => facts.customerDataExposed === true,
        },
      },
      {
        id: 'actionItems',
        label: 'Corrective Action Items',
        kind: 'derived',
        column: 2,
        deps: ['rootCauseAnalysis', 'mitigationAction'],
        artifactTitle: '4. Follow-Up Engineering Actions',
        artifactOrder: 4,
        helpText: 'Derived from root cause analysis and mitigation path.',
      },
      {
        id: 'executivePostmortem',
        label: 'Executive Postmortem Packet',
        kind: 'derived',
        column: 3,
        deps: ['timelineSummary', 'rootCauseAnalysis', 'actionItems', 'customerDataExposed', 'complianceAddendum'],
        artifactTitle: '5. Final SEV-1 Postmortem Packet',
        artifactOrder: 5,
        helpText: 'Final stitched incident report.',
      },
    ],
  },

  'feature-launch': {
    id: 'feature-launch',
    title: 'Web Feature Launch Readiness',
    shortLabel: 'Web Feature Launch Readiness [13 constraints]',
    description: 'Verify rollout, telemetry, and conditional privacy gates before shipping a web platform feature.',
    defaultIntake: 'Launch Origin Shield Streaming Cache owned by Edge Runtime at 25% rollout. Metric TTFB p95 <= 80ms; rollback if error rate > 0.5% for 3 mins.',
    paraphrasedIntake: 'Feature Origin Shield Streaming Cache from team Edge Runtime targeting 25 percent rollout with telemetry TTFB p95 <= 80ms and rollback on error rate > 0.5% for 3 mins.',
    nodes: [
      {
        id: 'featureName',
        label: 'Feature Name',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. Origin Shield Streaming Cache',
        helpText: 'Target shippable capability identifier.',
      },
      {
        id: 'targetRolloutPct',
        label: 'Initial Rollout %',
        kind: 'leaf',
        column: 0,
        inputType: 'select',
        normalizer: 'percent',
        options: ['5%', '25%', '100%'],
        helpText: 'Initial traffic allocation slice.',
      },
      {
        id: 'owningTeam',
        label: 'Owning Team',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. Edge Runtime',
        helpText: 'On-call ownership group.',
      },
      {
        id: 'telemetryMetric',
        label: 'Primary Telemetry SLO',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. TTFB p95 <= 80ms',
        helpText: 'Measured success threshold.',
      },
      {
        id: 'rollbackTrigger',
        label: 'Automated Rollback Rule',
        kind: 'leaf',
        column: 0,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. error rate > 0.5% for 3 mins',
        helpText: 'Abort condition during rollout.',
      },
      {
        id: 'collectsPii',
        label: 'Collects User PII',
        kind: 'leaf',
        column: 0,
        inputType: 'boolean',
        normalizer: 'boolean',
        helpText: 'Activates privacy review ID and retention policy gates when true.',
      },
      {
        id: 'privacyReviewId',
        label: 'Privacy Review ID',
        kind: 'leaf',
        column: 1,
        inputType: 'text',
        normalizer: 'text',
        placeholder: 'e.g. PRIV-2026-118',
        helpText: 'Required only when collectsPii === true.',
        when: {
          factKey: 'collectsPii',
          equals: true,
          description: 'collectsPii === true',
          fn: (facts) => facts.collectsPii === true,
        },
      },
      {
        id: 'retentionPolicyDays',
        label: 'Retention TTL (Days)',
        kind: 'leaf',
        column: 1,
        inputType: 'select',
        normalizer: 'enum',
        options: ['7', '30', '90'],
        helpText: 'Required only when collectsPii === true.',
        when: {
          factKey: 'collectsPii',
          equals: true,
          description: 'collectsPii === true',
          fn: (facts) => facts.collectsPii === true,
        },
      },
      {
        id: 'rolloutPlan',
        label: 'Rollout Schedule',
        kind: 'derived',
        column: 1,
        deps: ['featureName', 'targetRolloutPct', 'owningTeam'],
        artifactTitle: '1. Traffic Ramp & Ownership',
        artifactOrder: 1,
        helpText: 'Independent of telemetry and privacy gates.',
      },
      {
        id: 'observabilitySpec',
        label: 'Observability & Abort Spec',
        kind: 'derived',
        column: 1,
        deps: ['featureName', 'telemetryMetric', 'rollbackTrigger'],
        artifactTitle: '2. SLO & Automated Rollback Spec',
        artifactOrder: 2,
        helpText: 'Independent of rollout percentage and privacy gates.',
      },
      {
        id: 'privacyComplianceGate',
        label: 'Privacy Compliance Gate',
        kind: 'derived',
        column: 2,
        deps: ['featureName', 'collectsPii', 'privacyReviewId', 'retentionPolicyDays'],
        artifactTitle: '3. PII Governance Clearance',
        artifactOrder: 3,
        helpText: 'Active only when collectsPii === true.',
        when: {
          factKey: 'collectsPii',
          equals: true,
          description: 'collectsPii === true',
          fn: (facts) => facts.collectsPii === true,
        },
      },
      {
        id: 'canaryChecklist',
        label: 'Canary Readiness Gate',
        kind: 'derived',
        column: 2,
        deps: ['rolloutPlan', 'observabilitySpec'],
        artifactTitle: '4. Canary Verification Checklist',
        artifactOrder: 4,
        helpText: 'Merges rollout schedule and observability spec.',
      },
      {
        id: 'launchGoNoGoPacket',
        label: 'Launch Go/No-Go Packet',
        kind: 'derived',
        column: 3,
        deps: ['canaryChecklist', 'collectsPii', 'privacyComplianceGate'],
        artifactTitle: '5. Final Launch Approval Packet',
        artifactOrder: 5,
        helpText: 'Final release authorization summary.',
      },
    ],
  },
};

export const GOAL_PACK_ORDER = ['book-trip', 'sev1-postmortem', 'feature-launch'];

/**
 * @param {string} packId
 * @returns {import('./goal-solver.js').GoalPack}
 */
export function getGoalPack(packId) {
  const pack = GOAL_PACKS[packId];
  if (!pack) {
    throw new Error(`Unknown goal pack: ${packId}`);
  }
  return pack;
}

/**
 * @param {string} packId
 * @param {Record<string, unknown>} rawFacts
 * @returns {Record<string, unknown>}
 */
export function canonicalizeFacts(packId, rawFacts = {}) {
  const pack = getGoalPack(packId);
  /** @type {Record<string, unknown>} */
  const canonical = {};
  for (const node of pack.nodes) {
    if (node.kind !== 'leaf') continue;
    if (Object.hasOwn(rawFacts, node.id)) {
      const val = canonicalizeFact(node, rawFacts[node.id]);
      if (isFactPresent(val)) {
        canonical[node.id] = val;
      }
    }
  }
  return canonical;
}

/**
 * @param {string} packId
 * @param {Record<string, unknown>} prevFacts
 * @param {Record<string, unknown>} nextFacts
 * @returns {import('./goal-solver.js').CanonicalFactDiff}
 */
export function canonicalFactDiff(packId, prevFacts = {}, nextFacts = {}) {
  const pack = getGoalPack(packId);
  const canonicalPrev = canonicalizeFacts(packId, prevFacts);
  const canonicalNext = canonicalizeFacts(packId, nextFacts);
  /** @type {string[]} */
  const changedKeys = [];
  /** @type {string[]} */
  const unchangedKeys = [];
  /** @type {string[]} */
  const addedKeys = [];
  /** @type {string[]} */
  const removedKeys = [];

  for (const node of pack.nodes) {
    if (node.kind !== 'leaf') continue;
    const hadPrev = Object.hasOwn(canonicalPrev, node.id);
    const hasNext = Object.hasOwn(canonicalNext, node.id);
    if (!hadPrev && !hasNext) continue;
    if (!hadPrev && hasNext) {
      changedKeys.push(node.id);
      addedKeys.push(node.id);
    } else if (hadPrev && !hasNext) {
      changedKeys.push(node.id);
      removedKeys.push(node.id);
    } else if (canonicalPrev[node.id] !== canonicalNext[node.id]) {
      changedKeys.push(node.id);
    } else {
      unchangedKeys.push(node.id);
    }
  }

  return {
    canonicalPrev,
    canonicalNext,
    changedKeys,
    unchangedKeys,
    addedKeys,
    removedKeys,
    earlyCutoff: changedKeys.length === 0,
  };
}

/**
 * Computes a deterministic signature string for a node based on canonical facts and active deps.
 * @param {string} packId
 * @param {string} nodeId
 * @param {Record<string, unknown>} canonicalFacts
 * @param {Set<string>} activeSet
 * @param {Map<string, string>} [memo]
 * @returns {string}
 */
export function computeNodeInputSignature(packId, nodeId, canonicalFacts, activeSet, memo = new Map()) {
  const existing = memo.get(nodeId);
  if (existing) return existing;

  const pack = getGoalPack(packId);
  const node = pack.nodes.find((n) => n.id === nodeId);
  if (!node) return `missing:${nodeId}`;

  if (node.kind === 'leaf') {
    const val = Object.hasOwn(canonicalFacts, node.id) ? canonicalFacts[node.id] : null;
    const sig = `leaf:${node.id}=${JSON.stringify(val)}`;
    memo.set(nodeId, sig);
    return sig;
  }

  const activeDeps = (node.deps ?? []).filter((depId) => activeSet.has(depId));
  const depParts = activeDeps.map(
    (depId) => `${depId}=>${computeNodeInputSignature(packId, depId, canonicalFacts, activeSet, memo)}`,
  );
  const sig = `derived:${node.id}[${depParts.join('|')}]`;
  memo.set(nodeId, sig);
  return sig;
}

/**
 * Solves the active constraint frontier, conditional predicates, transitive invalidations,
 * and progressive unlock eligibility for a goal pack.
 *
 * @param {string} packId
 * @param {Record<string, unknown>} facts
 * @param {Record<string, import('./goal-solver.js').CacheEntry>} [cache]
 * @param {string | string[]} [changedKey]
 * @returns {import('./goal-solver.js').GoalFrontierResult}
 */
export function solveGoalFrontier(packId, facts = {}, cache = {}, changedKey = undefined) {
  const pack = getGoalPack(packId);
  const canonicalFacts = canonicalizeFacts(packId, facts);

  /** @type {import('./goal-solver.js').GoalNode[]} */
  const activeNodeObjs = [];
  /** @type {string[]} */
  const activeNodes = [];
  /** @type {string[]} */
  const inactiveConditional = [];
  /** @type {Set<string>} */
  const activeSet = new Set();

  for (const node of pack.nodes) {
    const isActive = !node.when || node.when.fn(canonicalFacts);
    if (isActive) {
      activeNodeObjs.push(node);
      activeNodes.push(node.id);
      activeSet.add(node.id);
    } else {
      inactiveConditional.push(node.id);
    }
  }

  /** @type {Map<string, string[]>} */
  const dependentsMap = new Map();
  for (const node of pack.nodes) {
    dependentsMap.set(node.id, []);
  }
  for (const node of activeNodeObjs) {
    if (node.kind === 'derived' && node.deps) {
      for (const depId of node.deps) {
        if (activeSet.has(depId)) {
          dependentsMap.get(depId)?.push(node.id);
        }
      }
    }
    if (node.when?.factKey) {
      dependentsMap.get(node.when.factKey)?.push(node.id);
    }
  }

  /** @type {Map<string, string>} */
  const signatureMemo = new Map();
  /** @type {Map<string, string>} */
  const signatures = new Map();
  for (const node of activeNodeObjs) {
    signatures.set(
      node.id,
      computeNodeInputSignature(packId, node.id, canonicalFacts, activeSet, signatureMemo),
    );
  }

  /** @type {Set<string>} */
  const dirtySeeds = new Set();
  if (typeof changedKey === 'string' && changedKey.trim()) {
    dirtySeeds.add(changedKey.trim());
  } else if (Array.isArray(changedKey)) {
    for (const k of changedKey) {
      if (typeof k === 'string' && k.trim()) dirtySeeds.add(k.trim());
    }
  }

  // Also detect signature drift against cached entries (Salsa revision verification).
  for (const node of activeNodeObjs) {
    const entry = Object.hasOwn(cache, node.id) ? cache[node.id] : undefined;
    if (entry && entry.inputSignature !== undefined) {
      const currentSig = signatures.get(node.id);
      if (entry.inputSignature !== currentSig) {
        dirtySeeds.add(node.id);
      }
    }
  }

  // Transitive closure of downstream dependents from dirtySeeds.
  /** @type {Set<string>} */
  const transitiveDirty = new Set();
  /** @type {string[]} */
  const queue = Array.from(dirtySeeds);
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    const downstream = dependentsMap.get(current) ?? [];
    for (const target of downstream) {
      if (!transitiveDirty.has(target)) {
        transitiveDirty.add(target);
        queue.push(target);
      }
    }
  }

  /** @type {string[]} */
  const satisfied = [];
  /** @type {string[]} */
  const satisfiedLeaves = [];
  /** @type {string[]} */
  const missingLeaves = [];
  /** @type {string[]} */
  const readyToPull = [];
  /** @type {string[]} */
  const blocked = [];
  /** @type {string[]} */
  const invalidated = [];
  /** @type {string[]} */
  const reusedCached = [];
  /** @type {string[]} */
  const deactivated = [];
  /** @type {Record<string, import('./goal-solver.js').NodeSolveState>} */
  const nodeStates = {};
  /** @type {Set<string>} */
  const satisfiedSet = new Set();

  for (const inactiveId of inactiveConditional) {
    const node = pack.nodes.find((n) => n.id === inactiveId);
    const hadCache = Object.hasOwn(cache, inactiveId);
    if (hadCache) deactivated.push(inactiveId);
    nodeStates[inactiveId] = {
      id: inactiveId,
      label: node?.label ?? inactiveId,
      kind: node?.kind ?? 'leaf',
      status: 'conditional-inactive',
      activeDeps: [],
      blockedBy: [],
      inputSignature: '',
      whenDescription: node?.when?.description ?? null,
    };
  }

  // Pass 1: Leaves (column 0 and conditional leaves).
  for (const node of activeNodeObjs) {
    if (node.kind !== 'leaf') continue;
    const present = Object.hasOwn(canonicalFacts, node.id);
    const sig = signatures.get(node.id) ?? '';
    const cacheEntry = Object.hasOwn(cache, node.id) ? cache[node.id] : undefined;
    const isDirty = dirtySeeds.has(node.id) || transitiveDirty.has(node.id);
    const cachedValid = Boolean(
      present &&
      cacheEntry &&
      !cacheEntry.stale &&
      !isDirty &&
      (cacheEntry.inputSignature === undefined || cacheEntry.inputSignature === sig),
    );

    if (present) {
      satisfied.push(node.id);
      satisfiedLeaves.push(node.id);
      satisfiedSet.add(node.id);
      if (cachedValid) {
        reusedCached.push(node.id);
      }
      nodeStates[node.id] = {
        id: node.id,
        label: node.label,
        kind: 'leaf',
        status: cachedValid ? 'cached' : 'satisfied',
        value: canonicalFacts[node.id],
        activeDeps: node.when?.factKey ? [node.when.factKey] : [],
        blockedBy: [],
        inputSignature: sig,
        whenDescription: node.when?.description ?? null,
      };
    } else {
      missingLeaves.push(node.id);
      if (cacheEntry && isDirty) {
        invalidated.push(node.id);
      }
      nodeStates[node.id] = {
        id: node.id,
        label: node.label,
        kind: 'leaf',
        status: 'missing',
        activeDeps: node.when?.factKey ? [node.when.factKey] : [],
        blockedBy: [node.id],
        inputSignature: sig,
        whenDescription: node.when?.description ?? null,
      };
    }
  }

  // Pass 2: Derived nodes in topological order (by column, preserving pack order).
  const derivedNodes = activeNodeObjs
    .filter((n) => n.kind === 'derived')
    .sort((a, b) => a.column - b.column);

  for (const node of derivedNodes) {
    const activeDeps = (node.deps ?? []).filter((depId) => activeSet.has(depId));
    const blockedBy = activeDeps.filter((depId) => !satisfiedSet.has(depId));
    const sig = signatures.get(node.id) ?? '';
    const cacheEntry = Object.hasOwn(cache, node.id) ? cache[node.id] : undefined;
    const isInvalidated = Boolean(
      cacheEntry && (transitiveDirty.has(node.id) || dirtySeeds.has(node.id) || cacheEntry.stale),
    );
    const canReuseCache = Boolean(
      cacheEntry &&
      !isInvalidated &&
      blockedBy.length === 0 &&
      (cacheEntry.inputSignature === undefined || cacheEntry.inputSignature === sig),
    );

    if (isInvalidated) {
      invalidated.push(node.id);
    }

    if (canReuseCache) {
      satisfied.push(node.id);
      satisfiedSet.add(node.id);
      reusedCached.push(node.id);
      nodeStates[node.id] = {
        id: node.id,
        label: node.label,
        kind: 'derived',
        status: 'cached',
        value: cacheEntry?.value,
        activeDeps,
        blockedBy: [],
        inputSignature: sig,
        whenDescription: node.when?.description ?? null,
        cacheEntry,
      };
    } else if (blockedBy.length === 0) {
      readyToPull.push(node.id);
      nodeStates[node.id] = {
        id: node.id,
        label: node.label,
        kind: 'derived',
        status: isInvalidated ? 'invalidated' : 'ready',
        activeDeps,
        blockedBy: [],
        inputSignature: sig,
        whenDescription: node.when?.description ?? null,
      };
    } else {
      blocked.push(node.id);
      nodeStates[node.id] = {
        id: node.id,
        label: node.label,
        kind: 'derived',
        status: isInvalidated ? 'invalidated' : 'blocked',
        activeDeps,
        blockedBy,
        inputSignature: sig,
        whenDescription: node.when?.description ?? null,
      };
    }
  }

  return {
    packId,
    canonicalFacts,
    activeNodes,
    inactiveConditional,
    satisfied,
    satisfiedLeaves,
    missingLeaves,
    readyToPull,
    blocked,
    invalidated,
    reusedCached,
    deactivated,
    dirtySeeds: Array.from(dirtySeeds),
    nodeStates,
  };
}

/**
 * Creates or updates cache entries for satisfied leaves without disturbing untouched derived nodes.
 * @param {string} packId
 * @param {Record<string, unknown>} facts
 * @param {Record<string, import('./goal-solver.js').CacheEntry>} [prevCache]
 * @param {number} [revision]
 * @returns {Record<string, import('./goal-solver.js').CacheEntry>}
 */
export function commitFactsToCache(packId, facts, prevCache = {}, revision = 1) {
  const solved = solveGoalFrontier(packId, facts, prevCache);
  /** @type {Record<string, import('./goal-solver.js').CacheEntry>} */
  const nextCache = {};

  for (const [id, entry] of Object.entries(prevCache)) {
    if (solved.inactiveConditional.includes(id)) continue;
    if (solved.invalidated.includes(id)) continue;
    nextCache[id] = { ...entry };
  }

  for (const leafId of solved.satisfiedLeaves) {
    const state = solved.nodeStates[leafId];
    const existing = nextCache[leafId];
    if (existing && existing.inputSignature === state.inputSignature && !existing.stale) {
      nextCache[leafId] = existing;
    } else {
      nextCache[leafId] = {
        nodeId: leafId,
        value: solved.canonicalFacts[leafId],
        inputSignature: state.inputSignature,
        revision,
      };
    }
  }

  return nextCache;
}

/**
 * Deterministic structured synthesizer for derived nodes. Used by `/api/pull-goal-node`
 * and as deterministic fallback when browser Built-in AI is unavailable.
 *
 * @param {string} packId
 * @param {string} nodeId
 * @param {Record<string, unknown>} rawFacts
 * @param {Record<string, import('./goal-solver.js').CacheEntry>} [cache]
 * @returns {{ title: string, summary: string, fields: Record<string, unknown> }}
 */
export function synthesizeDerivedArtifact(packId, nodeId, rawFacts, cache = {}) {
  const facts = canonicalizeFacts(packId, rawFacts);
  const depVal = (/** @type {string} */ id) => cache[id]?.value;

  if (packId === 'book-trip') {
    switch (nodeId) {
      case 'flightEstimate':
        return {
          title: '1. Flight Route & Fare Band',
          summary: `Nonstop/1-stop corridor ${facts.origin} -> ${facts.destination} on ${facts.dates}. Estimated return band computed without pace or budget coupling.`,
          fields: {
            corridor: `${facts.origin} -> ${facts.destination}`,
            schedule: facts.dates,
            fareBand: facts.destination === 'Tokyo' ? 'GBP 780 - 1,040' : facts.destination === 'Paris' ? 'GBP 130 - 240' : 'GBP 420 - 890',
          },
        };
      case 'visaCheck':
        return {
          title: '2. Passport & Entry Compliance',
          summary: `International rule active (${facts.origin} -> ${facts.destination}). Passport valid until ${facts.passportExpiry} checked against destination entry requirements.`,
          fields: {
            route: `${facts.origin} -> ${facts.destination}`,
            passportExpiry: facts.passportExpiry,
            entryPolicy: facts.destination === 'Tokyo' ? 'Visa-free <= 90 days (e-Arrival card)' : facts.destination === 'Paris' ? 'Schengen 90/180 rule + ETIAS check' : 'Standard consular check',
          },
        };
      case 'itinerary': {
        const flight = /** @type {{ fields?: Record<string, unknown> } | undefined} */ (depVal('flightEstimate'));
        const visa = /** @type {{ fields?: Record<string, unknown> } | undefined} */ (depVal('visaCheck'));
        return {
          title: '3. Day-by-Day Trip Itinerary',
          summary: `Compiled ${facts.pace} itinerary for ${facts.origin} -> ${facts.destination} (${facts.dates}) under ceiling ${facts.budget}${facts.international ? ' with international clearance attached' : ' (domestic rules, visa branch skipped)'}.`,
          fields: {
            corridor: `${facts.origin} -> ${facts.destination}`,
            dates: facts.dates,
            budgetCeiling: facts.budget,
            pace: facts.pace,
            international: facts.international,
            fareBand: flight?.fields?.fareBand ?? 'estimated',
            entryPolicy: facts.international ? (visa?.fields?.entryPolicy ?? 'verified') : 'not-required-domestic',
          },
        };
      }
      default:
        break;
    }
  }

  if (packId === 'sev1-postmortem') {
    switch (nodeId) {
      case 'timelineSummary':
        return {
          title: '1. Detection & Impact Timeline',
          summary: `${facts.incidentId} on ${facts.affectedService}: ${facts.impactSummary}. Page fired after ${facts.detectionDelayMins}.`,
          fields: {
            incidentId: facts.incidentId,
            service: facts.affectedService,
            detectionDelay: facts.detectionDelayMins,
            impact: facts.impactSummary,
          },
        };
      case 'rootCauseAnalysis':
        return {
          title: '2. Root Cause & Recovery Path',
          summary: `Classified ${facts.affectedService} failure as ${facts.rootCauseCategory}; stabilized via ${facts.mitigationAction}.`,
          fields: {
            service: facts.affectedService,
            rootCauseCategory: facts.rootCauseCategory,
            mitigationAction: facts.mitigationAction,
          },
        };
      case 'complianceAddendum':
        return {
          title: '3. Regulatory & Security Addendum',
          summary: `Customer data exposure flagged for ${facts.incidentId}. DPA status: ${facts.dpaNotification}; sign-off: ${facts.securitySignoff}.`,
          fields: {
            incidentId: facts.incidentId,
            dpaNotification: facts.dpaNotification,
            securitySignoff: facts.securitySignoff,
          },
        };
      case 'actionItems':
        return {
          title: '4. Follow-Up Engineering Actions',
          summary: `Prevent recurrence of ${facts.rootCauseCategory} alongside automated verification around ${facts.mitigationAction}.`,
          fields: {
            category: facts.rootCauseCategory,
            guardrail: `Automated pre-deploy gate for ${facts.affectedService}`,
            mitigationAnchor: facts.mitigationAction,
          },
        };
      case 'executivePostmortem':
        return {
          title: '5. Final SEV-1 Postmortem Packet',
          summary: `Complete packet for ${facts.incidentId} (${facts.affectedService}): timeline, ${facts.rootCauseCategory} RCA, corrective actions${facts.customerDataExposed ? ', plus DPA/SecOps addendum' : ' (no PII exposure branch)'}.`,
          fields: {
            incidentId: facts.incidentId,
            customerDataExposed: facts.customerDataExposed,
            sectionsIncluded: facts.customerDataExposed
              ? ['timelineSummary', 'rootCauseAnalysis', 'complianceAddendum', 'actionItems']
              : ['timelineSummary', 'rootCauseAnalysis', 'actionItems'],
          },
        };
      default:
        break;
    }
  }

  if (packId === 'feature-launch') {
    switch (nodeId) {
      case 'rolloutPlan':
        return {
          title: '1. Traffic Ramp & Ownership',
          summary: `${facts.featureName} staged at ${facts.targetRolloutPct} initial traffic under ${facts.owningTeam}.`,
          fields: {
            featureName: facts.featureName,
            targetRolloutPct: facts.targetRolloutPct,
            owningTeam: facts.owningTeam,
          },
        };
      case 'observabilitySpec':
        return {
          title: '2. SLO & Automated Rollback Spec',
          summary: `Monitor ${facts.telemetryMetric} for ${facts.featureName}; trigger automated rollback on ${facts.rollbackTrigger}.`,
          fields: {
            telemetryMetric: facts.telemetryMetric,
            rollbackTrigger: facts.rollbackTrigger,
          },
        };
      case 'privacyComplianceGate':
        return {
          title: '3. PII Governance Clearance',
          summary: `PII branch active for ${facts.featureName}: review ${facts.privacyReviewId}, max retention ${facts.retentionPolicyDays} days.`,
          fields: {
            privacyReviewId: facts.privacyReviewId,
            retentionPolicyDays: facts.retentionPolicyDays,
          },
        };
      case 'canaryChecklist':
        return {
          title: '4. Canary Verification Checklist',
          summary: `Verified ${facts.targetRolloutPct} ramp (${facts.owningTeam}) paired with ${facts.telemetryMetric} and abort rule "${facts.rollbackTrigger}".`,
          fields: {
            rollout: facts.targetRolloutPct,
            slo: facts.telemetryMetric,
            abortRule: facts.rollbackTrigger,
          },
        };
      case 'launchGoNoGoPacket':
        return {
          title: '5. Final Launch Approval Packet',
          summary: `${facts.featureName} ready for ${facts.targetRolloutPct} launch under ${facts.owningTeam}${facts.collectsPii ? ` with privacy clearance ${facts.privacyReviewId}` : ' (no PII collection branch)'}.`,
          fields: {
            featureName: facts.featureName,
            collectsPii: facts.collectsPii,
            decision: 'GO',
          },
        };
      default:
        break;
    }
  }

  return {
    title: nodeId,
    summary: `Synthesized ${nodeId} from canonical facts.`,
    fields: facts,
  };
}

/**
 * Deterministic natural-language fact extractor + canonicalizer.
 * Extracts only unambiguous fields present in the intake prose.
 *
 * @param {string} packId
 * @param {string} text
 * @param {Record<string, unknown>} [prevFacts]
 * @returns {{ extractedFacts: Record<string, unknown>, canonicalFacts: Record<string, unknown>, diff: import('./goal-solver.js').CanonicalFactDiff }}
 */
export function extractFactsFromText(packId, text, prevFacts = {}) {
  const pack = getGoalPack(packId);
  const input = typeof text === 'string' ? text.trim() : '';
  /** @type {Record<string, unknown>} */
  const raw = {};

  if (packId === 'book-trip') {
    const routeMatch = input.match(/\b(?:fly\s+from|from|departing(?:\s+from)?|starting\s+at)\s+([A-Za-z][A-Za-z\s]{1,24}?)\s+(?:to|heading\s+(?:to|for)|->)\s+([A-Za-z][A-Za-z\s]{1,24}?)(?=\s+(?:on|for|with|in|budget|staying)\b|[,.;]|$)/i);
    if (routeMatch) {
      raw.origin = routeMatch[1];
      raw.destination = routeMatch[2];
    } else {
      const originSep = input.match(/\b(?:fly\s+from|departing(?:\s+from)?|starting\s+at|from)\s+([A-Za-z][A-Za-z\s]{1,24}?)(?=\s+(?:on|for|with|in|to|heading|->|budget|staying)\b|[,.;]|$)/i);
      const destSep = input.match(/\b(?:heading\s+(?:to|for)|flying\s+to|arriving\s+(?:at|in)|to)\s+([A-Za-z][A-Za-z\s]{1,24}?)(?=\s+(?:on|for|with|in|budget|staying)\b|[,.;]|$)/i);
      const originExplicit = input.match(/\borigin\s*:\s*([A-Za-z][A-Za-z\s]{1,24}?)(?=[,;\n]|$)/i);
      const destExplicit = input.match(/\bdestination\s*:\s*([A-Za-z][A-Za-z\s]{1,24}?)(?=[,;\n]|$)/i);
      if (originExplicit) raw.origin = originExplicit[1];
      else if (originSep) raw.origin = originSep[1];
      if (destExplicit) raw.destination = destExplicit[1];
      else if (destSep) raw.destination = destSep[1];
    }

    const dateSegment = input.match(
      /\b(?:on\s+)?((?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s*\d{4})?|\d{4}-\d{2}-\d{2})(?:[^.;]*?\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)[-\s]+(?:nights?|days?))?/i,
    );
    if (dateSegment) {
      raw.dates = dateSegment[2] ? `${dateSegment[1]} for ${dateSegment[2]} nights` : dateSegment[1];
    }

    const budgetMatch = input.match(
      /(?:budget|spend\s+cap|spending\s+limit|cap)\s*(?:of|is|:)?\s*([£$€]\s*[\d,]+(?:\.\d+)?|(?:GBP|USD|EUR)\s*[\d,]+(?:\.\d+)?|[\d,]+(?:\.\d+)?\s*(?:GBP|USD|EUR|pounds?|dollars?|euros?))|([£$€]\s*[\d,]+(?:\.\d+)?|[\d,]+(?:\.\d+)?\s*(?:GBP|USD|EUR|pounds?|dollars?|euros?))/i,
    );
    if (budgetMatch) {
      raw.budget = budgetMatch[1] ?? budgetMatch[2];
    }

    const paceMatch = input.match(/\b(?:pace\s*(?:is|:)?\s*)?(relaxed|balanced|packed)\b(?:\s+pace)?/i);
    if (paceMatch && /\bpace\b/i.test(input)) {
      raw.pace = paceMatch[1];
    }

    if (/\bdomestic\b/i.test(input) || /\binternational\s*:\s*false\b/i.test(input)) {
      raw.international = false;
    } else if (/\binternational\s*:\s*true\b/i.test(input) || /\binternational\s+(?:trip|travel|flight)\b/i.test(input)) {
      raw.international = true;
    }

    const passportMatch = input.match(/\bpassport(?:\s+expiry|\s+valid\s+until)?\s*[:=]?\s*(\d{4}-\d{2}-\d{2})/i);
    if (passportMatch) {
      raw.passportExpiry = passportMatch[1];
    }
  } else if (packId === 'sev1-postmortem') {
    const incMatch = input.match(/\b(INC-\d{4}-\d{3,6})\b/i);
    if (incMatch) raw.incidentId = incMatch[1].toUpperCase();

    const svcMatch = input.match(/\b(?:on|affected(?:\s+service)?\s*[:=]?)\s*([a-z0-9][a-z0-9-]{2,40})\b/i);
    if (svcMatch) raw.affectedService = svcMatch[1];

    const impactMatch = input.match(/(?:caused|with)\s+([^.;\n]+?\bfor\s+\d+\s*(?:m|mins?|minutes?|h|hours?))/i);
    if (impactMatch) raw.impactSummary = impactMatch[1].trim();

    const detectMatch = input.match(/\b(?:detected\s+after|detection(?:\s+latency)?\s*(?:was|is|:)?)\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:mins?|minutes?|m)\b/i);
    if (detectMatch) raw.detectionDelayMins = `${detectMatch[1]} mins`;

    const mitMatch = input.match(/\b(?:mitigated\s+by|mitigation)\s+([^.;\n]+)/i);
    if (mitMatch) {
      const m = mitMatch[1].trim().replace(/^(?:rolling|rolled)\s+back/i, 'Rolled back');
      raw.mitigationAction = m;
    }

    const rcaMatch = input.match(/\b(config-drift|capacity-exhaustion|dependency-failure|bad-deploy)\b/i);
    if (rcaMatch) raw.rootCauseCategory = rcaMatch[1].toLowerCase();

    if (/\b(?:no\s+customer\s+data\s+exposed|customerDataExposed\s*[:=]\s*false)\b/i.test(input)) {
      raw.customerDataExposed = false;
    } else if (/\b(?:customer\s+data\s+exposed|customerDataExposed\s*[:=]\s*true)\b/i.test(input)) {
      raw.customerDataExposed = true;
    }

    const dpaMatch = input.match(/\b(72h-clock-started|not-applicable-redacted|pending-counsel)\b/i);
    if (dpaMatch) raw.dpaNotification = dpaMatch[1].toLowerCase();

    const secMatch = input.match(/\bsign-?off\s*[:=]\s*([^.;\n]+)/i);
    if (secMatch) raw.securitySignoff = secMatch[1].trim();
  } else if (packId === 'feature-launch') {
    const featMatch = input.match(/^(?:Launch|Feature)\s+(.+?)\s+(?:owned\s+by|from\s+team)\s+/i);
    if (featMatch) raw.featureName = featMatch[1].trim();

    const teamMatch = input.match(/\b(?:owned\s+by|from\s+team)\s+([A-Za-z0-9][A-Za-z0-9\s-]{1,36}?)(?=\s+(?:at|targeting)\b|[,.;]|$)/i);
    if (teamMatch) raw.owningTeam = teamMatch[1].trim();

    const rolloutMatch = input.match(/\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s+rollout\b/i);
    if (rolloutMatch) raw.targetRolloutPct = `${rolloutMatch[1]}%`;

    const metricMatch = input.match(/\b(?:Metric|telemetry)\s+([^.;\n]+?)(?=\s+and\s+rollback|;|\n|$)/i);
    if (metricMatch) raw.telemetryMetric = metricMatch[1].trim();

    const rollbackMatch = input.match(/\brollback\s+(?:if|on)\s+([^.;\n]+)/i);
    if (rollbackMatch) raw.rollbackTrigger = rollbackMatch[1].trim();

    if (/\b(?:no\s+pii|collectsPii\s*[:=]\s*false)\b/i.test(input)) {
      raw.collectsPii = false;
    } else if (/\b(?:collects\s+pii|collectsPii\s*[:=]\s*true)\b/i.test(input)) {
      raw.collectsPii = true;
    }

    const privMatch = input.match(/\b(PRIV-\d{4}-\d{2,6})\b/i);
    if (privMatch) raw.privacyReviewId = privMatch[1].toUpperCase();

    const ttlMatch = input.match(/\bretention\s*[:=]?\s*(7|30|90)\s*days?\b/i);
    if (ttlMatch) raw.retentionPolicyDays = ttlMatch[1];
  }

  // Filter strictly to declared leaf nodes and canonicalize.
  /** @type {Record<string, unknown>} */
  const extractedFacts = {};
  for (const node of pack.nodes) {
    if (node.kind !== 'leaf') continue;
    if (Object.hasOwn(raw, node.id)) {
      const val = canonicalizeFact(node, raw[node.id]);
      if (isFactPresent(val)) extractedFacts[node.id] = val;
    }
  }

  // Merge extracted facts onto prevFacts only when comparing diff if prevFacts already held non-overlapping leaves,
  // or compute pure extracted diff directly.
  const mergedNext = { ...prevFacts, ...extractedFacts };
  const diff = canonicalFactDiff(packId, prevFacts, mergedNext);

  return {
    extractedFacts,
    canonicalFacts: diff.canonicalNext,
    diff,
  };
}
