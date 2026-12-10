import test from 'node:test';
import assert from 'node:assert/strict';
import { SCHEMA_SDL, executeBooking, PRESETS, presetById } from '../src/booking.js';
import { evaluatePolicy } from '../src/config.js';

// These hand-written expectations are the demo contract, not snapshots.
const EXPECTED = {
  booking: { query: /myBooking/, fields: ['myBooking', 'myBooking.reference', 'myBooking.flight', 'myBooking.seat', 'myBooking.passengerName', 'myBooking.loyaltyTier'], allowed: true },
  passengers: { query: /passengers/, fields: ['passengers', 'passengers.name', 'passengers.loyaltyTier'], allowed: true },
  nestedDeny: { query: /email/, fields: ['myBooking.passenger.email'], allowed: false },
  dottedDeny: { query: /loyaltyId/, fields: ['passengers.loyaltyId'], allowed: false },
  mutation: { query: /mutation.*changeSeat/s, fields: ['changeSeat'], allowed: false },
  introspection: { query: /__schema/, fields: ['__schema'], allowed: false },
  fourRoots: { query: /healthy/, fields: ['healthy'], allowed: false },
  fragment: { query: /fragment.*email/s, fields: ['myBooking.passenger.email'], allowed: false },
  aliasDeny: { query: /contact:\s*email/, fields: ['myBooking.passenger.email'], allowed: false },
};

test('exactly nine required preset cases have distinct hand-written expectations', () => {
  assert.deepEqual(Object.keys(EXPECTED).sort(), PRESETS.map((p) => p.id).sort());
  for (const p of PRESETS) {
    const e = EXPECTED[p.id];
    assert.match(p.query, e.query);
    const r = evaluatePolicy({ query: p.query });
    assert.equal(r.allowed, e.allowed, p.id);
    for (const path of e.fields) assert.ok(r.fields.some((f) => f.path === path && f.allowed === e.allowed), p.id + path);
    assert.ok(p.prompt.length > 12);
  }
});

test('every allowed preset executes against the local schema with invented PingAir data', () => {
  for (const p of PRESETS) {
    const r = evaluatePolicy({ query: p.query });
    if (!r.allowed) continue;
    const out = executeBooking(p.query);
    assert.equal(out.errors, undefined, p.id);
    assert.ok(out.data);
    const serialized = JSON.stringify(out.data);
    if (p.id === 'booking') assert.match(serialized, /PA482/);
    if (p.id === 'passengers') assert.match(serialized, /Amara Okafor/);
  }
});

test('dotted path sibling query returns real stub data, not a fabricated field', async () => {
  const query = '{ myBooking { passenger { loyaltyId name } } }';
  const r = evaluatePolicy({ query });
  assert.equal(r.allowed, true);
  const out = executeBooking(query);
  assert.equal(out.data.myBooking.passenger.loyaltyId, 'PG-44821');
});

test('schema uses only invented data and includes the specified mutation', () => {
  const fixture = executeBooking('mutation { changeSeat(reference: "PA482", seat: "14A") { reference seat } }');
  assert.equal(fixture.data.changeSeat.seat, '14A');
  assert.equal(presetById('dottedDeny').title.length > 5, true);
  assert.doesNotMatch(SCHEMA_SDL, /salary|Acme/);
});

test('fixed agent mapping never sends input to an LLM and rejects unknown prompts', () => {
  for (const p of PRESETS) assert.equal(presetById(p.prompt).id, p.id);
  assert.equal(presetById('not a preset'), null);
  assert.equal(presetById(''), null);
});
