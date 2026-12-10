import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { evaluatePolicy, cloneLayers, cloneLimits, PRESETS, realSettings, safeInfo, bindHost, assertBindAllowed, resolvePort } from './config.js';
import { presetById, executeBooking } from './booking.js';
import { hostCheck, sameOriginWrites, requestLimits } from './safety.js';
import { runReal } from './real.js';
import { ModeState } from './mode.js';
import { saveRun, getRun, clearRuns } from './runRecord.js';
import { readFileSync } from 'node:fs';

export function publicRun(record) { return record ? { ...record.observability, runId: record.runId, mode: record.mode, source: record.mode } : null; }
export function createApp({ env = process.env, transport = fetch } = {}) {
  const app = express(); const modes = new ModeState(env); const settings = realSettings(env);
  if (modes.get() === 'real' && !settings.available) modes.set('mock', settings.available);
  app.disable('x-powered-by'); app.use(hostCheck); app.use('/api', sameOriginWrites, requestLimits());
  const info = () => ({ ...safeInfo(env), source: modes.get(), mode: modes.get(), realAvailable: settings.available, real: settings, runtime: 'local-only Tier 1 prototype', upstreams: 'GRAPHQL_DOOR_URL (server-side only)', requiredDoors: ['lab-graphql-full', 'lab-graphql-limited', 'lab-graphql-blocked'], requiredKeys: ['lab-graphql-key', 'lab-graphql-guest-key'] });
  app.get('/api/health', (_req, res) => res.json({ schema: 'demo-health/1', state: 'ready', source: modes.get(), realAvailable: settings.available, checks: [{ id: 'mock-offline', level: 'pass', detail: 'Fixed mapping, policy evaluation and booking execution are in process.' }, { id: 'real-config', level: 'pass', detail: settings.available ? 'Real configured; credentials remain server-side and unused in tests.' : 'Real locked; no key or door exists in this local prototype.' }] }));
  app.get('/api/info', (_req, res) => res.json(info()));
  app.get('/api/setup', (_req, res) => res.json({ ...info(), presets: PRESETS.map(({ id, category, title, prompt }) => ({ id, category, title, prompt })), layers: cloneLayers(), limits: cloneLimits() }));
  app.post('/api/mode', (req, res) => { try { if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length !== 1 || typeof req.body.source !== 'string') return res.status(400).json({ error: 'bad_mode', message: 'Send exactly {source:"mock"|"real"}.' }); return res.json({ ...info(), source: modes.set(req.body.source, settings.available) }); } catch (e) { return res.status(e.status || 400).json({ error: e.code || 'bad_mode', message: e.message, source: modes.get(), realAvailable: settings.available }); } });
  app.post('/api/reset', async (_req, res) => { modes.set('mock', settings.available); clearRuns(); res.json({ ...info(), source: 'mock', layers: cloneLayers(), limits: cloneLimits() }); });
  const preview = async (req, res, execute) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'bad_request', message: 'JSON request body required.' });
      const prompt = req.body.prompt;
      if (typeof prompt !== 'string' || !prompt.trim()) return res.status(400).json({ error: 'EMPTY_PROMPT', message: 'Enter a request. Empty input does not start a run.' });
      if (prompt.length > 600) return res.status(400).json({ error: 'PROMPT_TOO_LONG', message: 'Choose a preset; input is limited to 600 characters and is not sent to a model.' });
      const preset = presetById(prompt); if (!preset) return res.status(400).json({ error: 'UNKNOWN_PROMPT', message: 'This fixed local agent knows only the nine listed presets. No model will invent a query.' });
      const source = modes.get();
      if (execute && source === 'real') {
        const result = await runReal({ query: preset.query, env, transport, signal: req.signal });
        const record = await saveRun({ preset, result, mode: source });
        const status = result.code === 'GATEWAY_REFUSED' ? 422 : result.error ? (result.status === 200 ? 502 : result.status || 502) : 200;
        return res.status(status).json({ ...record, ...result, ...publicRun(record), talk: result.allowed ? result.backendUnreachable ? 'The explicit owner-measured signal says policy passed, but the backend is unreachable. No field decisions were reported.' : 'The configured door returned the GraphQL response; it does not name individual policy layers.' : 'The configured door did not produce a permitted GraphQL result.' });
      }
      const layers = cloneLayers(req.body.layers || undefined); const limits = cloneLimits(req.body.limits || undefined);
      const result = evaluatePolicy({ query: preset.query, layers, limits });
      if (execute && result.allowed) result.data = executeBooking(preset.query);
      if (!execute) return res.json({ ...result, query: preset.query, preset: preset.id, mode: source });
      const record = await saveRun({ preset, result, mode: source });
      return res.status(result.allowed ? 200 : result.error?.code === 'POLICY_REFUSED' ? 422 : 400).json({ ...record, ...result, ...publicRun(record), talk: preset.talk, query: preset.query, preset: preset.id, backendCalled: Boolean(result.allowed) });
    } catch (e) { return res.status(400).json({ error: e.code || 'BAD_REQUEST', message: e.message || 'The query could not be evaluated.' }); }
  };
  app.post('/api/preview', (req, res) => preview(req, res, false));
  app.post('/api/run', (req, res) => preview(req, res, true));
  app.get(['/api/run-observability/run/:runId', '/api/run-observability/:runId'], (req, res) => { const record = getRun(req.params.runId, req.query.source || modes.get()); if (!record) return res.status(404).json({ error: 'run_not_found', message: 'No run with this id exists in the current mode. It may have been cleared or evicted; no older record is substituted.' }); return res.json(publicRun(record)); });
  app.get('/docs/talk-track.md', (_req, res) => res.type('text/plain').send(readFileSync(new URL('../../docs/talk-track.md', import.meta.url), 'utf8')));
  const staticRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  app.use(express.static(staticRoot, { index: false }));
  app.get(['/', '/index.html'], (_req, res) => res.sendFile(path.join(staticRoot, 'index.html')));
  app.use((_req, res) => res.status(404).json({ error: 'not_found', message: 'The local lab has no such resource.' }));
  app.use((error, _req, res, _next) => { const malformed = error.type === 'entity.parse.failed' || error.type === 'entity.too.large'; res.status(malformed ? 400 : 500).json({ error: malformed ? 'invalid_json' : 'server_error', message: malformed ? 'Send one JSON object no larger than 48 KB.' : 'The local request failed safely. Check server output for the non-secret error.' }); });
  return app;
}
export function startHttpServer({ app = createApp(), port = resolvePort(), host = assertBindAllowed(bindHost()) } = {}) {
  return new Promise((resolve, reject) => { const server = app.listen(port, host, () => resolve({ server, url: `http://${host}:${server.address().port}/` })); server.once('error', reject); });
}
