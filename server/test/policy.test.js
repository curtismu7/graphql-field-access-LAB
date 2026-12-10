import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePolicy, STARTING_LAYERS, STARTING_LIMITS } from '../src/policy.js';

const policy = (query, { layers = STARTING_LAYERS, limits = STARTING_LIMITS } = {}) => evaluatePolicy({ query, layers, limits });
const field = (result, path) => result.fields.find((f) => f.path === path);

test('baseline permits a booking lookup and identifies the application policy', () => {
  const r = policy('{ myBooking { reference flight seat passengerName loyaltyTier } }');
  assert.equal(r.allowed, true);
  assert.deepEqual(r.fields.map((f) => f.layer), Array(r.fields.length).fill('application'));
  assert.equal(r.fields.length, 6);
  assert.equal(r.fields.every((f) => f.allowed), true);
  assert.equal(r.operation.type, 'query');
});

test('passenger names and nested fields are measured per requested field', () => {
  const r = policy('{ passengers { name loyaltyTier } }');
  assert.equal(r.allowed, true);
  assert.deepEqual(r.fields.map((f) => f.path), ['passengers', 'passengers.name', 'passengers.loyaltyTier']);
});

test('bare denial matches a field at depth two, with the application as deciding layer', () => {
  const r = policy('{ myBooking { passenger { email } } }');
  assert.equal(r.allowed, false);
  assert.deepEqual(field(r, 'myBooking.passenger.email'), {
    path: 'myBooking.passenger.email', name: 'email', alias: null, responsePath: 'myBooking.passenger.email',
    depth: 3, allowed: false, layer: 'application', message: 'field "email" is denied', operation: 'query',
  });
  assert.equal(r.message, 'field "email" is denied');
});

test('dotted deny matches only its root-to-leaf chain, not a sibling', () => {
  const r = policy('{ passengers { loyaltyId } myBooking { passenger { loyaltyId } } }');
  assert.equal(field(r, 'passengers.loyaltyId').allowed, false);
  assert.equal(field(r, 'myBooking.passenger.loyaltyId').allowed, true);
  assert.equal(field(r, 'passengers.loyaltyId').message, 'field path "passengers.loyaltyId" is denied');
});

test('matched rule can forbid a field and is named only in the lab view', () => {
  const r = policy('{ passengers { loyaltyTier } }', { layers: layers({ rule: { denied: ['loyaltyTier'] } }) });
  assert.equal(field(r, 'passengers.loyaltyTier').layer, 'rule');
  assert.equal(field(r, 'passengers.loyaltyTier').allowed, false);
  assert.match(r.assumptions.join(' '), /rule wording/i);
});

test('agent key is a third narrowing layer, explicitly a lab assumption', () => {
  const r = policy('{ passengers { name } }', { layers: layers({ key: { denied: ['name'] } }) });
  assert.equal(field(r, 'passengers.name').layer, 'key');
  assert.equal(r.allowed, false);
  assert.match(r.assumptions.join(' '), /agent key/i);
});

test('rule deny outside application allow cannot widen root access', () => {
  const r = policy('{ passengers { name } }', { layers: layers({ application: { allowedRoot: [] }, rule: { denied: ['name'] } }) });
  assert.equal(r.allowed, false);
  assert.equal(field(r, 'passengers.name').layer, 'rule');
});

test('rule trying to allow a root the application does not allow stays refused', () => {
  const r = policy('{ healthy }', { layers: layers({ application: { allowedRoot: ['flight'] }, rule: { allowedRoot: ['newRoot'] } }) });
  assert.equal(r.allowed, false);
  assert.equal(field(r, 'healthy').layer, 'application');
  assert.equal(r.message, 'field "healthy" is not allowed on query (operation "query(unnamed)")');
});

test('later allow lists can only intersect previous root access', () => {
  const r = policy('{ flight { number } passengers { name } }', { layers: layers({ rule: { allowedRoot: ['flight'] }, key: { allowedRoot: ['passengers'] } }) });
  assert.equal(field(r, 'flight').layer, 'key');
  assert.equal(field(r, 'passengers').layer, 'rule');
});

test('typed root entries apply only to their operation, with case preserved', () => {
  const r = policy('mutation { changeSeat(reference: "PA482", seat: "14A") { reference seat } }', { layers: layers({ application: { allowedRoot: ['mutation:changeSeat', 'query:Flight'] }, rule: {}, key: {} }) });
  assert.equal(r.allowed, true);
  assert.equal(policy('{ flight }', { layers: layers({ application: { allowedRoot: ['query:Flight'] }, rule: {}, key: {} }) }).allowed, false);
});

test('deny matching is case-sensitive lab assumption, never normalizes entries', () => {
  const r = policy('{ passengers { email } }', { layers: layers({ application: { denied: ['Email'] } }) });
  assert.equal(r.allowed, true);
  assert.deepEqual(r.layers.application.denied, ['Email']);
});

test('alias and named fragment do not evade a denied original name', () => {
  const r = policy('query Named { myBooking { passenger { contact: email } } }');
  assert.equal(field(r, 'myBooking.passenger.email').allowed, false);
  assert.equal(field(r, 'myBooking.passenger.email').responsePath, 'myBooking.passenger.contact');
  const fragment = policy('query Named { myBooking { ...BookingFields } } fragment BookingFields on Booking { passenger { address: email loyaltyId } }');
  assert.equal(fragment.message, 'field "email" is denied');
  assert.equal(field(fragment, 'myBooking.passenger.email').allowed, false);
});

test('introspection checks schema, type and typename independently', () => {
  assert.equal(policy('{ __schema { queryType { name } } }').message, 'introspection of __schema is not allowed');
  assert.equal(policy('{ __type(name: "Booking") { name } }').message, 'introspection of __type is not allowed');
  assert.equal(policy('{ myBooking { __typename } }').allowed, true);
  assert.equal(policy('{ myBooking { __typename } }', { layers: layers({ application: { blockTypename: true } }) }).allowed, false);
});

test('root, depth, alias and directive limits are deterministic lab assumptions', () => {
  assert.equal(policy('{ flight { number } myBooking { reference } passengers { name } healthy }').message,
    'operation "query(unnamed)" exceeds maximum root fields 3 (found 4)');
  const limitCases = [
    ['maxDepth', '{ myBooking { passenger { name } } }', 2],
    ['maxAliases', '{ first: myBooking { reference } second: myBooking { reference } }', 1],
    ['maxDirectives', 'query Q($skip: Boolean!) { myBooking @include(if: $skip) @skip(if: $skip) { reference } }', 1],
  ];
  for (const [limit, query, maximum] of limitCases) {
    const r = policy(query, { limits: { ...STARTING_LIMITS, maxDepth: 0, [limit]: maximum } });
    assert.equal(r.allowed, false);
    assert.equal(r.limit, limit);
    assert.match(r.assumptions.join(' '), /not observed/);
  }
});

test('named and inline fragments expand before counting root fields', () => {
  const named = policy('{ ...Roots } fragment Roots on Query { a: flight { number } b: flight { number } c: flight { number } d: flight { number } }');
  assert.equal(named.allowed, false);
  assert.equal(named.limit, 'maxRootFields');
  assert.equal(named.message, 'operation "query(unnamed)" exceeds maximum root fields 3 (found 4)');
  const inline = policy('{ ... on Query { a: flight { number } b: flight { number } c: flight { number } d: flight { number } } }');
  assert.equal(inline.allowed, false);
  assert.equal(inline.message, 'operation "query(unnamed)" exceeds maximum root fields 3 (found 4)');
  assert.equal(policy('{ ...Roots } fragment Roots on Query { flight { number } myBooking { reference } passengers { name } }').allowed, true);
  assert.equal(policy('{ first: flight { number } second: flight { number } third: flight { number } fourth: flight { number } }').message, 'operation "query(unnamed)" exceeds maximum root fields 3 (found 4)');
  assert.equal(policy('{ first: flight { number } first: flight { number } first: flight { number } first: flight { number } }').allowed, true);
});

test('inline fragments, nested fragments, named operations, aliases and depth are measured', () => {
  const r = policy('query Deep { passengers { ... on Passenger { friend { ...Names } } } } fragment Names on Passenger { nick: name }');
  assert.equal(r.allowed, true);
  assert.equal(r.operation.name, 'Deep');
  assert.equal(field(r, 'passengers.friend.name').depth, 3);
  assert.equal(field(r, 'passengers.friend.name').responsePath, 'passengers.friend.nick');
});

test('parsing, unknown fields, multiple operations and fragments cycles fail closed', () => {
  for (const query of ['', '{ nope }', 'query A { flight { number } } query B { flight { number } }', '{ ...A } fragment A on Query { ...A }']) {
    const r = policy(query);
    assert.equal(r.allowed, false);
    assert.ok(r.error);
    assert.equal(r.fields.length, 0);
  }
});

test('malformed rules and limits are rejected instead of silently weakening policy', () => {
  for (const testLayers of [null, layers({ application: { allowedRoot: 'all' } }), layers({ application: { denied: ['email.email..name'] } })]) {
    assert.throws(() => policy('{ flight { number } }', { layers: testLayers }), /layer|field|allow|deny/i);
  }
  assert.throws(() => policy('{ flight { number } }', { limits: { ...STARTING_LIMITS, maxDepth: -1 } }), /limit/i);
  assert.equal(policy('{ flight { number } }', { limits: { ...STARTING_LIMITS, maxDepth: 0 } }).allowed, true);
});

test('evaluation is pure and all nine prescribed presets are covered by later integration data', () => {
  const copied = structuredClone(STARTING_LAYERS);
  policy('{ passengers { loyaltyId } }');
  assert.deepEqual(STARTING_LAYERS, copied);
  assert.equal(Object.isFrozen(STARTING_LAYERS.application), true);
});

function layers(overrides) {
  return Object.fromEntries(Object.entries(STARTING_LAYERS).map(([name, value]) => [name, { ...value, ...(overrides[name] || {}) }]));
}
