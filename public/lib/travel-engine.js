/**
 * Pure ESM natural-language travel parser, action matcher, cache-reuse differ,
 * provenance-pinning reconciler, and WebMCP schema compiler for Meridian Travel.
 * Zero DOM dependencies — shared across browser UI and Node tests.
 */

/**
 * @typedef {import('./travel-engine.d.ts').TravelIntentId} TravelIntentId
 * @typedef {import('./travel-engine.d.ts').TravelFactSource} TravelFactSource
 * @typedef {import('./travel-engine.d.ts').TravelFieldDef} TravelFieldDef
 * @typedef {import('./travel-engine.d.ts').TravelPreset} TravelPreset
 * @typedef {import('./travel-engine.d.ts').TravelState} TravelState
 * @typedef {import('./travel-engine.d.ts').TravelConflict} TravelConflict
 * @typedef {import('./travel-engine.d.ts').FlightOption} FlightOption
 * @typedef {import('./travel-engine.d.ts').HolidayOption} HolidayOption
 * @typedef {import('./travel-engine.d.ts').BookingRecord} BookingRecord
 * @typedef {import('./travel-engine.d.ts').FlightStatusRecord} FlightStatusRecord
 * @typedef {import('./travel-engine.d.ts').TravelWebMcpSchema} TravelWebMcpSchema
 */

/** @type {Map<string, { city: string; code: string }>} */
const AIRPORT_MAP = new Map([
  ['london', { city: 'London', code: 'LHR' }],
  ['lhr', { city: 'London', code: 'LHR' }],
  ['heathrow', { city: 'London', code: 'LHR' }],
  ['lgw', { city: 'London Gatwick', code: 'LGW' }],
  ['gatwick', { city: 'London Gatwick', code: 'LGW' }],
  ['lisbon', { city: 'Lisbon', code: 'LIS' }],
  ['lis', { city: 'Lisbon', code: 'LIS' }],
  ['barcelona', { city: 'Barcelona', code: 'BCN' }],
  ['bcn', { city: 'Barcelona', code: 'BCN' }],
  ['madrid', { city: 'Madrid', code: 'MAD' }],
  ['mad', { city: 'Madrid', code: 'MAD' }],
  ['paris', { city: 'Paris', code: 'CDG' }],
  ['cdg', { city: 'Paris', code: 'CDG' }],
  ['rome', { city: 'Rome', code: 'FCO' }],
  ['fco', { city: 'Rome', code: 'FCO' }],
  ['amsterdam', { city: 'Amsterdam', code: 'AMS' }],
  ['ams', { city: 'Amsterdam', code: 'AMS' }],
  ['dublin', { city: 'Dublin', code: 'DUB' }],
  ['dub', { city: 'Dublin', code: 'DUB' }],
  ['edinburgh', { city: 'Edinburgh', code: 'EDI' }],
  ['edi', { city: 'Edinburgh', code: 'EDI' }],
  ['manchester', { city: 'Manchester', code: 'MAN' }],
  ['man', { city: 'Manchester', code: 'MAN' }],
  ['tokyo', { city: 'Tokyo', code: 'NRT' }],
  ['nrt', { city: 'Tokyo', code: 'NRT' }],
  ['new york', { city: 'New York', code: 'JFK' }],
  ['jfk', { city: 'New York', code: 'JFK' }],
  ['athens', { city: 'Athens', code: 'ATH' }],
  ['ath', { city: 'Athens', code: 'ATH' }],
  ['greece', { city: 'Greece', code: 'ATH' }],
  ['rhodes', { city: 'Rhodes', code: 'RHO' }],
  ['crete', { city: 'Crete', code: 'HER' }],
  ['spain', { city: 'Spain', code: 'PMI' }],
  ['portugal', { city: 'Portugal', code: 'FAO' }],
  ['italy', { city: 'Italy', code: 'FCO' }],
  ['cyprus', { city: 'Cyprus', code: 'PFO' }],
  ['berlin', { city: 'Berlin', code: 'BER' }],
  ['ber', { city: 'Berlin', code: 'BER' }],
  ['zurich', { city: 'Zurich', code: 'ZRH' }],
  ['zrh', { city: 'Zurich', code: 'ZRH' }],
  ['osaka', { city: 'Osaka', code: 'KIX' }],
  ['kix', { city: 'Osaka', code: 'KIX' }],
]);

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTH_ALIASES = new Map([
  ['jan', 'January'], ['january', 'January'],
  ['feb', 'February'], ['february', 'February'],
  ['mar', 'March'], ['march', 'March'],
  ['apr', 'April'], ['april', 'April'],
  ['may', 'May'],
  ['jun', 'June'], ['june', 'June'],
  ['jul', 'July'], ['july', 'July'],
  ['aug', 'August'], ['august', 'August'],
  ['sep', 'September'], ['sept', 'September'], ['september', 'September'],
  ['oct', 'October'], ['october', 'October'],
  ['nov', 'November'], ['november', 'November'],
  ['dec', 'December'], ['december', 'December'],
]);

const HOLIDAY_DESTINATIONS = new Map([
  ['greece', 'Greece'],
  ['rhodes', 'Greece'],
  ['crete', 'Greece'],
  ['kos', 'Greece'],
  ['corfu', 'Greece'],
  ['spain', 'Spain'],
  ['mallorca', 'Spain'],
  ['tenerife', 'Spain'],
  ['portugal', 'Portugal'],
  ['algarve', 'Portugal'],
  ['italy', 'Italy'],
  ['cyprus', 'Cyprus'],
]);

/** @type {TravelPreset[]} */
export const TRAVEL_PRESETS = [
  {
    id: 'lisbon-weekend',
    label: 'Lisbon weekend < £500',
    subtitle: 'Flight search · Direct only',
    prompt: 'Weekend in Lisbon from London in May under £500, direct flights only',
    mode: 'fresh',
  },
  {
    id: 'barcelona-surfboard',
    label: 'Swap -> Barcelona + surfboard',
    subtitle: 'Follow-up · Keeps May, £500, Direct cached',
    prompt: 'Actually make it Barcelona, 2 adults, bringing a surfboard',
    mode: 'followup',
  },
  {
    id: 'greece-family',
    label: 'Greece family holiday',
    subtitle: '7n Aug · All-inclusive · < £2,400',
    prompt: 'Family beach holiday in Greece for 7 nights in August, all-inclusive, 2 adults and 1 child under £2,400',
    mode: 'fresh',
  },
  {
    id: 'checkin-ba452',
    label: 'Check in BA452',
    subtitle: 'Action · Pre-filled check-in',
    prompt: 'Check in for flight BA452, surname Kinlan, window seat',
    mode: 'fresh',
  },
  {
    id: 'cancel-ref8821',
    label: 'Cancel REF-8821',
    subtitle: 'Action · Guarded refund',
    prompt: 'Cancel my hotel booking REF-8821 and request a refund',
    mode: 'fresh',
  },
];

/** @type {Record<TravelIntentId, { id: TravelIntentId; title: string; badge: string; toolName: string; fields: TravelFieldDef[] }>} */
export const TRAVEL_INTENT_SCHEMAS = {
  'flight-search': {
    id: 'flight-search',
    title: 'Flight Search',
    badge: 'Flights',
    toolName: 'meridian_complete_flight_search',
    fields: [
      {
        id: 'origin',
        label: 'Departure airport',
        chipPrefix: 'From',
        inputType: 'select',
        options: ['LHR', 'LGW', 'MAN', 'EDI', 'DUB'],
        cycleValues: ['LHR', 'LGW', 'MAN', 'EDI'],
        required: true,
        removable: true,
        helpText: 'Origin airport code (normalized from city name).',
      },
      {
        id: 'destination',
        label: 'Destination airport',
        chipPrefix: 'To',
        inputType: 'select',
        options: ['LIS', 'BCN', 'MAD', 'FCO', 'CDG', 'AMS', 'NRT'],
        cycleValues: ['LIS', 'BCN', 'MAD', 'FCO', 'AMS'],
        required: true,
        removable: true,
        helpText: 'Arrival airport code.',
      },
      {
        id: 'month',
        label: 'Travel month',
        chipPrefix: 'Month',
        inputType: 'select',
        options: MONTHS,
        cycleValues: ['May', 'June', 'July', 'August', 'September'],
        required: true,
        removable: true,
        helpText: 'Departure month for fare calendar.',
      },
      {
        id: 'tripLength',
        label: 'Trip length',
        chipPrefix: 'Stay',
        inputType: 'select',
        options: ['Weekend (3 nights)', '4 nights', '5 nights', '7 nights'],
        cycleValues: ['Weekend (3 nights)', '4 nights', '5 nights', '7 nights'],
        required: false,
        removable: true,
        helpText: 'Return stay length.',
      },
      {
        id: 'maxBudget',
        label: 'Maximum price',
        chipPrefix: 'Max',
        inputType: 'select',
        options: ['300', '400', '500', '750', '1000'],
        cycleValues: ['300', '400', '500', '750', '1000'],
        required: false,
        removable: true,
        helpText: 'Upper price ceiling in GBP.',
      },
      {
        id: 'directOnly',
        label: 'Stops filter',
        chipPrefix: 'Stops',
        inputType: 'boolean',
        required: false,
        removable: true,
        helpText: 'Show only non-stop direct flights.',
      },
      {
        id: 'adults',
        label: 'Adult travellers',
        chipPrefix: 'Travellers',
        inputType: 'select',
        options: ['1', '2', '3', '4'],
        cycleValues: ['1', '2', '3', '4'],
        required: false,
        removable: true,
        helpText: 'Number of adult passengers.',
      },
      {
        id: 'sportsEquipment',
        label: 'Sports equipment',
        chipPrefix: 'Sports equipment',
        inputType: 'select',
        options: ['Surfboard', 'Skis', 'Golf clubs', 'Bicycle'],
        cycleValues: ['Surfboard', 'Skis', 'Golf clubs', 'Bicycle'],
        required: false,
        removable: true,
        conditionalLabel: 'Special hold baggage active',
        helpText: 'Conditionally adds sports equipment hold fees and carrier eligibility.',
      },
      {
        id: 'cabinClass',
        label: 'Cabin class',
        chipPrefix: 'Cabin',
        inputType: 'select',
        options: ['Economy', 'Premium Economy', 'Business'],
        cycleValues: ['Economy', 'Premium Economy', 'Business'],
        required: true,
        removable: true,
        helpText: 'Cabin fare tier for pricing and seat map.',
      },
      {
        id: 'returnFlexibility',
        label: 'Return flexibility',
        chipPrefix: 'Flexibility',
        inputType: 'select',
        options: ['Fixed dates', '±2 days flexible', 'Refundable flex'],
        cycleValues: ['Fixed dates', '±2 days flexible', 'Refundable flex'],
        required: true,
        removable: true,
        helpText: 'Determines change-fee and refund rules.',
      },
    ],
  },

  'holiday-package': {
    id: 'holiday-package',
    title: 'Holiday Packages',
    badge: 'Packages',
    toolName: 'meridian_complete_holiday_package',
    fields: [
      {
        id: 'destination',
        label: 'Holiday region',
        chipPrefix: 'Destination',
        inputType: 'select',
        options: ['Greece', 'Spain', 'Portugal', 'Italy', 'Cyprus'],
        cycleValues: ['Greece', 'Spain', 'Portugal'],
        required: true,
        removable: true,
        helpText: 'Target holiday country or island group.',
      },
      {
        id: 'nights',
        label: 'Duration',
        chipPrefix: 'Stay',
        inputType: 'select',
        options: ['5 nights', '7 nights', '10 nights', '14 nights'],
        cycleValues: ['5 nights', '7 nights', '10 nights', '14 nights'],
        required: true,
        removable: true,
        helpText: 'Total hotel nights included in the package.',
      },
      {
        id: 'month',
        label: 'Departure month',
        chipPrefix: 'Month',
        inputType: 'select',
        options: MONTHS,
        cycleValues: ['June', 'July', 'August', 'September'],
        required: true,
        removable: true,
        helpText: 'Departure month for package pricing.',
      },
      {
        id: 'boardBasis',
        label: 'Board basis',
        chipPrefix: 'Board',
        inputType: 'select',
        options: ['All-inclusive', 'Half board', 'Bed & breakfast', 'Room only'],
        cycleValues: ['All-inclusive', 'Half board', 'Bed & breakfast'],
        required: true,
        removable: true,
        helpText: 'Meal and drinks tier at the resort.',
      },
      {
        id: 'adults',
        label: 'Adults',
        chipPrefix: 'Adults',
        inputType: 'select',
        options: ['1', '2', '3', '4'],
        cycleValues: ['1', '2', '3', '4'],
        required: true,
        removable: true,
        helpText: 'Adult guests in room.',
      },
      {
        id: 'children',
        label: 'Children',
        chipPrefix: 'Children',
        inputType: 'select',
        options: ['0', '1', '2', '3'],
        cycleValues: ['0', '1', '2'],
        required: false,
        removable: true,
        helpText: 'Activates child age pricing rule when > 0.',
      },
      {
        id: 'maxBudget',
        label: 'Package budget',
        chipPrefix: 'Max',
        inputType: 'select',
        options: ['1800', '2100', '2400', '2800', '3500'],
        cycleValues: ['1800', '2100', '2400', '2800', '3500'],
        required: false,
        removable: true,
        helpText: 'Total family package budget ceiling in GBP.',
      },
      {
        id: 'childAge',
        label: 'Child age',
        chipPrefix: 'Child age',
        inputType: 'select',
        options: ['0–1 (Infant)', '2–5 years', '6–11 years', '12–15 years'],
        cycleValues: ['0–1 (Infant)', '2–5 years', '6–11 years', '12–15 years'],
        required: true,
        removable: true,
        when: (facts) => Number(facts.children ?? 0) > 0,
        conditionalLabel: 'Required because children > 0',
        helpText: 'Needed to confirm free child place and airline seat allocation.',
      },
    ],
  },

  'flight-checkin': {
    id: 'flight-checkin',
    title: 'Online Check-In',
    badge: 'Action · Check-In',
    toolName: 'meridian_complete_flight_checkin',
    fields: [
      {
        id: 'flightNumber',
        label: 'Flight number',
        chipPrefix: 'Flight',
        inputType: 'text',
        placeholder: 'e.g. BA452',
        required: true,
        removable: true,
        helpText: 'Carrier code and flight number.',
      },
      {
        id: 'surname',
        label: 'Passenger surname',
        chipPrefix: 'Surname',
        inputType: 'text',
        placeholder: 'e.g. Kinlan',
        required: true,
        removable: true,
        helpText: 'Last name matching passport and ticket.',
      },
      {
        id: 'seatPreference',
        label: 'Seat preference',
        chipPrefix: 'Seat',
        inputType: 'select',
        options: ['Window', 'Aisle', 'Extra legroom', 'Standard'],
        cycleValues: ['Window', 'Aisle', 'Extra legroom', 'Standard'],
        required: true,
        removable: true,
        helpText: 'Preferred cabin seat position.',
      },
      {
        id: 'bookingRef',
        label: '6-character booking reference',
        chipPrefix: 'Booking ref',
        inputType: 'text',
        placeholder: 'e.g. X7K9M2',
        required: true,
        removable: true,
        helpText: '6-character alphanumeric PNR locator from your confirmation email.',
      },
    ],
  },

  'cancel-refund': {
    id: 'cancel-refund',
    title: 'Cancel & Refund',
    badge: 'Guarded Action',
    toolName: 'meridian_confirm_cancel_refund',
    fields: [
      {
        id: 'bookingRef',
        label: 'Booking reference',
        chipPrefix: 'Booking',
        inputType: 'text',
        placeholder: 'e.g. REF-8821',
        required: true,
        removable: true,
        helpText: 'Reservation identifier to look up refund eligibility.',
      },
      {
        id: 'bookingType',
        label: 'Reservation type',
        chipPrefix: 'Item',
        inputType: 'select',
        options: ['Hotel booking', 'Flight booking', 'Holiday package'],
        cycleValues: ['Hotel booking', 'Flight booking', 'Holiday package'],
        required: false,
        removable: true,
        helpText: 'Category of reservation being cancelled.',
      },
      {
        id: 'refundRequested',
        label: 'Refund option',
        chipPrefix: 'Action',
        inputType: 'boolean',
        required: false,
        removable: true,
        helpText: 'Request refund to original payment method.',
      },
      {
        id: 'refundReason',
        label: 'Cancellation reason',
        chipPrefix: 'Reason',
        inputType: 'select',
        options: ['Change of plans', 'Schedule conflict', 'Found alternative', 'Disruption / illness'],
        cycleValues: ['Change of plans', 'Schedule conflict', 'Found alternative'],
        required: true,
        removable: true,
        helpText: 'Recorded on the cancellation receipt; confirmation still requires explicit click.',
      },
    ],
  },
};

/** @type {FlightOption[]} */
export const FLIGHT_INVENTORY = [
  {
    id: 'fl-lis-1',
    airline: 'easyJet',
    flightCode: 'EZY8715',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'LIS',
    destinationCity: 'Lisbon',
    departTime: '07:40',
    arriveTime: '10:25',
    duration: '2h 45m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 194,
    months: ['April', 'May', 'June', 'July', 'August', 'September', 'October'],
    sportsFeeGbp: 42,
    baggageNote: 'Cabin bag included',
  },
  {
    id: 'fl-lis-2',
    airline: 'TAP Air Portugal',
    flightCode: 'TP1355',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'LIS',
    destinationCity: 'Lisbon',
    departTime: '10:15',
    arriveTime: '13:00',
    duration: '2h 45m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 248,
    months: ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November'],
    sportsFeeGbp: 45,
    baggageNote: '10kg cabin + priority lane',
  },
  {
    id: 'fl-lis-3',
    airline: 'British Airways',
    flightCode: 'BA500',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'LIS',
    destinationCity: 'Lisbon',
    departTime: '14:20',
    arriveTime: '17:05',
    duration: '2h 45m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 284,
    months: ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November'],
    sportsFeeGbp: 45,
    baggageNote: '23kg hold option · T5',
  },
  {
    id: 'fl-lis-4',
    airline: 'Iberia',
    flightCode: 'IB3163',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'LIS',
    destinationCity: 'Lisbon',
    departTime: '09:30',
    arriveTime: '14:10',
    duration: '4h 40m',
    stops: 1,
    stopLabel: '1 stop (MAD)',
    basePriceGbp: 168,
    months: ['April', 'May', 'June', 'July', 'August', 'September', 'October'],
    sportsFeeGbp: 50,
    baggageNote: '1h 15m layover in Madrid',
  },
  {
    id: 'fl-lis-5',
    airline: 'TAP Air Portugal',
    flightCode: 'TP1359',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'LIS',
    destinationCity: 'Lisbon',
    departTime: '18:50',
    arriveTime: '21:35',
    duration: '2h 45m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 535,
    months: ['May', 'June', 'July', 'August'],
    sportsFeeGbp: 45,
    baggageNote: 'Peak Friday evening departure',
  },
  {
    id: 'fl-bcn-1',
    airline: 'Vueling',
    flightCode: 'VY7821',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'BCN',
    destinationCity: 'Barcelona',
    departTime: '08:10',
    arriveTime: '11:20',
    duration: '2h 10m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 179,
    months: ['April', 'May', 'June', 'July', 'August', 'September', 'October'],
    sportsFeeGbp: 40,
    baggageNote: 'Surfboard hold slot available',
  },
  {
    id: 'fl-bcn-2',
    airline: 'British Airways',
    flightCode: 'BA478',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'BCN',
    destinationCity: 'Barcelona',
    departTime: '11:05',
    arriveTime: '14:15',
    duration: '2h 10m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 210,
    months: ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November'],
    sportsFeeGbp: 45,
    baggageNote: 'Board bags up to 190cm accepted',
  },
  {
    id: 'fl-bcn-3',
    airline: 'Iberia',
    flightCode: 'IB7442',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'BCN',
    destinationCity: 'Barcelona',
    departTime: '15:35',
    arriveTime: '18:45',
    duration: '2h 10m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 224,
    months: ['April', 'May', 'June', 'July', 'August', 'September', 'October'],
    sportsFeeGbp: 45,
    baggageNote: 'Sports equipment pre-check included',
  },
  {
    id: 'fl-bcn-4',
    airline: 'Air France',
    flightCode: 'AF1681',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'BCN',
    destinationCity: 'Barcelona',
    departTime: '12:15',
    arriveTime: '16:50',
    duration: '4h 35m',
    stops: 1,
    stopLabel: '1 stop (CDG)',
    basePriceGbp: 158,
    months: ['April', 'May', 'June', 'July', 'August', 'September'],
    sportsFeeGbp: 55,
    baggageNote: '1h 25m layover in Paris',
  },
  {
    id: 'fl-bcn-5',
    airline: 'British Airways',
    flightCode: 'BA484',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'BCN',
    destinationCity: 'Barcelona',
    departTime: '19:10',
    arriveTime: '22:20',
    duration: '2h 10m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 520,
    months: ['May', 'June', 'July', 'August'],
    sportsFeeGbp: 45,
    baggageNote: 'Peak Friday evening fare',
  },
  {
    id: 'fl-mad-1',
    airline: 'Iberia',
    flightCode: 'IB3165',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'MAD',
    destinationCity: 'Madrid',
    departTime: '09:45',
    arriveTime: '13:15',
    duration: '2h 30m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 215,
    months: ['April', 'May', 'June', 'July', 'August', 'September', 'October'],
    sportsFeeGbp: 45,
    baggageNote: 'Terminal 4S arrival',
  },
  {
    id: 'fl-fco-1',
    airline: 'ITA Airways',
    flightCode: 'AZ203',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'FCO',
    destinationCity: 'Rome',
    departTime: '10:50',
    arriveTime: '14:25',
    duration: '2h 35m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 238,
    months: ['April', 'May', 'June', 'July', 'August', 'September', 'October'],
    sportsFeeGbp: 50,
    baggageNote: 'Direct to Fiumicino',
  },
  {
    id: 'fl-ams-1',
    airline: 'KLM',
    flightCode: 'KL1008',
    origin: 'LHR',
    originCity: 'London Heathrow',
    destination: 'AMS',
    destinationCity: 'Amsterdam',
    departTime: '08:40',
    arriveTime: '11:00',
    duration: '1h 20m',
    stops: 0,
    stopLabel: 'Direct',
    basePriceGbp: 162,
    months: ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November'],
    sportsFeeGbp: 35,
    baggageNote: 'Fast-track Schiphol arrival',
  },
];

/** @type {HolidayOption[]} */
export const HOLIDAY_INVENTORY = [
  {
    id: 'hol-gr-1',
    resortName: 'Aegean Sands Beach Resort',
    location: 'Rhodes, Greece',
    country: 'Greece',
    stars: 4,
    boardBasis: 'All-inclusive',
    nights: 7,
    months: ['June', 'July', 'August', 'September'],
    route: 'LGW -> RHO · Direct return flights',
    totalPriceGbp: 1980,
    highlights: ['Beachfront pool', 'Kids club included', '23kg hold bags'],
    familyFriendly: true,
  },
  {
    id: 'hol-gr-2',
    resortName: 'Crete Blue Lagoon Family Club',
    location: 'Heraklion, Crete, Greece',
    country: 'Greece',
    stars: 4,
    boardBasis: 'All-inclusive',
    nights: 7,
    months: ['May', 'June', 'July', 'August', 'September'],
    route: 'LHR -> HER · Direct return flights',
    totalPriceGbp: 2190,
    highlights: ['3 lagoon pools', 'Private beach cove', 'Coach transfers included'],
    familyFriendly: true,
  },
  {
    id: 'hol-gr-3',
    resortName: 'Kefalos Cove Resort & Waterpark',
    location: 'Kos, Greece',
    country: 'Greece',
    stars: 5,
    boardBasis: 'All-inclusive',
    nights: 7,
    months: ['June', 'July', 'August', 'September'],
    route: 'LGW -> KGS · Direct return flights',
    totalPriceGbp: 2340,
    highlights: ['On-site splash park', 'Family suite upgrade', 'ATOL protected'],
    familyFriendly: true,
  },
  {
    id: 'hol-gr-4',
    resortName: 'Corfu Olive Grove Villas',
    location: 'Corfu, Greece',
    country: 'Greece',
    stars: 4,
    boardBasis: 'Half board',
    nights: 7,
    months: ['June', 'July', 'August', 'September'],
    route: 'LHR -> CFU · Direct return flights',
    totalPriceGbp: 1840,
    highlights: ['Quiet hillside bay', 'Breakfast & dinner', 'Car hire option'],
    familyFriendly: true,
  },
  {
    id: 'hol-gr-5',
    resortName: 'Santorini Caldera Suites',
    location: 'Thira, Greece',
    country: 'Greece',
    stars: 5,
    boardBasis: 'All-inclusive',
    nights: 7,
    months: ['June', 'July', 'August', 'September'],
    route: 'LHR -> JTR · Direct return flights',
    totalPriceGbp: 2780,
    highlights: ['Infinity cliff pool', 'Private airport transfer', 'Boutique dining'],
    familyFriendly: false,
  },
  {
    id: 'hol-es-1',
    resortName: 'Playa Alcudia Family Resort',
    location: 'Mallorca, Spain',
    country: 'Spain',
    stars: 4,
    boardBasis: 'All-inclusive',
    nights: 7,
    months: ['May', 'June', 'July', 'August', 'September'],
    route: 'LHR -> PMI · Direct return flights',
    totalPriceGbp: 2040,
    highlights: ['Shallow sandy bay', 'Family swim-up rooms', 'Transfers included'],
    familyFriendly: true,
  },
  {
    id: 'hol-pt-1',
    resortName: 'Algarve Pine Cliffs Family Suites',
    location: 'Albufeira, Portugal',
    country: 'Portugal',
    stars: 4,
    boardBasis: 'All-inclusive',
    nights: 7,
    months: ['May', 'June', 'July', 'August', 'September'],
    route: 'LGW -> FAO · Direct return flights',
    totalPriceGbp: 2120,
    highlights: ['Direct beach lift', 'Children stay free', '23kg bags included'],
    familyFriendly: true,
  },
];

/** @type {Record<string, BookingRecord>} */
export const BOOKING_RECORDS = {
  'REF-8821': {
    bookingRef: 'REF-8821',
    itemType: 'Hotel booking',
    propertyTitle: 'Solimar Bay Hotel, Lisbon',
    dates: '15–18 May 2026 (3 nights)',
    roomSummary: 'Standard Sea View · Breakfast included',
    amountPaidGbp: 384,
    paymentMethod: 'Visa ending 4242',
    refundableGbp: 384,
    policySummary: 'Free cancellation eligible until 13 May 2026 (100% refund to original Visa ending 4242 within 3–5 business days).',
  },
};

/** @type {Record<string, FlightStatusRecord>} */
export const FLIGHT_STATUS_RECORDS = {
  BA452: {
    flightNumber: 'BA452',
    airline: 'British Airways',
    origin: 'LHR',
    originTerminal: 'London Heathrow T5',
    destination: 'MAD',
    destinationTerminal: 'Madrid Barajas T4S',
    departTime: '11:20',
    boardingTime: '10:40',
    aircraft: 'Airbus A320neo',
    gateHint: 'Gate B34',
    checkinStatus: 'Open (closes 45m before departure)',
  },
};

/**
 * @param {string} raw
 * @returns {string | undefined}
 */
function resolveAirportCode(raw) {
  const key = raw.trim().toLowerCase().replace(/[.,!?]+$/, '');
  const entry = AIRPORT_MAP.get(key);
  if (entry) return entry.code;
  if (/^[a-z]{3}$/i.test(key)) return key.toUpperCase();
  return undefined;
}

/**
 * @param {string} code
 * @returns {string}
 */
export function getCityNameForCode(code) {
  const upper = String(code).trim().toUpperCase();
  for (const entry of AIRPORT_MAP.values()) {
    if (entry.code === upper) return entry.city;
  }
  return upper;
}

/**
 * @param {string} raw
 * @returns {string | undefined}
 */
function resolveHolidayDestination(raw) {
  const key = raw.trim().toLowerCase().replace(/[.,!?]+$/, '');
  return HOLIDAY_DESTINATIONS.get(key);
}

/**
 * Normalizes a single travel field value into canonical form.
 * @param {TravelIntentId} intent
 * @param {string} fieldId
 * @param {unknown} value
 * @returns {unknown}
 */
export function canonicalizeTravelField(intent, fieldId, value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'boolean') return value;
  const str = String(value).trim();
  if (!str) return undefined;

  if (fieldId === 'origin') {
    return resolveAirportCode(str) ?? str.toUpperCase();
  }
  if (fieldId === 'destination') {
    if (intent === 'holiday-package') {
      return resolveHolidayDestination(str) ?? (str[0].toUpperCase() + str.slice(1).toLowerCase());
    }
    return resolveAirportCode(str) ?? str.toUpperCase();
  }
  if (fieldId === 'month') {
    return MONTH_ALIASES.get(str.toLowerCase()) ?? str;
  }
  if (fieldId === 'maxBudget') {
    const cleaned = Number(str.replace(/[£$€,\s]/g, ''));
    return Number.isFinite(cleaned) && cleaned > 0 ? String(Math.round(cleaned)) : undefined;
  }
  if (fieldId === 'adults' || fieldId === 'children') {
    const n = Number.parseInt(str, 10);
    return Number.isFinite(n) && n >= 0 ? String(n) : undefined;
  }
  if (fieldId === 'directOnly' || fieldId === 'refundRequested') {
    const low = str.toLowerCase();
    if (low === 'true' || low === 'yes' || low === 'direct' || low === '1') return true;
    if (low === 'false' || low === 'no' || low === 'any' || low === '0') return false;
    return Boolean(value);
  }
  if (fieldId === 'flightNumber') {
    return str.toUpperCase().replace(/\s+/g, '');
  }
  if (fieldId === 'bookingRef') {
    return str.toUpperCase().replace(/\s+/g, '');
  }
  if (fieldId === 'surname') {
    return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
  }
  return str;
}

/**
 * Formats a field value for a human-readable filter pill.
 * @param {TravelIntentId} intent
 * @param {string} fieldId
 * @param {unknown} value
 * @returns {string}
 */
export function formatTravelChipValue(intent, fieldId, value) {
  const schema = TRAVEL_INTENT_SCHEMAS[intent];
  const def = schema.fields.find((f) => f.id === fieldId);
  const prefix = def?.chipPrefix ?? fieldId;

  if (fieldId === 'maxBudget') {
    const num = Number(value);
    return `${prefix}: £${Number.isFinite(num) ? num.toLocaleString('en-GB') : String(value)}`;
  }
  if (fieldId === 'directOnly') {
    return value === true ? 'Direct only' : 'Any stops';
  }
  if (fieldId === 'refundRequested') {
    return value === true ? 'Refund requested' : 'Cancel only';
  }
  if (fieldId === 'adults') {
    const n = Number(value);
    if (intent === 'flight-search') {
      return `${n} ${n === 1 ? 'adult' : 'adults'}`;
    }
    return `${prefix}: ${n}`;
  }
  if (fieldId === 'children') {
    const n = Number(value);
    return `${n} ${n === 1 ? 'child' : 'children'}`;
  }
  if (fieldId === 'origin' || fieldId === 'destination') {
    return `${prefix}: ${String(value)}`;
  }
  return `${prefix}: ${String(value)}`;
}

/**
 * Detects whether an utterance is a follow-up edit modifying existing filters.
 * @param {string} text
 * @returns {boolean}
 */
export function isFollowUpEdit(text) {
  return /^\s*(?:actually|instead|make it|switch to|change(?: it)? to|swap to|update to|also|plus)\b/i.test(text)
    || /\b(?:actually make it|make it|instead of)\b/i.test(text);
}

/**
 * Parses natural-language travel text into intent + canonical extracted facts (<1 ms).
 * @param {string} text
 * @param {TravelIntentId | null} [currentIntent]
 * @returns {{ intent: TravelIntentId; extracted: Record<string, unknown>; isFollowUp: boolean }}
 */
export function parseTravelUtterance(text, currentIntent = null) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();
  const followUp = isFollowUpEdit(raw);

  /** @type {TravelIntentId} */
  let intent = 'flight-search';

  if (/\b(cancel|cancellation|refund)\b/i.test(raw) || /\bREF-\d{3,6}\b/i.test(raw)) {
    intent = 'cancel-refund';
  } else if (/\b(check[\s-]?in|boarding pass)\b/i.test(raw)) {
    intent = 'flight-checkin';
  } else if (
    /\b(holiday|package|resort|all[\s-]?inclusive|half[\s-]?board|beach holiday|family beach)\b/i.test(raw)
  ) {
    intent = 'holiday-package';
  } else if (followUp && currentIntent) {
    intent = currentIntent;
  } else {
    intent = 'flight-search';
  }

  /** @type {Record<string, unknown>} */
  const extracted = {};

  if (intent === 'cancel-refund') {
    const refMatch = raw.match(/\b(REF-[A-Z0-9]{3,8}|[A-Z]{2,3}-\d{3,6})\b/i);
    if (refMatch) extracted.bookingRef = refMatch[1].toUpperCase();

    if (/\bhotel\b/i.test(raw)) extracted.bookingType = 'Hotel booking';
    else if (/\bflight\b/i.test(raw)) extracted.bookingType = 'Flight booking';
    else if (/\b(holiday|package)\b/i.test(raw)) extracted.bookingType = 'Holiday package';

    if (/\brefund\b/i.test(raw)) extracted.refundRequested = true;

    if (/\bchange of plans?\b/i.test(raw)) extracted.refundReason = 'Change of plans';
    else if (/\bschedule\b/i.test(raw)) extracted.refundReason = 'Schedule conflict';
    else if (/\billness|medical|sick\b/i.test(raw)) extracted.refundReason = 'Disruption / illness';
    else if (/\balternative|cheaper\b/i.test(raw)) extracted.refundReason = 'Found alternative';

    return { intent, extracted, isFollowUp: followUp };
  }

  if (intent === 'flight-checkin') {
    const flightMatch = raw.match(/\b(?:flight\s+)?([A-Z]{2}\d{2,4})\b/i);
    if (flightMatch) extracted.flightNumber = flightMatch[1].toUpperCase();

    const surnameMatch = raw.match(/\b(?:surname|last name|name)\s+([A-Za-z][A-Za-z'-]{1,28})\b/i);
    if (surnameMatch) {
      extracted.surname = canonicalizeTravelField(intent, 'surname', surnameMatch[1]);
    }

    if (/\bwindow\b/i.test(raw)) extracted.seatPreference = 'Window';
    else if (/\baisle\b/i.test(raw)) extracted.seatPreference = 'Aisle';
    else if (/\bextra legroom|exit row\b/i.test(raw)) extracted.seatPreference = 'Extra legroom';
    else if (/\bstandard\b/i.test(raw)) extracted.seatPreference = 'Standard';

    const pnrMatch = raw.match(/\b(?:ref(?:erence)?|pnr|locator|code)\s*[:#-]?\s*([A-Z0-9]{6})\b/i);
    if (pnrMatch) extracted.bookingRef = pnrMatch[1].toUpperCase();

    return { intent, extracted, isFollowUp: followUp };
  }

  if (intent === 'holiday-package') {
    for (const [alias, country] of HOLIDAY_DESTINATIONS.entries()) {
      const re = new RegExp(`\\b${alias}\\b`, 'i');
      if (re.test(lower)) {
        extracted.destination = country;
        break;
      }
    }

    const nightsMatch = raw.match(/\b(\d{1,2})\s*(?:nights?|days?)\b/i);
    if (nightsMatch) {
      extracted.nights = `${nightsMatch[1]} nights`;
    }

    for (const [alias, monthName] of MONTH_ALIASES.entries()) {
      const re = new RegExp(`\\b${alias}\\b`, 'i');
      if (re.test(lower)) {
        extracted.month = monthName;
        break;
      }
    }

    if (/\ball[\s-]?inclusive\b/i.test(raw)) extracted.boardBasis = 'All-inclusive';
    else if (/\bhalf[\s-]?board\b/i.test(raw)) extracted.boardBasis = 'Half board';
    else if (/\b(?:bed\s*(?:&|and)\s*breakfast|b&b)\b/i.test(raw)) extracted.boardBasis = 'Bed & breakfast';
    else if (/\broom only\b/i.test(raw)) extracted.boardBasis = 'Room only';

    const adultsMatch = raw.match(/\b(\d+)\s*adults?\b/i);
    if (adultsMatch) extracted.adults = adultsMatch[1];

    const childMatch = raw.match(/\b(\d+)\s*(?:child(?:ren)?|kids?)\b/i);
    if (childMatch) extracted.children = childMatch[1];

    const budgetMatch = raw.match(/(?:under|max|below|budget(?:\s+of)?)\s*[£$€]?\s*([\d,]+)|[£$€]\s*([\d,]+)/i);
    if (budgetMatch) {
      const numStr = (budgetMatch[1] || budgetMatch[2] || '').replace(/,/g, '');
      if (numStr) extracted.maxBudget = numStr;
    }

    const childAgeMatch = raw.match(/\bchild(?:ren)?\s*(?:aged?|age)?\s*(\d{1,2})\b/i);
    if (childAgeMatch) {
      const age = Number.parseInt(childAgeMatch[1], 10);
      if (age <= 1) extracted.childAge = '0–1 (Infant)';
      else if (age <= 5) extracted.childAge = '2–5 years';
      else if (age <= 11) extracted.childAge = '6–11 years';
      else extracted.childAge = '12–15 years';
    }

    return { intent, extracted, isFollowUp: followUp };
  }

  // Flight search extraction
  const fromToMatch = raw.match(
    /\bfrom\s+([A-Za-z][A-Za-z\s]{1,22}?)\s+to\s+([A-Za-z][A-Za-z\s]{1,22}?)(?=\s+(?:in|on|for|under|with|,|\.)|$)/i,
  );
  if (fromToMatch) {
    const o = resolveAirportCode(fromToMatch[1]);
    const d = resolveAirportCode(fromToMatch[2]);
    if (o) extracted.origin = o;
    if (d) extracted.destination = d;
  } else {
    const inDestFromOrigin = raw.match(
      /\b(?:in|to)\s+([A-Za-z][A-Za-z\s]{1,20}?)\s+from\s+([A-Za-z][A-Za-z\s]{1,20}?)(?=\s+(?:in|on|for|under|with|,|\.)|$)/i,
    );
    if (inDestFromOrigin) {
      const d = resolveAirportCode(inDestFromOrigin[1]);
      const o = resolveAirportCode(inDestFromOrigin[2]);
      if (d) extracted.destination = d;
      if (o) extracted.origin = o;
    }
  }

  if (!extracted.origin) {
    const fromOnly = raw.match(/\b(?:from|departing|leaving)\s+([A-Za-z]{3,16}(?:\s+[A-Za-z]{3,12})?)/i);
    if (fromOnly) {
      const code = resolveAirportCode(fromOnly[1].split(/\s+(?:in|to|on|under|for)\b/i)[0]);
      if (code) extracted.origin = code;
    }
  }

  if (!extracted.destination) {
    const makeItMatch = raw.match(/\b(?:make it|switch to|change to|to|in)\s+([A-Za-z]{3,16}(?:\s+[A-Za-z]{3,12})?)/i);
    if (makeItMatch) {
      const candidate = makeItMatch[1].split(/[,.]|\s+(?:in|from|for|under|with|direct)\b/i)[0];
      const code = resolveAirportCode(candidate);
      if (code && code !== extracted.origin) extracted.destination = code;
    }
  }

  if (!extracted.destination) {
    for (const [alias, info] of AIRPORT_MAP.entries()) {
      if (alias.length < 3) continue;
      const re = new RegExp(`\\b${alias}\\b`, 'i');
      if (re.test(lower) && info.code !== extracted.origin) {
        extracted.destination = info.code;
        break;
      }
    }
  }

  for (const [alias, monthName] of MONTH_ALIASES.entries()) {
    const re = new RegExp(`\\b${alias}\\b`, 'i');
    if (re.test(lower)) {
      extracted.month = monthName;
      break;
    }
  }

  if (/\bweekend\b/i.test(raw)) {
    extracted.tripLength = 'Weekend (3 nights)';
  } else {
    const nightsMatch = raw.match(/\b(\d{1,2})\s*(?:nights?|days?)\b/i);
    if (nightsMatch) extracted.tripLength = `${nightsMatch[1]} nights`;
  }

  const budgetMatch = raw.match(/(?:under|max|below|budget(?:\s+of)?)\s*[£$€]?\s*([\d,]+)|[£$€]\s*([\d,]+)/i);
  if (budgetMatch) {
    const numStr = (budgetMatch[1] || budgetMatch[2] || '').replace(/,/g, '');
    if (numStr) extracted.maxBudget = numStr;
  }

  if (/\b(?:direct(?:\s+flights?)?(?:\s+only)?|non-?stop)\b/i.test(raw)) {
    extracted.directOnly = true;
  } else if (/\b(?:1 stop|with stops|any stops)\b/i.test(raw)) {
    extracted.directOnly = false;
  }

  const adultsMatch = raw.match(/\b(\d+)\s*(?:adults?|passengers?|travellers?|travelers?|people)\b/i);
  if (adultsMatch) extracted.adults = adultsMatch[1];

  if (/\bsurfboard\b/i.test(raw)) extracted.sportsEquipment = 'Surfboard';
  else if (/\bskis?|snowboard\b/i.test(raw)) extracted.sportsEquipment = 'Skis';
  else if (/\bgolf(?:\s+clubs?)?\b/i.test(raw)) extracted.sportsEquipment = 'Golf clubs';
  else if (/\bbike|bicycle\b/i.test(raw)) extracted.sportsEquipment = 'Bicycle';

  if (/\bpremium economy\b/i.test(raw)) extracted.cabinClass = 'Premium Economy';
  else if (/\bbusiness(?:\s+class)?\b/i.test(raw)) extracted.cabinClass = 'Business';
  else if (/\beconomy\b/i.test(raw)) extracted.cabinClass = 'Economy';

  if (/\brefundable\b/i.test(raw)) extracted.returnFlexibility = 'Refundable flex';
  else if (/\bflexible|±2\b/i.test(raw)) extracted.returnFlexibility = '±2 days flexible';
  else if (/\bfixed dates?\b/i.test(raw)) extracted.returnFlexibility = 'Fixed dates';

  return { intent, extracted, isFollowUp: followUp };
}

/**
 * Computes active missing required fields for a given travel intent and facts map.
 * @param {TravelIntentId} intent
 * @param {Record<string, unknown>} facts
 * @returns {TravelFieldDef[]}
 */
export function solveTravelMissingFields(intent, facts) {
  const schema = TRAVEL_INTENT_SCHEMAS[intent];
  /** @type {TravelFieldDef[]} */
  const missing = [];

  for (const field of schema.fields) {
    if (field.when && !field.when(facts)) continue;
    if (!field.required) continue;

    const val = facts[field.id];
    const present = val !== undefined && val !== null && String(val).trim() !== '';
    if (!present) {
      missing.push(field);
      continue;
    }
    if (intent === 'flight-checkin' && field.id === 'bookingRef') {
      if (!/^[A-Z0-9]{6}$/.test(String(val))) {
        missing.push(field);
      }
    }
  }

  return missing;
}

/**
 * Reconciles newly parsed facts against prior TravelState with human provenance pinning
 * and Salsa-style cache-reuse tracking.
 *
 * @param {TravelState | null} prevState
 * @param {{ intent: TravelIntentId; extracted: Record<string, unknown>; isFollowUp: boolean }} parsed
 * @param {string} rawText
 * @param {string} engineLabel
 * @param {number} durationMs
 * @returns {TravelState}
 */
export function reconcileTravelState(prevState, parsed, rawText, engineLabel, durationMs) {
  const sameIntent = prevState !== null && prevState.intent === parsed.intent;
  const schema = TRAVEL_INTENT_SCHEMAS[parsed.intent];
  const validFieldIds = new Set(schema.fields.map((f) => f.id));

  /** @type {Record<string, unknown>} */
  const prevFacts = sameIntent && prevState ? { ...prevState.facts } : {};
  /** @type {Record<string, TravelFactSource>} */
  const prevSources = sameIntent && prevState ? { ...prevState.factSources } : {};

  /** @type {Record<string, unknown>} */
  const nextFacts = {};
  /** @type {Record<string, TravelFactSource>} */
  const nextSources = {};
  /** @type {TravelConflict[]} */
  const conflicts = [];
  /** @type {string[]} */
  const reusedFromCache = [];
  /** @type {string[]} */
  const changedKeys = [];
  /** @type {string[]} */
  const addedKeys = [];

  // Normalize incoming extracted fields
  /** @type {Record<string, unknown>} */
  const canonicalIncoming = {};
  for (const [key, rawVal] of Object.entries(parsed.extracted)) {
    if (!validFieldIds.has(key)) continue;
    const canon = canonicalizeTravelField(parsed.intent, key, rawVal);
    if (canon !== undefined) {
      canonicalIncoming[key] = canon;
    }
  }

  // Carry forward keys:
  // 1) All human-pinned keys from same intent survive unless user explicitly clears them in DOM
  // 2) On follow-up edits, all previously extracted keys not overwritten survive as cached!
  for (const [key, prevVal] of Object.entries(prevFacts)) {
    if (!validFieldIds.has(key)) continue;
    const isHuman = prevSources[key] === 'human';
    const hasIncoming = Object.hasOwn(canonicalIncoming, key);

    if (isHuman) {
      if (hasIncoming && canonicalIncoming[key] !== prevVal) {
        conflicts.push({
          key,
          humanValue: prevVal,
          extractedValue: canonicalIncoming[key],
        });
      }
      nextFacts[key] = prevVal;
      nextSources[key] = 'human';
      reusedFromCache.push(key);
    } else if (hasIncoming) {
      if (canonicalIncoming[key] === prevVal) {
        nextFacts[key] = prevVal;
        nextSources[key] = 'extracted';
        reusedFromCache.push(key);
      } else {
        nextFacts[key] = canonicalIncoming[key];
        nextSources[key] = 'extracted';
        changedKeys.push(key);
      }
    } else if (parsed.isFollowUp) {
      nextFacts[key] = prevVal;
      nextSources[key] = prevSources[key] ?? 'extracted';
      reusedFromCache.push(key);
    }
  }

  // Add brand-new extracted keys
  for (const [key, val] of Object.entries(canonicalIncoming)) {
    if (Object.hasOwn(nextFacts, key)) continue;
    nextFacts[key] = val;
    nextSources[key] = 'extracted';
    addedKeys.push(key);
  }

  const missingFields = solveTravelMissingFields(parsed.intent, nextFacts);

  return {
    intent: parsed.intent,
    queryText: rawText,
    facts: nextFacts,
    factSources: nextSources,
    conflicts,
    reusedFromCache,
    changedKeys,
    addedKeys,
    missingFieldIds: missingFields.map((f) => f.id),
    engineLabel,
    lastParseMs: Number(durationMs.toFixed(2)),
    revision: (prevState?.revision ?? 0) + 1,
    selectedOfferId: sameIntent && changedKeys.length === 0 ? (prevState?.selectedOfferId ?? null) : null,
    actionCompleted: null,
  };
}

/**
 * Applies a direct human DOM edit/pin/clear to one travel fact key.
 * @param {TravelState} state
 * @param {string} key
 * @param {unknown} value
 * @returns {TravelState}
 */
export function applyHumanTravelEdit(state, key, value) {
  const nextFacts = { ...state.facts };
  const nextSources = { ...state.factSources };
  const canon = canonicalizeTravelField(state.intent, key, value);

  if (canon === undefined) {
    delete nextFacts[key];
    delete nextSources[key];
  } else {
    nextFacts[key] = canon;
    nextSources[key] = 'human';
  }

  const reused = Object.keys(nextFacts).filter((k) => k !== key);
  const missingFields = solveTravelMissingFields(state.intent, nextFacts);

  return {
    ...state,
    facts: nextFacts,
    factSources: nextSources,
    conflicts: state.conflicts.filter((c) => c.key !== key),
    reusedFromCache: reused,
    changedKeys: [key],
    addedKeys: [],
    missingFieldIds: missingFields.map((f) => f.id),
    revision: state.revision + 1,
    actionCompleted: null,
  };
}

/**
 * Computes matching flight cards with live price adjustments for travellers, cabin, and sports equipment.
 * @param {Record<string, unknown>} facts
 * @returns {Array<FlightOption & { computedTotalGbp: number; perAdultGbp: number; sportsAppliedGbp: number }>}
 */
export function filterFlights(facts) {
  const origin = typeof facts.origin === 'string' ? facts.origin.toUpperCase() : '';
  const destination = typeof facts.destination === 'string' ? facts.destination.toUpperCase() : '';
  const month = typeof facts.month === 'string' ? facts.month : '';
  const maxBudget = facts.maxBudget !== undefined ? Number(facts.maxBudget) : null;
  const directOnly = facts.directOnly === true;
  const adults = Math.max(1, Number.parseInt(String(facts.adults ?? '1'), 10) || 1);
  const hasSports = typeof facts.sportsEquipment === 'string' && facts.sportsEquipment.trim().length > 0;
  const cabin = typeof facts.cabinClass === 'string' ? facts.cabinClass : 'Economy';
  const flex = typeof facts.returnFlexibility === 'string' ? facts.returnFlexibility : '';

  const cabinMultiplier = cabin === 'Business' ? 1.85 : cabin === 'Premium Economy' ? 1.3 : 1;
  const flexAddon = flex === 'Refundable flex' ? 35 : flex === '±2 days flexible' ? 15 : 0;

  let pool = FLIGHT_INVENTORY.filter((f) => {
    if (origin && f.origin !== origin) return false;
    if (destination && f.destination !== destination) return false;
    return true;
  });

  // Synthesize realistic route options if the user typed a valid custom city pair not in static inventory
  if (pool.length === 0 && origin && destination && origin !== destination) {
    const oCity = getCityNameForCode(origin);
    const dCity = getCityNameForCode(destination);
    pool = [
      {
        id: `fl-dyn-${origin}-${destination}-1`,
        airline: 'Meridian Air',
        flightCode: `MA${origin.charCodeAt(0) + destination.charCodeAt(0)}1`,
        origin,
        originCity: oCity,
        destination,
        destinationCity: dCity,
        departTime: '09:10',
        arriveTime: '11:45',
        duration: '2h 35m',
        stops: 0,
        stopLabel: 'Direct',
        basePriceGbp: 215,
        months: MONTHS,
        sportsFeeGbp: 45,
        baggageNote: 'Cabin bag + hold option',
      },
      {
        id: `fl-dyn-${origin}-${destination}-2`,
        airline: 'EuroLink Express',
        flightCode: `EL${origin.charCodeAt(1) + destination.charCodeAt(1)}8`,
        origin,
        originCity: oCity,
        destination,
        destinationCity: dCity,
        departTime: '14:30',
        arriveTime: '17:10',
        duration: '2h 40m',
        stops: 0,
        stopLabel: 'Direct',
        basePriceGbp: 268,
        months: MONTHS,
        sportsFeeGbp: 40,
        baggageNote: 'Flexible hold baggage',
      },
      {
        id: `fl-dyn-${origin}-${destination}-3`,
        airline: 'Continental Connect',
        flightCode: `CC409`,
        origin,
        originCity: oCity,
        destination,
        destinationCity: dCity,
        departTime: '11:15',
        arriveTime: '15:55',
        duration: '4h 40m',
        stops: 1,
        stopLabel: '1 stop',
        basePriceGbp: 174,
        months: MONTHS,
        sportsFeeGbp: 50,
        baggageNote: 'Single hub transfer',
      },
    ];
  }

  return pool
    .filter((f) => {
      if (directOnly && f.stops > 0) return false;
      if (month && !f.months.includes(month)) return false;
      return true;
    })
    .map((f) => {
      const perAdultGbp = Math.round(f.basePriceGbp * cabinMultiplier) + flexAddon;
      const sportsAppliedGbp = hasSports ? f.sportsFeeGbp : 0;
      const computedTotalGbp = perAdultGbp * adults + sportsAppliedGbp;
      return { ...f, perAdultGbp, sportsAppliedGbp, computedTotalGbp };
    })
    .filter((f) => {
      if (maxBudget !== null && Number.isFinite(maxBudget)) {
        return f.computedTotalGbp <= maxBudget;
      }
      return true;
    })
    .sort((a, b) => a.computedTotalGbp - b.computedTotalGbp);
}

/**
 * Computes matching holiday packages for family/beach criteria.
 * @param {Record<string, unknown>} facts
 * @returns {HolidayOption[]}
 */
export function filterHolidays(facts) {
  const dest = typeof facts.destination === 'string' ? facts.destination.toLowerCase() : '';
  const month = typeof facts.month === 'string' ? facts.month : '';
  const board = typeof facts.boardBasis === 'string' ? facts.boardBasis.toLowerCase() : '';
  const maxBudget = facts.maxBudget !== undefined ? Number(facts.maxBudget) : null;
  const children = Number.parseInt(String(facts.children ?? '0'), 10) || 0;

  return HOLIDAY_INVENTORY.filter((pkg) => {
    if (dest && pkg.country.toLowerCase() !== dest) return false;
    if (month && !pkg.months.includes(month)) return false;
    if (board && pkg.boardBasis.toLowerCase() !== board) return false;
    if (children > 0 && !pkg.familyFriendly) return false;
    if (maxBudget !== null && Number.isFinite(maxBudget) && pkg.totalPriceGbp > maxBudget) return false;
    return true;
  }).sort((a, b) => a.totalPriceGbp - b.totalPriceGbp);
}

/**
 * Looks up a booking record for the Cancel & Refund action card.
 * @param {string} ref
 * @returns {BookingRecord}
 */
export function lookupBookingRecord(ref) {
  const key = String(ref || 'REF-8821').toUpperCase();
  if (Object.hasOwn(BOOKING_RECORDS, key)) {
    return BOOKING_RECORDS[key];
  }
  return {
    bookingRef: key,
    itemType: 'Hotel booking',
    propertyTitle: `Meridian Partner Reservation (${key})`,
    dates: 'Upcoming stay (3 nights)',
    roomSummary: 'Flexible rate reservation',
    amountPaidGbp: 320,
    paymentMethod: 'Original payment card',
    refundableGbp: 320,
    policySummary: 'Free cancellation window active: 100% refund (£320.00) returned to original card within 3–5 business days.',
  };
}

/**
 * Looks up a flight status record for the Online Check-In card.
 * @param {string} flightNumber
 * @returns {FlightStatusRecord}
 */
export function lookupFlightStatus(flightNumber) {
  const key = String(flightNumber || 'BA452').toUpperCase();
  if (Object.hasOwn(FLIGHT_STATUS_RECORDS, key)) {
    return FLIGHT_STATUS_RECORDS[key];
  }
  return {
    flightNumber: key,
    airline: key.startsWith('TP') ? 'TAP Air Portugal' : key.startsWith('VY') ? 'Vueling' : 'Meridian Partner Air',
    origin: 'LHR',
    originTerminal: 'London Heathrow',
    destination: 'LIS',
    destinationTerminal: 'Lisbon Humberto Delgado',
    departTime: '12:15',
    boardingTime: '11:35',
    aircraft: 'Airbus A320neo',
    gateHint: 'Gate A18',
    checkinStatus: 'Online check-in open',
  };
}

/**
 * Compiles a live WebMCP tool schema scoped strictly to the currently missing travel fields.
 * @param {TravelState} state
 * @returns {TravelWebMcpSchema}
 */
export function compileTravelWebMcpSchema(state) {
  const schema = TRAVEL_INTENT_SCHEMAS[state.intent];
  const missingFields = solveTravelMissingFields(state.intent, state.facts);

  /** @type {Record<string, { type: 'string' | 'boolean'; title: string; description: string; enum?: string[]; pattern?: string }>} */
  const properties = {};
  /** @type {string[]} */
  const required = [];

  for (const field of missingFields) {
    /** @type {{ type: 'string' | 'boolean'; title: string; description: string; enum?: string[]; pattern?: string }} */
    const prop = {
      type: field.inputType === 'boolean' ? 'boolean' : 'string',
      title: field.label,
      description: field.helpText,
    };
    if (field.options?.length) {
      prop.enum = [...field.options];
    }
    if (state.intent === 'flight-checkin' && field.id === 'bookingRef') {
      prop.pattern = '^[A-Z0-9]{6}$';
    }
    properties[field.id] = prop;
    required.push(field.id);
  }

  const satisfiedKeys = Object.keys(state.facts);
  return {
    name: schema.toolName,
    description: `Supply only the ${required.length} remaining missing input(s) for Meridian Travel (${schema.title}).`,
    inputSchema: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    },
    frontierMeta: {
      intent: state.intent,
      satisfiedCount: satisfiedKeys.length,
      missingCount: required.length,
      reusedFromCache: [...state.reusedFromCache],
      humanPinned: Object.entries(state.factSources)
        .filter(([, src]) => src === 'human')
        .map(([k]) => k),
    },
  };
}
