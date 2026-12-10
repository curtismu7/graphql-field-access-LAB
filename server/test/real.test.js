import test from 'node:test';
import assert from 'node:assert/strict';
import { runReal } from '../src/real.js';
import { createApp } from '../src/app.js';
import { saveRun } from '../src/runRecord.js';
import { assertRunObservability } from '../src/runObservability.js';
import { PRESETS } from '../src/booking.js';
import { assertTrace } from '../src/gatewayTrace.js';
import { installNetguard } from '../src/netguard.js';
installNetguard();

const ENV = { GRAPHQL_DOOR_URL: 'http://localhost:9876/graphql', GRAPHQL_AGENT_KEY: 'stub-secret' };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const noUnexpectedSocial = (result) => assert.ok(!/network/i.test(result.error?.code || ''));
const expected = (result, { allowed, code, status }) => { assert.equal(result.allowed, allowed); assert.equal(result.error?.code || result.code, code); assert.equal(result.status, status); };

test('Real: missing credentials never calls the transport and locks with a reason', async () => {
  let calls = 0;
  const result = await runReal({ query: '{ healthy }', env: {}, transport: async () => { calls += 1; } });
  expected(result, { allowed: false, code: 'REAL_NOT_CONFIGURED', status: 409 });
  assert.equal(calls, 0); noUnexpectedSocial(result);
});

test('Real: posts exactly the query and server-side bearer to the configured URL, not browser policy', async () => {
  let seen;
  const result = await runReal({ query: '{ healthy }', env: ENV, transport: async (url, init) => { seen = { url: String(url), init }; return json(200, { data: { healthy: true } }); } });
  assert.equal(seen.url, ENV.GRAPHQL_DOOR_URL); assert.equal(seen.init.headers.authorization, 'Bearer stub-secret');
  assert.equal(seen.init.redirect, 'error'); assert.equal(seen.init.method, 'POST'); assert.deepEqual(JSON.parse(seen.init.body), { query: '{ healthy }' });
  assert.equal(result.allowed, true); assert.equal(result.fields.length, 0); assert.ok(!JSON.stringify(result).includes('stub-secret'));
});

test('Real: accepts a GraphQL data:null successful envelope', async () => {
  const result = await runReal({ query: '{ healthy }', env: ENV, transport: async () => json(200, { data: null }) });
  assert.equal(result.allowed, true);
});

test('Real: quotes exactly the measured HTTP 422 GraphQL refusal, including partial data rejection', async () => {
  const result = await runReal({ query: '{ email }', env: ENV, transport: async () => json(422, { data: null, errors: [{ message: 'field "email" is denied' }] }) });
  expected(result, { allowed: false, code: 'GATEWAY_REFUSED', status: 422 });
  assert.equal(result.message, 'field "email" is denied');
  const invalid = await runReal({ query: '{ email }', env: ENV, transport: async () => json(422, { data: { email: 'hostile@example.invalid' }, errors: [{ message: 'partial' }] }) });
  expected(invalid, { allowed: false, code: 'INVALID_REFUSAL_ENVELOPE', status: 502 });
});

test('Real: arbitrary 502 never infers success; the measured placeholder signal is explicit opt-in', async () => {
  const refused = await runReal({ query: '{ healthy }', env: ENV, transport: async () => json(502, {}) });
  expected(refused, { allowed: false, code: 'BACKEND_UNREACHABLE', status: 502 });
  const opted = await runReal({ query: '{ healthy }', env: { ...ENV, GRAPHQL_502_MEANS_PASSED: '1' }, transport: async () => json(502, {}) });
  assert.equal(opted.allowed, true); assert.equal(opted.backendUnreachable, true); assert.equal(opted.policyPassed, true);
});

test('Real: 401 and 403 name credential refusal and never return authorization headers', async () => {
  for (const status of [401, 403]) {
    const result = await runReal({ query: '{ healthy }', env: ENV, transport: async () => json(status, { data: null }) });
    expected(result, { allowed: false, code: 'UPSTREAM_AUTH_REFUSED', status });
    assert.ok(!JSON.stringify(result).includes('stub-secret'));
  }
});

test('Real: redirect failure fails closed and preserves no redirected bearer', async () => {
  let calls = 0;
  const result = await runReal({ query: '{ healthy }', env: ENV, transport: async () => { calls += 1; throw new TypeError('redirect mode is error'); } });
  expected(result, { allowed: false, code: 'UPSTREAM_UNREACHABLE', status: 504 }); assert.equal(calls, 1);
});

test('Real: refused connection names structured upstream failure', async () => {
  const result = await runReal({ query: '{ healthy }', env: ENV, transport: async () => { const error = new Error('fetch failed'); error.cause = { code: 'ECONNREFUSED' }; throw error; } });
  expected(result, { allowed: false, code: 'UPSTREAM_UNREACHABLE', status: 504 });
});

test('Real: abort timeout fails closed with a structured timeout', async () => {
  const result = await runReal({ query: '{ healthy }', env: { ...ENV, GRAPHQL_TIMEOUT_MS: '100' }, transport: async (_url, { signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason), { once: true }); }) });
  expected(result, { allowed: false, code: 'UPSTREAM_TIMEOUT', status: 504 });
});

test('Real: streaming body timeout and oversize body both stop without a false permit', async () => {
  const hanging = new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{')); } }));
  const timeout = await runReal({ query: '{ healthy }', env: { ...ENV, GRAPHQL_TIMEOUT_MS: '100' }, transport: async () => hanging });
  expected(timeout, { allowed: false, code: 'UPSTREAM_TIMEOUT', status: 504 });
  const large = await runReal({ query: '{ healthy }', env: ENV, transport: async () => new Response(' '.repeat(500001)) });
  expected(large, { allowed: false, code: 'UPSTREAM_TOO_LARGE', status: 502 });
});

test('Real: malformed JSON and non-GraphQL 2xx envelopes are not successes', async () => {
  for (const [response, code] of [[new Response('<html>502 proxy</html>'), 'UPSTREAM_INVALID_JSON'], [json(200, {}), 'UPSTREAM_INVALID_ENVELOPE'], [json(200, []), 'UPSTREAM_INVALID_ENVELOPE']]) {
    const result = await runReal({ query: '{ healthy }', env: ENV, transport: async () => response });
    expected(result, { allowed: false, code, status: 502 });
  }
});

test('Real: valid GraphQL errors fail closed and malformed error entries name the invalid envelope', async () => {
  const result = await runReal({ query: '{ healthy }', env: ENV, transport: async () => json(200, { data: null, errors: [{ message: 'backend could not complete' }] }) });
  expected(result, { allowed: false, code: 'BACKEND_GRAPHQL_ERROR', status: 200 });
  for (const errors of [[null], [{ detail: 'missing message' }], ['not an object']]) {
    const invalid = await runReal({ query: '{ healthy }', env: ENV, transport: async () => json(200, { data: null, errors }) });
    expected(invalid, { allowed: false, code: 'UPSTREAM_INVALID_ENVELOPE', status: 502 });
  }
  const app = createApp({ env: { ...ENV, DEMO_DEFAULT_MODE: 'real' }, transport: async () => json(200, { data: null, errors: [{ message: 'backend could not complete' }] }) });
  const response = await new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', async () => {
      try { resolve(await fetch(`http://127.0.0.1:${server.address().port}/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: PRESETS[0].prompt }) })); }
      finally { server.close(); }
    });
  });
  assert.equal(response.status, 502);
  const record = await response.json();
  assert.equal(record.error.code, 'BACKEND_GRAPHQL_ERROR');
  assert.equal(record.trace.response.status, 200);
  assert.equal(record.trace.decisions.find((decision) => decision.id === 'graphql').outcome, 'fail');
});

test('Real: bad timeout configuration and disallowed credentials in URL never call upstream', async () => {
  let calls = 0;
  for (const env of [{ ...ENV, GRAPHQL_TIMEOUT_MS: '50' }, { GRAPHQL_AGENT_KEY: 'x', GRAPHQL_DOOR_URL: 'http://key@localhost:9876/graphql' }]) {
    const result = await runReal({ query: '{ healthy }', env, transport: async () => { calls += 1; return json(200, { data: {} }); } });
    assert.equal(result.allowed, false); assert.ok(result.error);
  }
  assert.equal(calls, 0);
});

test('Real: end-to-end 422 saves only response-origin observability and has a valid run route id', async () => {
  const app = createApp({ env: { ...ENV, DEMO_DEFAULT_MODE: 'real' }, transport: async () => json(422, { data: null, errors: [{ message: 'field "email" is denied' }] }) });
  const response = await new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', async () => {
      try { resolve(await fetch(`http://127.0.0.1:${server.address().port}/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'real', prompt: PRESETS[0].prompt }) })); }
      finally { server.close(); }
    });
  });
  assert.equal(response.status, 422); const result = await response.json();
  assert.ok(result.runId); assert.equal(result.mode, 'real'); assert.ok(result.rows);
  assert.equal(result.trace.source, 'real'); assert.equal(result.trace.decisions[0].basis, 'observed'); assert.deepEqual(assertTrace(result.trace), []);
  const sanitized = JSON.parse(JSON.stringify(result).replaceAll(result.runId, '<id>'));
  assert.deepEqual(assertRunObservability(sanitized), []);
  assert.ok(result.rows.every((row) => row.origin !== 'simulated' && row.origin !== 'logged'));
});

test('Real: end-to-end unreachable response is 504 JSON with no success or fabricated field decisions', async () => {
  const app = createApp({ env: { ...ENV, DEMO_DEFAULT_MODE: 'real' }, transport: async () => { throw new Error('connection refused'); } });
  const response = await new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', async () => {
      try { resolve(await fetch(`http://127.0.0.1:${server.address().port}/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: PRESETS[0].prompt }) })); }
      finally { server.close(); }
    });
  });
  assert.equal(response.status, 504); const result = await response.json();
  assert.equal(result.allowed, false); assert.equal(result.error.code, 'UPSTREAM_UNREACHABLE');
  assert.equal(result.mode, 'real'); assert.equal(result.fields.length, 0); assert.equal(result.coverage.resource, 'not-logged');
  const sanitized = JSON.parse(JSON.stringify(result).replaceAll(result.runId, '<id>'));
  assert.deepEqual(assertRunObservability(sanitized), []);
});

test('Mock: an operation-limit refusal cannot report all three layers passed', async () => {
  const { evaluatePolicy, STARTING_LAYERS } = await import('../src/policy.js');
  const result = evaluatePolicy({ query: '{ flight { number } myBooking { reference } passengers { name } healthy }', layers: STARTING_LAYERS });
  const layers = { ...STARTING_LAYERS, application: { ...STARTING_LAYERS.application, allowedRoot: [...STARTING_LAYERS.application.allowedRoot, 'healthy'] } };
  const limitOnly = evaluatePolicy({ query: '{ flight { number } myBooking { reference } passengers { name } healthy }', layers });
  const record = await saveRun({ mode: 'mock', preset: PRESETS.find((preset) => preset.id === 'fourRoots'), result: limitOnly });
  assert.equal(record.trace.decisions[0].outcome, 'fail');
  assert.equal(record.trace.decisions[0].id, 'application');
  assert.match(record.trace.decisions[0].evidence, /exceeds maximum root fields 3/);
  assert.equal(record.trace.decisions.filter((decision) => decision.outcome === 'pass').length, 0);
  assert.equal(record.trace.decisions.filter((decision) => decision.outcome === 'skipped').length, 2);
  const mixed = await saveRun({ mode: 'mock', preset: PRESETS.find((preset) => preset.id === 'fourRoots'), result });
  assert.equal(mixed.trace.decisions[0].outcome, 'fail');
  assert.equal(mixed.trace.decisions.at(-1).outcome, 'skipped');
  assert.deepEqual(assertTrace(record.trace), []);
});

test('Real and Mock records have one run id, one outcome and no bearer; reset does not cross sources', async () => {
  const common = { id: () => '00000000-0000-4000-8000-000000000001', now: () => '2026-12-09T12:00:00.000Z', preset: PRESETS[0] };
  const mock = await saveRun({ ...common, mode: 'mock', result: { allowed: true, fields: [] } });
  const real = await saveRun({ ...common, id: () => '00000000-0000-4000-8000-000000000002', mode: 'real', result: { allowed: false, code: 'GATEWAY_REFUSED', message: 'field "flight" is denied', fields: [] } });
  for (const record of [mock, real]) {
    assert.equal(record.observability.runId, '<id>');
    assert.ok(record.runId);
    assert.deepEqual(assertTrace(record.trace), []);
    assert.equal(record.trace.source, record.mode);
    assert.ok(!JSON.stringify(record.trace).includes('stub-secret'));
    const sanitized = JSON.parse(JSON.stringify(record.observability).replaceAll(record.runId, '<id>'));
    assert.deepEqual(assertRunObservability(sanitized), []);
    assert.ok(!JSON.stringify(record).includes('stub-secret'));
  }
});
