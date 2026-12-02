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
  ['osaka', 'Osaka'],
  ['kix', 'Osaka'],
  ['itm', 'Osaka'],
  ['kyoto', 'Kyoto'],
  ['seoul', 'Seoul'],
  ['icn', 'Seoul'],
  ['singapore', 'Singapore'],
  ['sin', 'Singapore'],
  ['sydney', 'Sydney'],
  ['syd', 'Sydney'],
  ['amsterdam', 'Amsterdam'],
  ['ams', 'Amsterdam'],
  ['madrid', 'Madrid'],
  ['mad', 'Madrid'],
  ['rome', 'Rome'],
  ['fco', 'Rome'],
  ['dublin', 'Dublin'],
  ['dub', 'Dublin'],
  ['toronto', 'Toronto'],
  ['yyz', 'Toronto'],
  ['los angeles', 'Los Angeles'],
  ['lax', 'Los Angeles'],
  ['chicago', 'Chicago'],
  ['ord', 'Chicago'],
  ['boston', 'Boston'],
  ['bos', 'Boston'],
  ['lisbon', 'Lisbon'],
  ['lis', 'Lisbon'],
  ['zurich', 'Zurich'],
  ['zrh', 'Zurich'],
  ['munich', 'Munich'],
  ['muc', 'Munich'],
  ['barcelona', 'Barcelona'],
  ['bcn', 'Barcelona'],
]);

const CITY_PARAPHRASE_CODES = new Map([
  ['London', 'LHR'],
  ['Tokyo', 'NRT'],
  ['Paris', 'CDG'],
  ['New York', 'JFK'],
  ['San Francisco', 'SFO'],
  ['Berlin', 'BER'],
  ['Edinburgh', 'EDI'],
  ['Manchester', 'MAN'],
  ['Osaka', 'KIX'],
  ['Seoul', 'ICN'],
  ['Singapore', 'SIN'],
  ['Sydney', 'SYD'],
  ['Amsterdam', 'AMS'],
  ['Madrid', 'MAD'],
  ['Rome', 'FCO'],
  ['Dublin', 'DUB'],
  ['Toronto', 'YYZ'],
  ['Los Angeles', 'LAX'],
  ['Chicago', 'ORD'],
  ['Boston', 'BOS'],
  ['Lisbon', 'LIS'],
  ['Zurich', 'ZRH'],
  ['Munich', 'MUC'],
  ['Barcelona', 'BCN'],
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

const MONTH_NAMES = new Map([
  ['01', 'January'],
  ['02', 'February'],
  ['03', 'March'],
  ['04', 'April'],
  ['05', 'May'],
  ['06', 'June'],
  ['07', 'July'],
  ['08', 'August'],
  ['09', 'September'],
  ['10', 'October'],
  ['11', 'November'],
  ['12', 'December'],
]);

const WORD_NUMBERS = new Map([
  ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5],
  ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9], ['ten', 10],
  ['eleven', 11], ['twelve', 12], ['thirteen', 13], ['fourteen', 14],
]);

const NUMBER_TO_WORD = new Map([
  [1, 'one'], [2, 'two'], [3, 'three'], [4, 'four'], [5, 'five'],
  [6, 'six'], [7, 'seven'], [8, 'eight'], [9, 'nine'], [10, 'ten'],
  [11, 'eleven'], [12, 'twelve'], [13, 'thirteen'], [14, 'fourteen'],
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
  const isoMatch = cleaned.match(
    /^(\d{4}-\d{2}-\d{2})\s*(?:\/|\(|for)?\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)\s*(?:nights?|days?|n|d)\)?$/i,
  );
  if (isoMatch) {
    const dur = parseDurationCount(isoMatch[2]);
    if (dur !== null) {
      return `${isoMatch[1]} (${dur} nights)`;
    }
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

  const durationOnly = cleaned.match(
    /^(?:for\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)[-\s]+(?:nights?|days?)$/i,
  );
  if (durationOnly) {
    const dur = parseDurationCount(durationOnly[1]);
    if (dur !== null) return `${dur} nights`;
  }

  return cleaned;
}

/**
 * @param {string} raw
 * @returns {string}
 */
function normalizeDuration(raw) {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const m = cleaned.match(
    /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)\s*(?:mins?|minutes?|m)$/i,
  );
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

export class GoalCycleError extends Error {
  /**
   * @param {string[][]} cycles
   * @param {string} [packId]
   */
  constructor(cycles, packId = '') {
    const formatted = cycles.map((c) => c.join(' -> ')).join('; ');
    super(`Cyclic goal dependency detected${packId ? ` in pack "${packId}"` : ''}: ${formatted}`);
    this.name = 'GoalCycleError';
    /** @type {'GOAL_CYCLE_DETECTED'} */
    this.code = 'GOAL_CYCLE_DETECTED';
    this.cycles = cycles;
    this.packId = packId;
  }
}

/**
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @returns {import('./goal-solver.js').GoalPack}
 */
export function getGoalPack(packIdOrPack) {
  if (typeof packIdOrPack === 'object' && packIdOrPack !== null && Array.isArray(packIdOrPack.nodes)) {
    return packIdOrPack;
  }
  const pack = typeof packIdOrPack === 'string' ? GOAL_PACKS[packIdOrPack] : undefined;
  if (!pack) {
    throw new Error(`Unknown goal pack: ${String(packIdOrPack)}`);
  }
  return pack;
}

/**
 * Detects directed dependency cycles across active nodes in a goal pack.
 * Returns an array of cycle paths (e.g. [['nodeA', 'nodeB', 'nodeA']]).
 *
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {Set<string>} [activeSet]
 * @returns {string[][]}
 */
export function detectGoalCycles(packIdOrPack, activeSet) {
  const pack = getGoalPack(packIdOrPack);
  const allowed = activeSet ?? new Set(pack.nodes.map((n) => n.id));
  /** @type {Map<string, string[]>} */
  const edges = new Map();
  for (const node of pack.nodes) {
    if (!allowed.has(node.id)) continue;
    /** @type {string[]} */
    const deps = [];
    if (Array.isArray(node.deps)) {
      for (const depId of node.deps) {
        if (allowed.has(depId)) deps.push(depId);
      }
    }
    if (node.when?.factKey && allowed.has(node.when.factKey) && !deps.includes(node.when.factKey)) {
      deps.push(node.when.factKey);
    }
    edges.set(node.id, deps);
  }

  /** @type {Map<string, number>} */
  const color = new Map(); // 0=unvisited, 1=visiting, 2=visited
  /** @type {string[]} */
  const stack = [];
  /** @type {string[][]} */
  const cycles = [];
  /** @type {Set<string>} */
  const seenSignatures = new Set();

  /**
   * @param {string} nodeId
   */
  const dfs = (nodeId) => {
    color.set(nodeId, 1);
    stack.push(nodeId);
    const neighbors = edges.get(nodeId) ?? [];
    for (const nextId of neighbors) {
      const state = color.get(nextId) ?? 0;
      if (state === 1) {
        const idx = stack.indexOf(nextId);
        if (idx !== -1) {
          const cycle = [...stack.slice(idx), nextId];
          const sig = cycle.join('->');
          if (!seenSignatures.has(sig)) {
            seenSignatures.add(sig);
            cycles.push(cycle);
          }
        }
      } else if (state === 0) {
        dfs(nextId);
      }
    }
    stack.pop();
    color.set(nodeId, 2);
  };

  for (const nodeId of edges.keys()) {
    if ((color.get(nodeId) ?? 0) === 0) {
      dfs(nodeId);
    }
  }

  return cycles;
}

/**
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {Record<string, unknown>} rawFacts
 * @returns {Record<string, unknown>}
 */
export function canonicalizeFacts(packIdOrPack, rawFacts = {}) {
  const pack = getGoalPack(packIdOrPack);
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
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {Record<string, unknown>} prevFacts
 * @param {Record<string, unknown>} nextFacts
 * @returns {import('./goal-solver.js').CanonicalFactDiff}
 */
export function canonicalFactDiff(packIdOrPack, prevFacts = {}, nextFacts = {}) {
  const pack = getGoalPack(packIdOrPack);
  const canonicalPrev = canonicalizeFacts(pack, prevFacts);
  const canonicalNext = canonicalizeFacts(pack, nextFacts);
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
 * Throws GoalCycleError when cyclic dependencies are encountered.
 *
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {string} nodeId
 * @param {Record<string, unknown>} canonicalFacts
 * @param {Set<string>} activeSet
 * @param {Map<string, string>} [memo]
 * @param {Set<string>} [visiting]
 * @returns {string}
 */
export function computeNodeInputSignature(
  packIdOrPack,
  nodeId,
  canonicalFacts,
  activeSet,
  memo = new Map(),
  visiting = new Set(),
) {
  const existing = memo.get(nodeId);
  if (existing) return existing;

  const pack = getGoalPack(packIdOrPack);
  const node = pack.nodes.find((n) => n.id === nodeId);
  if (!node) return `missing:${nodeId}`;

  if (visiting.has(nodeId)) {
    const trail = Array.from(visiting);
    const startIdx = trail.indexOf(nodeId);
    const cycle = [...trail.slice(startIdx === -1 ? 0 : startIdx), nodeId];
    throw new GoalCycleError([cycle], pack.id);
  }

  if (node.kind === 'leaf') {
    const val = Object.hasOwn(canonicalFacts, node.id) ? canonicalFacts[node.id] : null;
    const sig = `leaf:${node.id}=${JSON.stringify(val)}`;
    memo.set(nodeId, sig);
    return sig;
  }

  visiting.add(nodeId);
  try {
    const activeDeps = (node.deps ?? []).filter((depId) => activeSet.has(depId));
    const depParts = activeDeps.map(
      (depId) => `${depId}=>${computeNodeInputSignature(pack, depId, canonicalFacts, activeSet, memo, visiting)}`,
    );
    const sig = `derived:${node.id}[${depParts.join('|')}]`;
    memo.set(nodeId, sig);
    return sig;
  } finally {
    visiting.delete(nodeId);
  }
}

/**
 * Solves the active constraint frontier, conditional predicates, transitive invalidations,
 * and progressive unlock eligibility for a goal pack.
 * Throws GoalCycleError when cyclic dependencies are detected in the active graph.
 *
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {Record<string, unknown>} facts
 * @param {Record<string, import('./goal-solver.js').CacheEntry>} [cache]
 * @param {string | string[]} [changedKey]
 * @returns {import('./goal-solver.js').GoalFrontierResult}
 */
export function solveGoalFrontier(packIdOrPack, facts = {}, cache = {}, changedKey = undefined) {
  const pack = getGoalPack(packIdOrPack);
  const packId = pack.id;
  const canonicalFacts = canonicalizeFacts(pack, facts);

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

  const cycles = detectGoalCycles(pack, activeSet);
  if (cycles.length > 0) {
    throw new GoalCycleError(cycles, packId);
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
      computeNodeInputSignature(pack, node.id, canonicalFacts, activeSet, signatureMemo),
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
    cycles: [],
    nodeStates,
  };
}

/**
 * Creates or updates cache entries for satisfied leaves without disturbing untouched derived nodes.
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {Record<string, unknown>} facts
 * @param {Record<string, import('./goal-solver.js').CacheEntry>} [prevCache]
 * @param {number} [revision]
 * @returns {Record<string, import('./goal-solver.js').CacheEntry>}
 */
export function commitFactsToCache(packIdOrPack, facts, prevCache = {}, revision = 1) {
  const solved = solveGoalFrontier(packIdOrPack, facts, prevCache);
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
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {string} nodeId
 * @param {Record<string, unknown>} rawFacts
 * @param {Record<string, import('./goal-solver.js').CacheEntry>} [cache]
 * @returns {{ title: string, summary: string, fields: Record<string, unknown> }}
 */
export function synthesizeDerivedArtifact(packIdOrPack, nodeId, rawFacts, cache = {}) {
  const pack = getGoalPack(packIdOrPack);
  const packId = pack.id;
  const facts = canonicalizeFacts(pack, rawFacts);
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
 * Merges newly extracted leaf facts with previous canonical facts while respecting fact provenance:
 * - Previously extracted facts (`source === 'extracted'`) absent from the new extraction are cleared.
 * - Human-entered facts (`source === 'human'`) are preserved; disagreements are surfaced as conflicts
 *   without overwriting human input.
 * - Previous facts without recorded provenance are preserved if absent from the new extraction
 *   (preserving backward compatibility for callers that omit `prevSources`).
 *
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {Record<string, unknown>} [prevFacts]
 * @param {Record<string, unknown>} [rawExtractedFacts]
 * @param {Record<string, import('./goal-solver.js').FactSource>} [prevSources]
 * @returns {import('./goal-solver.js').FactExtractionResult}
 */
export function mergeExtractedFactsWithProvenance(
  packIdOrPack,
  prevFacts = {},
  rawExtractedFacts = {},
  prevSources = {},
) {
  const pack = getGoalPack(packIdOrPack);
  const canonicalPrev = canonicalizeFacts(pack, prevFacts);

  /** @type {Record<string, unknown>} */
  const extractedFacts = {};
  for (const node of pack.nodes) {
    if (node.kind !== 'leaf') continue;
    if (Object.hasOwn(rawExtractedFacts, node.id)) {
      const val = canonicalizeFact(node, rawExtractedFacts[node.id]);
      if (isFactPresent(val)) extractedFacts[node.id] = val;
    }
  }

  /** @type {Record<string, unknown>} */
  const mergedNext = {};
  /** @type {Record<string, import('./goal-solver.js').FactSource>} */
  const factSources = {};
  /** @type {import('./goal-solver.js').FactConflict[]} */
  const conflicts = [];
  /** @type {string[]} */
  const clearedKeys = [];

  for (const node of pack.nodes) {
    if (node.kind !== 'leaf') continue;
    const key = node.id;
    const hadPrev = Object.hasOwn(canonicalPrev, key);
    const hasExt = Object.hasOwn(extractedFacts, key);
    const prevSource = Object.hasOwn(prevSources, key) ? prevSources[key] : undefined;

    if (prevSource === 'human' && hadPrev) {
      mergedNext[key] = canonicalPrev[key];
      factSources[key] = 'human';
      if (hasExt && extractedFacts[key] !== canonicalPrev[key]) {
        conflicts.push({
          key,
          humanValue: canonicalPrev[key],
          extractedValue: extractedFacts[key],
          resolution: 'preserved-human',
        });
      }
      continue;
    }

    if (prevSource === 'extracted' && hadPrev) {
      if (hasExt) {
        mergedNext[key] = extractedFacts[key];
        factSources[key] = 'extracted';
      } else {
        clearedKeys.push(key);
      }
      continue;
    }

    if (hasExt) {
      mergedNext[key] = extractedFacts[key];
      factSources[key] = 'extracted';
    } else if (hadPrev) {
      mergedNext[key] = canonicalPrev[key];
      factSources[key] = 'human';
    }
  }

  const diff = canonicalFactDiff(pack, canonicalPrev, mergedNext);

  return {
    extractedFacts,
    canonicalFacts: diff.canonicalNext,
    factSources,
    conflicts,
    clearedKeys,
    diff,
  };
}

/**
 * Deterministic natural-language fact extractor + canonicalizer with provenance tracking.
 * Extracts only unambiguous fields present in the intake prose.
 *
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {string} text
 * @param {Record<string, unknown>} [prevFacts]
 * @param {Record<string, import('./goal-solver.js').FactSource>} [prevSources]
 * @returns {import('./goal-solver.js').FactExtractionResult}
 */
export function extractFactsFromText(packIdOrPack, text, prevFacts = {}, prevSources = {}) {
  const pack = getGoalPack(packIdOrPack);
  const packId = pack.id;
  const input = typeof text === 'string' ? text.trim() : '';
  /** @type {Record<string, unknown>} */
  const raw = {};

  if (packId === 'book-trip') {
    const routeMatch = input.match(
      /\b(?:fly(?:ing)?(?:\s+from)?|from|departing(?:\s+from)?|starting\s+at)\s+([A-Za-z][A-Za-z\s]{1,24}?)\s+(?:to|heading\s+(?:to|for)|->)\s+([A-Za-z][A-Za-z\s]{1,24}?)(?=\s+(?:on|for|with|in|budget|staying)\b|[,.;]|$)/i,
    );
    if (routeMatch) {
      raw.origin = routeMatch[1];
      raw.destination = routeMatch[2];
    } else {
      const originSep = input.match(
        /\b(?:fly(?:ing)?\s+from|departing(?:\s+from)?|starting\s+at|from)\s+([A-Za-z][A-Za-z\s]{1,24}?)(?=\s+(?:on|for|with|in|to|heading|->|budget|staying)\b|[,.;]|$)/i,
      );
      const destSep = input.match(
        /\b(?:heading\s+(?:to|for)|flying\s+to|arriving\s+(?:at|in)|to)\s+([A-Za-z][A-Za-z\s]{1,24}?)(?=\s+(?:on|for|with|in|budget|staying)\b|[,.;]|$)/i,
      );
      const originExplicit = input.match(/\borigin\s*:\s*([A-Za-z][A-Za-z\s]{1,24}?)(?=[,;\n]|$)/i);
      const destExplicit = input.match(/\bdestination\s*:\s*([A-Za-z][A-Za-z\s]{1,24}?)(?=[,;\n]|$)/i);
      if (originExplicit) raw.origin = originExplicit[1];
      else if (originSep) raw.origin = originSep[1];
      if (destExplicit) raw.destination = destExplicit[1];
      else if (destSep) raw.destination = destSep[1];
    }

    const stayInCity = input.match(
      /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)[-\s]+(?:nights?|days?)\s+in\s+([A-Za-z][A-Za-z\s]{1,24}?)(?=\s+(?:on|from|with|budget|starting|departing|for)\b|[,.;]|$)/i,
    );
    if (stayInCity && !raw.destination) {
      raw.destination = stayInCity[2];
    }

    const dateSegment = input.match(
      /\b(?:on\s+)?((?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s*\d{4})?|\d{4}-\d{2}-\d{2})(?:[^.;]*?\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)[-\s]+(?:nights?|days?))?/i,
    );
    if (dateSegment) {
      const dur = dateSegment[2] ?? stayInCity?.[1];
      raw.dates = dur ? `${dateSegment[1]} for ${dur} nights` : dateSegment[1];
    } else if (stayInCity) {
      raw.dates = `${stayInCity[1]} nights`;
    } else {
      const durationStandalone = input.match(
        /\bfor\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)[-\s]+(?:nights?|days?)\b/i,
      );
      if (durationStandalone) {
        raw.dates = `${durationStandalone[1]} nights`;
      }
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

    const impactMatch = input.match(
      /(?:caused|with|impact\s*[:=])\s+([^\n;]+?)(?=\.(?:\s|$)|;|\n|,\s*(?:detected|detection)|$)/i,
    );
    if (impactMatch) raw.impactSummary = impactMatch[1].trim();

    const detectMatch = input.match(
      /\b(?:detected\s+after|detection(?:\s+latency)?\s*(?:was|is|:)?)\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)\s*(?:mins?|minutes?|m)\b/i,
    );
    if (detectMatch) raw.detectionDelayMins = `${detectMatch[1]} mins`;

    const mitMatch = input.match(/\b(?:mitigated\s+by|mitigation(?:\s*[:=])?)\s+([^\n;]+?)(?=\.(?:\s|$)|;|\n|$)/i);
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

    const secMatch = input.match(/\bsign-?off\s*[:=]\s*([^\n;]+?)(?=\s*;|\.$|\n|$)/i);
    if (secMatch) raw.securitySignoff = secMatch[1].trim();
  } else if (packId === 'feature-launch') {
    const featMatch = input.match(/\b(?:Launch|Feature)\s+(.+?)\s+(?:owned\s+by|from\s+team)\s+/i);
    if (featMatch) raw.featureName = featMatch[1].trim();

    const teamMatch = input.match(
      /\b(?:owned\s+by|from\s+team)\s+([A-Za-z0-9][A-Za-z0-9\s-]{1,40}?)(?=\s+(?:at|targeting|with)\b|[,.;]|$)/i,
    );
    if (teamMatch) raw.owningTeam = teamMatch[1].trim();

    const rolloutMatch = input.match(/\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s+rollout\b/i);
    if (rolloutMatch) raw.targetRolloutPct = `${rolloutMatch[1]}%`;

    const metricMatch = input.match(/\b(?:Metric|telemetry)\s*[:=]?\s*([^\n;]+?)(?=\s+and\s+rollback|;|\.(?:\s|$)|\n|$)/i);
    if (metricMatch) raw.telemetryMetric = metricMatch[1].trim();

    const rollbackMatch = input.match(/\brollback\s+(?:if|on)\s+([^\n;]+?)(?=;|\.(?:\s|$)|\n|$)/i);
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

  return mergeExtractedFactsWithProvenance(pack, prevFacts, raw, prevSources);
}

/**
 * Formats a canonical date string into paraphrased prose that canonicalizes back identically.
 * @param {string} canonicalDates
 * @returns {string}
 */
function paraphraseDates(canonicalDates) {
  const iso = canonicalDates.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s*\((\d+)\s*nights?\))?$/i);
  if (iso) {
    const year = iso[1];
    const monthName = MONTH_NAMES.get(iso[2]) ?? iso[2];
    const dayNum = Number.parseInt(iso[3], 10);
    const yearPart = year === '2026' ? '' : ` ${year}`;
    if (iso[4]) {
      const n = Number.parseInt(iso[4], 10);
      const countText = NUMBER_TO_WORD.get(n) ?? String(n);
      return `on ${dayNum} ${monthName}${yearPart} for ${countText} nights`;
    }
    return `on ${dayNum} ${monthName}${yearPart}`;
  }
  const durOnly = canonicalDates.match(/^(\d+)\s*nights?$/i);
  if (durOnly) {
    const n = Number.parseInt(durOnly[1], 10);
    const countText = NUMBER_TO_WORD.get(n) ?? String(n);
    return `for ${countText} nights`;
  }
  return `on ${canonicalDates}`;
}

/**
 * Formats a canonical currency string into paraphrased prose that canonicalizes back identically.
 * @param {string} canonicalCurrency
 * @returns {string}
 */
function paraphraseCurrency(canonicalCurrency) {
  const m = canonicalCurrency.match(/^(GBP|USD|EUR)\s+([\d]+(?:\.\d+)?)$/i);
  if (m) {
    const code = m[1].toUpperCase();
    const numeric = Number(m[2]);
    const formatted = Number.isFinite(numeric) ? numeric.toLocaleString('en-US') : m[2];
    return `${formatted} ${code} spend cap`;
  }
  return `spend cap ${canonicalCurrency}`;
}

/**
 * Formats a canonical duration string into paraphrased prose (e.g. "4 mins" -> "four minutes").
 * @param {string} canonicalDuration
 * @returns {string}
 */
function paraphraseDuration(canonicalDuration) {
  const m = canonicalDuration.match(/^(\d+)\s*mins?$/i);
  if (m) {
    const n = Number.parseInt(m[1], 10);
    const word = NUMBER_TO_WORD.get(n);
    return `${word ?? n} minutes`;
  }
  return canonicalDuration;
}

/**
 * Dynamically generates paraphrased prose reflecting the current canonical facts for any goal pack
 * so re-extracting paraphrased prose yields 0 canonical changes and 0 invalidations even after user edits.
 *
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {Record<string, unknown>} [rawFacts]
 * @returns {string}
 */
export function buildParaphraseForCurrentFacts(packIdOrPack, rawFacts = {}) {
  const pack = getGoalPack(packIdOrPack);
  const packId = pack.id;
  const facts = canonicalizeFacts(pack, rawFacts);

  if (packId === 'book-trip') {
    /** @type {string[]} */
    const clauses = [];
    const origin = typeof facts.origin === 'string'
      ? (CITY_PARAPHRASE_CODES.get(facts.origin) ?? facts.origin)
      : '';
    const dest = typeof facts.destination === 'string'
      ? (CITY_PARAPHRASE_CODES.get(facts.destination) ?? facts.destination)
      : '';
    const datesPhrase = typeof facts.dates === 'string' ? paraphraseDates(facts.dates) : '';
    const budgetPhrase = typeof facts.budget === 'string' ? paraphraseCurrency(facts.budget) : '';

    if (origin && datesPhrase) {
      clauses.push(`Departing ${origin} ${datesPhrase}`);
    } else if (origin) {
      clauses.push(`Departing ${origin}`);
    } else if (datesPhrase) {
      clauses.push(`Scheduled ${datesPhrase}`);
    }

    if (dest && budgetPhrase) {
      clauses.push(`heading to ${dest} with a ${budgetPhrase}`);
    } else if (dest) {
      clauses.push(`heading to ${dest}`);
    } else if (budgetPhrase) {
      clauses.push(`with a ${budgetPhrase}`);
    }

    if (typeof facts.pace === 'string') {
      clauses.push(`${facts.pace} pace`);
    }
    if (typeof facts.international === 'boolean') {
      clauses.push(facts.international ? 'international travel' : 'domestic trip');
    }
    if (typeof facts.passportExpiry === 'string') {
      clauses.push(`passport valid until ${facts.passportExpiry}`);
    }

    if (clauses.length === 0) return pack.paraphrasedIntake;
    return `${clauses.join(', ')}.`;
  }

  if (packId === 'sev1-postmortem') {
    /** @type {string[]} */
    const headParts = [];
    if (typeof facts.incidentId === 'string') {
      headParts.push(`SEV-1 ${facts.incidentId}`);
    }
    if (typeof facts.affectedService === 'string') {
      headParts.push(`affected ${facts.affectedService}`);
    }
    if (typeof facts.impactSummary === 'string') {
      headParts.push(`with ${facts.impactSummary}`);
    }

    /** @type {string[]} */
    const segments = [];
    if (headParts.length > 0) segments.push(headParts.join(' '));

    if (typeof facts.detectionDelayMins === 'string') {
      segments.push(`detection latency was ${paraphraseDuration(facts.detectionDelayMins)}`);
    }
    if (typeof facts.mitigationAction === 'string') {
      const mit = facts.mitigationAction.startsWith('Rolled back ')
        ? `rolled back ${facts.mitigationAction.slice('Rolled back '.length)}`
        : `: ${facts.mitigationAction}`;
      segments.push(`mitigation ${mit}`);
    }
    if (typeof facts.rootCauseCategory === 'string') {
      segments.push(`root cause ${facts.rootCauseCategory}`);
    }
    if (typeof facts.customerDataExposed === 'boolean') {
      segments.push(`customerDataExposed: ${String(facts.customerDataExposed)}`);
    }
    if (typeof facts.dpaNotification === 'string') {
      segments.push(`DPA ${facts.dpaNotification}`);
    }
    if (typeof facts.securitySignoff === 'string') {
      segments.push(`sign-off: ${facts.securitySignoff}`);
    }

    if (segments.length === 0) return pack.paraphrasedIntake;
    return `${segments.join('; ')}.`;
  }

  if (packId === 'feature-launch') {
    /** @type {string[]} */
    const leadParts = [];
    if (typeof facts.featureName === 'string' && typeof facts.owningTeam === 'string') {
      leadParts.push(`Feature ${facts.featureName} from team ${facts.owningTeam}`);
    } else if (typeof facts.owningTeam === 'string') {
      leadParts.push(`From team ${facts.owningTeam}`);
    }
    if (typeof facts.targetRolloutPct === 'string') {
      const num = facts.targetRolloutPct.replace(/%$/, '');
      leadParts.push(`targeting ${num} percent rollout`);
    }

    /** @type {string[]} */
    const segments = [];
    if (leadParts.length > 0) segments.push(leadParts.join(' '));
    if (typeof facts.telemetryMetric === 'string') {
      segments.push(`telemetry ${facts.telemetryMetric}`);
    }
    if (typeof facts.rollbackTrigger === 'string') {
      segments.push(`rollback on ${facts.rollbackTrigger}`);
    }
    if (typeof facts.collectsPii === 'boolean') {
      segments.push(`collectsPii: ${String(facts.collectsPii)}`);
    }
    if (typeof facts.privacyReviewId === 'string') {
      segments.push(`privacy review ${facts.privacyReviewId}`);
    }
    if (typeof facts.retentionPolicyDays === 'string') {
      segments.push(`retention: ${facts.retentionPolicyDays} days`);
    }

    if (segments.length === 0) return pack.paraphrasedIntake;
    return `${segments.join('; ')}.`;
  }

  return pack.paraphrasedIntake;
}

/**
 * Compiles a live WebMCP (`navigator.modelContext`) tool definition and JSON Schema
 * strictly from `solved.missingLeaves`, omitting every already-satisfied and conditional-inactive leaf.
 *
 * @param {import('./goal-solver.js').GoalPackInput} packIdOrPack
 * @param {import('./goal-solver.js').GoalFrontierResult} solved
 * @returns {import('./goal-solver.js').WebMcpToolSchema}
 */
export function compileFrontierWebMcpSchema(packIdOrPack, solved) {
  const pack = getGoalPack(packIdOrPack);
  const allLeafNodes = pack.nodes.filter((n) => n.kind === 'leaf');
  const activeLeafCount = allLeafNodes.filter((n) => solved.activeNodes.includes(n.id)).length;

  /** @type {Record<string, import('./goal-solver.js').WebMcpSchemaProperty>} */
  const properties = {};
  /** @type {string[]} */
  const required = [];

  for (const leafId of solved.missingLeaves) {
    const node = pack.nodes.find((n) => n.id === leafId && n.kind === 'leaf');
    if (!node) continue;

    if (node.inputType === 'boolean') {
      properties[node.id] = {
        type: 'boolean',
        title: node.label,
        description: node.helpText,
      };
    } else if (node.inputType === 'select' && node.options?.length) {
      properties[node.id] = {
        type: 'string',
        title: node.label,
        description: node.helpText,
        enum: [...node.options],
      };
    } else {
      /** @type {import('./goal-solver.js').WebMcpSchemaProperty} */
      const prop = {
        type: 'string',
        title: node.label,
        description: node.helpText,
        minLength: 1,
      };
      if (node.placeholder) {
        prop.examples = [node.placeholder.replace(/^e\.g\.\s*/i, '')];
      }
      properties[node.id] = prop;
    }

    required.push(node.id);
  }

  const toolSlug = pack.id.replace(/[^a-z0-9]+/gi, '_');
  const omittedFieldCount = Math.max(0, allLeafNodes.length - required.length);

  return {
    name: `supply_missing_${toolSlug}_facts`,
    description: required.length > 0
      ? `Supply only the ${required.length} unsatisfied frontier leaf input(s) for "${pack.title}": ${required.join(', ')}.`
      : `All active leaf inputs for "${pack.title}" are already satisfied (0 missing frontier fields).`,
    inputSchema: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    },
    frontierMeta: {
      packId: pack.id,
      missingLeaves: [...solved.missingLeaves],
      satisfiedLeaves: [...solved.satisfiedLeaves],
      activeLeafCount,
      staticLeafCount: allLeafNodes.length,
      omittedFieldCount,
    },
  };
}
