import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  TRAVEL_PRESETS,
  applyHumanTravelEdit,
  compileTravelWebMcpSchema,
  filterFlights,
  filterHolidays,
  lookupBookingRecord,
  parseTravelUtterance,
  reconcileTravelState,
} from '../public/lib/travel-engine.js';

describe('Meridian Travel parser, action matcher, cache reuse & provenance pinning', () => {
  it('Preset A: parses Lisbon weekend prompt and asks strictly for cabinClass and returnFlexibility', () => {
    const prompt = TRAVEL_PRESETS[0].prompt;
    const parsed = parseTravelUtterance(prompt, null);
    const state = reconcileTravelState(null, parsed, prompt, 'Instant Local', 0.4);

    assert.equal(state.intent, 'flight-search');
    assert.equal(state.facts.origin, 'LHR');
    assert.equal(state.facts.destination, 'LIS');
    assert.equal(state.facts.month, 'May');
    assert.equal(state.facts.maxBudget, '500');
    assert.equal(state.facts.directOnly, true);
    assert.deepEqual(state.missingFieldIds, ['cabinClass', 'returnFlexibility']);

    const flights = filterFlights(state.facts);
    assert.ok(flights.length >= 3);
    for (const fl of flights) {
      assert.equal(fl.origin, 'LHR');
      assert.equal(fl.destination, 'LIS');
      assert.equal(fl.stops, 0);
      assert.ok(fl.computedTotalGbp <= 500);
    }
  });

  it('Preset B: follow-up edit swaps to Barcelona + 2 adults + surfboard while keeping May, £500 & Direct cached', () => {
    const p1 = TRAVEL_PRESETS[0].prompt;
    const s1 = reconcileTravelState(null, parseTravelUtterance(p1, null), p1, 'Instant Local', 0.3);

    const p2 = TRAVEL_PRESETS[1].prompt;
    const parsed2 = parseTravelUtterance(p2, s1.intent);
    assert.equal(parsed2.isFollowUp, true);
    const s2 = reconcileTravelState(s1, parsed2, p2, 'Instant Local', 0.3);

    assert.equal(s2.intent, 'flight-search');
    assert.equal(s2.facts.origin, 'LHR');
    assert.equal(s2.facts.destination, 'BCN');
    assert.equal(s2.facts.month, 'May');
    assert.equal(s2.facts.maxBudget, '500');
    assert.equal(s2.facts.directOnly, true);
    assert.equal(s2.facts.adults, '2');
    assert.equal(s2.facts.sportsEquipment, 'Surfboard');

    assert.ok(s2.reusedFromCache.includes('origin'));
    assert.ok(s2.reusedFromCache.includes('month'));
    assert.ok(s2.reusedFromCache.includes('maxBudget'));
    assert.ok(s2.reusedFromCache.includes('directOnly'));
    assert.ok(s2.changedKeys.includes('destination'));
    assert.ok(s2.addedKeys.includes('sportsEquipment'));

    const flights = filterFlights(s2.facts);
    assert.ok(flights.length >= 2);
    for (const fl of flights) {
      assert.equal(fl.destination, 'BCN');
      assert.ok(fl.sportsAppliedGbp > 0);
      assert.ok(fl.computedTotalGbp <= 500);
    }
  });

  it('Preset C: family Greece holiday switches to holiday-package and prompts strictly for childAge', () => {
    const prompt = TRAVEL_PRESETS[2].prompt;
    const parsed = parseTravelUtterance(prompt, 'flight-search');
    const state = reconcileTravelState(null, parsed, prompt, 'Instant Local', 0.3);

    assert.equal(state.intent, 'holiday-package');
    assert.equal(state.facts.destination, 'Greece');
    assert.equal(state.facts.nights, '7 nights');
    assert.equal(state.facts.month, 'August');
    assert.equal(state.facts.boardBasis, 'All-inclusive');
    assert.equal(state.facts.adults, '2');
    assert.equal(state.facts.children, '1');
    assert.equal(state.facts.maxBudget, '2400');
    assert.deepEqual(state.missingFieldIds, ['childAge']);

    const packages = filterHolidays(state.facts);
    assert.ok(packages.length >= 3);
    for (const pkg of packages) {
      assert.equal(pkg.country, 'Greece');
      assert.equal(pkg.boardBasis, 'All-inclusive');
      assert.ok(pkg.totalPriceGbp <= 2400);
    }
  });

  it('Preset D: action matcher switches to pre-filled Online Check-In asking only for 6-character bookingRef', () => {
    const prompt = TRAVEL_PRESETS[3].prompt;
    const parsed = parseTravelUtterance(prompt, 'flight-search');
    const state = reconcileTravelState(null, parsed, prompt, 'Instant Local', 0.2);

    assert.equal(state.intent, 'flight-checkin');
    assert.equal(state.facts.flightNumber, 'BA452');
    assert.equal(state.facts.surname, 'Kinlan');
    assert.equal(state.facts.seatPreference, 'Window');
    assert.deepEqual(state.missingFieldIds, ['bookingRef']);

    const completed = applyHumanTravelEdit(state, 'bookingRef', 'x7k9m2');
    assert.equal(completed.facts.bookingRef, 'X7K9M2');
    assert.deepEqual(completed.missingFieldIds, []);
  });

  it('Preset E: action matcher switches to guarded Cancel & Refund card and never auto-submits', () => {
    const prompt = TRAVEL_PRESETS[4].prompt;
    const parsed = parseTravelUtterance(prompt, 'flight-search');
    const state = reconcileTravelState(null, parsed, prompt, 'Instant Local', 0.2);

    assert.equal(state.intent, 'cancel-refund');
    assert.equal(state.facts.bookingRef, 'REF-8821');
    assert.equal(state.facts.bookingType, 'Hotel booking');
    assert.equal(state.facts.refundRequested, true);
    assert.equal(state.actionCompleted, null);

    const record = lookupBookingRecord(String(state.facts.bookingRef));
    assert.equal(record.bookingRef, 'REF-8821');
    assert.equal(record.refundableGbp, 384);
  });

  it('pins human DOM chip edits so subsequent conflicting prose never clobbers manual adjustments', () => {
    const p1 = TRAVEL_PRESETS[0].prompt;
    const s1 = reconcileTravelState(null, parseTravelUtterance(p1, null), p1, 'Instant Local', 0.3);

    const pinned = applyHumanTravelEdit(s1, 'maxBudget', '350');
    assert.equal(pinned.facts.maxBudget, '350');
    assert.equal(pinned.factSources.maxBudget, 'human');

    const conflictText = 'Weekend in Lisbon from London in May under £600, direct flights only';
    const afterText = reconcileTravelState(
      pinned,
      parseTravelUtterance(conflictText, pinned.intent),
      conflictText,
      'Instant Local',
      0.3,
    );

    assert.equal(afterText.facts.maxBudget, '350');
    assert.equal(afterText.factSources.maxBudget, 'human');
    assert.equal(afterText.conflicts.length, 1);
    assert.equal(afterText.conflicts[0].key, 'maxBudget');
    assert.equal(afterText.conflicts[0].humanValue, '350');
    assert.equal(afterText.conflicts[0].extractedValue, '600');
  });

  it('compiles a live WebMCP tool schema synced strictly to missing Meridian Travel fields', () => {
    const p1 = TRAVEL_PRESETS[0].prompt;
    const s1 = reconcileTravelState(null, parseTravelUtterance(p1, null), p1, 'Instant Local', 0.2);
    const schema = compileTravelWebMcpSchema(s1);

    assert.equal(schema.name, 'meridian_complete_flight_search');
    assert.deepEqual(schema.inputSchema.required, ['cabinClass', 'returnFlexibility']);
    assert.deepEqual(Object.keys(schema.inputSchema.properties), ['cabinClass', 'returnFlexibility']);

    const sCheckin = reconcileTravelState(
      null,
      parseTravelUtterance(TRAVEL_PRESETS[3].prompt, null),
      TRAVEL_PRESETS[3].prompt,
      'Instant Local',
      0.2,
    );
    const checkinSchema = compileTravelWebMcpSchema(sCheckin);
    assert.equal(checkinSchema.name, 'meridian_complete_flight_checkin');
    assert.deepEqual(checkinSchema.inputSchema.required, ['bookingRef']);
    assert.equal(checkinSchema.inputSchema.properties.bookingRef.pattern, '^[A-Z0-9]{6}$');
  });
});
