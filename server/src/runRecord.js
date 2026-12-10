import { randomUUID } from 'node:crypto';
import { createRunObservability, LAYERS } from './runObservability.js';
import { displayText } from './safety.js';
import { mockTrace } from './gatewayTrace.js';

function graphqlTrace({ preset, result, mode }) {
  const query = { query: preset.query };
  if (mode === 'real') {
    const status = result.response?.status ?? null;
    let decisions = [{ id: 'reach', label: 'Reach the configured door', outcome: 'fail', basis: 'observed', evidence: result.error?.message || 'No usable response was received.' }];
    if (status === 200) decisions = [
      { id: 'authenticated', label: 'Agent key', outcome: 'pass', basis: 'inferred', evidence: 'The door answered, which indicates it accepted the configured credential. This is not a per-key policy breakdown.' },
      { id: 'graphql', label: 'GraphQL response', outcome: result.allowed ? 'pass' : 'fail', basis: 'observed', evidence: 'The returned GraphQL envelope is shown exactly. Neither its data nor its errors identify the deciding policy layer.' },
    ];
    else if (status === 401 || status === 403) decisions = [{ id: 'authenticated', label: 'Agent key', outcome: 'fail', basis: 'inferred', evidence: 'The door rejected the credential. No later field decision is inferred.' }];
    else if (status === 422) decisions = [{ id: 'field-access', label: 'Field access refusal', outcome: 'fail', basis: 'observed', evidence: 'The measured GraphQL refusal is quoted exactly. The response does not identify a deciding policy layer.' }];
    else if (status !== null) decisions = [{ id: 'status', label: `HTTP ${status}`, outcome: 'info', basis: 'observed', evidence: 'No policy success or individual field decision is inferred from this status.' }];
    return { source: 'real', request: { method: 'POST', url: '/configured-door/graphql (configured URL kept server-side)', headers: { authorization: 'Bearer <agent key, kept on the server>', 'content-type': 'application/json', accept: 'application/json' }, body: query }, response: status === null ? null : { status, headers: { 'content-type': 'application/json' }, body: result.response?.body }, decisions, record: null };
  }
  const names = ['application', 'rule', 'key'];
  const stoppedAt = result.allowed ? null : [...(result.fields || []), result.refusal].find((field) => field && !field.allowed)?.layer;
  return mockTrace({ url: '/in-process/graphql-policy', authorization: null, requestHeaders: { authorization: null, accept: null }, rpc: query, status: result.allowed ? 200 : 422, body: { fields: result.fields, refusal: result.refusal }, decisions: names.map((layer) => {
    const fields = (result.fields || []).filter((field) => field.layer === layer);
    const limit = result.limit && layer === 'application';
    const failed = limit || fields.some((field) => !field.allowed);
    const skipped = stoppedAt && !failed && names.indexOf(layer) > names.indexOf(stoppedAt);
    const evidence = limit ? `${result.refusal.message} This operation limit was computed by the lab, not reported as a gateway breakdown.` : `${fields.filter((field) => field.allowed).length} requested fields allowed here; ${fields.filter((field) => !field.allowed).length} blocked here. These attributions are the lab's explanation, not a gateway breakdown.`;
    return { id: layer, label: layer === 'application' ? 'Application policy · lab view' : layer === 'rule' ? 'Matched rule · lab view' : 'Agent key · lab assumption', outcome: failed ? 'fail' : skipped ? 'skipped' : 'pass', evidence };
  }), record: 'One local decision line is written by this lab; no product-log read occurs.' });
}
const records = new Map();
const MAX_RECORDS = 30;
const safe = (v) => displayText(v, 700) || '-';
export function decisionLine(event) { return `${event.at} graphql-field-access decision step=${safe(event.step)} actor=pingair-agent result=${event.allowed ? 'passed' : 'stopped'} run=${event.runId}`; }
export function makeHops({ runId, preset, result, mode }) {
  const source = mode === 'real' ? 'real' : 'mock';
  const steps = [{ n: 1, from: 'person', to: 'agent', title: 'Choose a fixed PingAir use case', verdict: 'ok', source, request: { method: 'IN-PROCESS', url: '/fixed-agent-map', body: { preset: preset.id, prompt: preset.prompt } }, response: { status: 200, body: { query: preset.query } } },
    { n: 2, from: 'agent', to: 'mcp', title: mode === 'mock' ? 'Evaluate all three layers before backend execution' : 'Post the generated operation to the configured door', verdict: result.allowed ? 'ok' : result.code === 'GATEWAY_REFUSED' ? 'deny' : result.error?.code === 'POLICY_REFUSED' ? 'deny' : 'error', source, request: { method: 'POST', url: mode === 'mock' ? '/in-process/policy' : '/configured-door/graphql', body: { query: preset.query } }, response: { status: result.response?.status ?? result.status ?? (result.allowed ? 200 : result.error ? 500 : 422), body: mode === 'mock' ? { fields: result.fields, refusal: result.refusal } : result.response?.body } }];
  if (mode === 'mock' && result.allowed) steps.push({ n: 3, from: 'mcp', to: 'agent', title: 'Invented PingAir backend returns only permitted fields', verdict: 'ok', source, response: { status: 200, body: result.data } });
  if (mode === 'mock' && !result.allowed && result.error?.code === 'POLICY_REFUSED') steps.push({ n: 3, from: 'mcp', to: 'agent', title: 'Backend not called: one or more computed fields was refused', verdict: 'deny', source, response: { status: 422, body: { data: null, errors: [{ message: result.message }] } } });
  return steps;
}
export async function saveRun({ preset, result, mode, now = () => new Date().toISOString(), id = randomUUID }) {
  const at = now(); const runId = id();
  result.runId = runId;
  const allowed = result.allowed; const layer = allowed ? 'resource' : result.refusal || result.code === 'GATEWAY_REFUSED' || result.error?.code === 'POLICY_REFUSED' ? 'gateway' : 'agent';
  const outcome = allowed ? 'allowed' : result.allowed === false && (result.refusal || result.code === 'GATEWAY_REFUSED' || result.error?.code === 'POLICY_REFUSED') ? 'refused' : 'info';
  const event = { at, runId, layer, outcome, message: result.message || result.error?.message || 'The fixed GraphQL operation completed.', product: mode === 'mock' ? 'local policy simulator' : 'configured door API response', allowed };
  const reasons = { person: 'The invented passenger is fixed; no sign-in or identity-provider event occurs.', agent: 'The fixed prompt-to-query map is local code, not a model call or delegation exchange.', authorize: 'This lab has no separate PingOne Authorize event.', privilege: 'This prototype reads no Privilege logs. Any gateway reply is shown only under Agent gateway.', gateway: 'No gateway decision was received in this run.', resource: 'No backend response was received in this run.' };
  reasons[layer] = mode === 'mock' ? 'This event is computed by the local lab, not read from a product log.' : 'This API response is not a product-log read.';
  reasons.gateway ||= 'The run did not reach a gateway decision.';
  reasons.resource ||= 'The run did not reach the backend.';
  const layers = LAYERS.map((id) => ({ layer: id, products: [], reason: reasons[id], ...(mode === 'mock' ? { simulated: id === layer ? [event] : [] } : { responses: outcome === 'info' ? [] : id === layer ? [event] : [] }) }));
  const observability = await createRunObservability().collectRun({ runId, startedAt: at, endedAt: at, source: mode, layers });
  const record = { runId, mode, source: mode, observability, trace: graphqlTrace({ preset, result, mode }), hops: makeHops({ runId, preset, result, mode }) };
  records.set(runId, record); console.log(decisionLine({ ...event, step: layer }));
  while (records.size > MAX_RECORDS) records.delete(records.keys().next().value);
  return record;
}
export function getRun(runId, mode) { const record = records.get(String(runId)); return record?.mode === mode ? record : null; }
export function clearRuns() { records.clear(); }
