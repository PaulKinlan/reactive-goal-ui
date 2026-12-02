export type TravelIntentId = 'flight-search' | 'holiday-package' | 'flight-checkin' | 'cancel-refund';
export type TravelFactSource = 'extracted' | 'human';

export interface TravelFieldDef {
  id: string;
  label: string;
  chipPrefix: string;
  inputType: 'text' | 'select' | 'boolean';
  options?: string[];
  cycleValues?: string[];
  placeholder?: string;
  required: boolean;
  removable: boolean;
  when?: (facts: Record<string, unknown>) => boolean;
  conditionalLabel?: string;
  helpText: string;
}

export interface TravelPreset {
  id: string;
  label: string;
  subtitle: string;
  prompt: string;
  mode: 'fresh' | 'followup';
}

export interface TravelConflict {
  key: string;
  humanValue: unknown;
  extractedValue: unknown;
}

export interface TravelState {
  intent: TravelIntentId;
  queryText: string;
  facts: Record<string, unknown>;
  factSources: Record<string, TravelFactSource>;
  conflicts: TravelConflict[];
  reusedFromCache: string[];
  changedKeys: string[];
  addedKeys: string[];
  missingFieldIds: string[];
  engineLabel: string;
  lastParseMs: number;
  revision: number;
  selectedOfferId: string | null;
  actionCompleted: { title: string; detail: string; code: string } | null;
}

export interface FlightOption {
  id: string;
  airline: string;
  flightCode: string;
  origin: string;
  originCity: string;
  destination: string;
  destinationCity: string;
  departTime: string;
  arriveTime: string;
  duration: string;
  stops: number;
  stopLabel: string;
  basePriceGbp: number;
  months: string[];
  sportsFeeGbp: number;
  baggageNote: string;
}

export interface HolidayOption {
  id: string;
  resortName: string;
  location: string;
  country: string;
  stars: number;
  boardBasis: string;
  nights: number;
  months: string[];
  route: string;
  totalPriceGbp: number;
  highlights: string[];
  familyFriendly: boolean;
}

export interface BookingRecord {
  bookingRef: string;
  itemType: string;
  propertyTitle: string;
  dates: string;
  roomSummary: string;
  amountPaidGbp: number;
  paymentMethod: string;
  refundableGbp: number;
  policySummary: string;
}

export interface FlightStatusRecord {
  flightNumber: string;
  airline: string;
  origin: string;
  originTerminal: string;
  destination: string;
  destinationTerminal: string;
  departTime: string;
  boardingTime: string;
  aircraft: string;
  gateHint: string;
  checkinStatus: string;
}

export interface TravelWebMcpSchema {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: 'string' | 'boolean'; title: string; description: string; enum?: string[]; pattern?: string }>;
    required: string[];
    additionalProperties: false;
  };
  frontierMeta: {
    intent: TravelIntentId;
    satisfiedCount: number;
    missingCount: number;
    reusedFromCache: string[];
    humanPinned: string[];
  };
}

export declare const TRAVEL_PRESETS: TravelPreset[];
export declare const TRAVEL_INTENT_SCHEMAS: Record<
  TravelIntentId,
  { id: TravelIntentId; title: string; badge: string; toolName: string; fields: TravelFieldDef[] }
>;
export declare const FLIGHT_INVENTORY: FlightOption[];
export declare const HOLIDAY_INVENTORY: HolidayOption[];
export declare const BOOKING_RECORDS: Record<string, BookingRecord>;
export declare const FLIGHT_STATUS_RECORDS: Record<string, FlightStatusRecord>;

export declare function getCityNameForCode(code: string): string;
export declare function canonicalizeTravelField(intent: TravelIntentId, fieldId: string, value: unknown): unknown;
export declare function formatTravelChipValue(intent: TravelIntentId, fieldId: string, value: unknown): string;
export declare function isFollowUpEdit(text: string): boolean;
export declare function parseTravelUtterance(
  text: string,
  currentIntent?: TravelIntentId | null,
): { intent: TravelIntentId; extracted: Record<string, unknown>; isFollowUp: boolean };
export declare function solveTravelMissingFields(intent: TravelIntentId, facts: Record<string, unknown>): TravelFieldDef[];
export declare function reconcileTravelState(
  prevState: TravelState | null,
  parsed: { intent: TravelIntentId; extracted: Record<string, unknown>; isFollowUp: boolean },
  rawText: string,
  engineLabel: string,
  durationMs: number,
): TravelState;
export declare function applyHumanTravelEdit(state: TravelState, key: string, value: unknown): TravelState;
export declare function filterFlights(
  facts: Record<string, unknown>,
): Array<FlightOption & { computedTotalGbp: number; perAdultGbp: number; sportsAppliedGbp: number }>;
export declare function filterHolidays(facts: Record<string, unknown>): HolidayOption[];
export declare function lookupBookingRecord(ref: string): BookingRecord;
export declare function lookupFlightStatus(flightNumber: string): FlightStatusRecord;
export declare function compileTravelWebMcpSchema(state: TravelState): TravelWebMcpSchema;
