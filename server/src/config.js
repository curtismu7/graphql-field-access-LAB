// Stable mode/config entry point. The UI may read policy metadata without secrets.
export { STARTING_LAYERS, STARTING_LIMITS, evaluatePolicy, cloneLayers, cloneLimits } from './policy.js';
export { PRESETS } from './booking.js';

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
export function realSettings(env = process.env) {
  const url = env.GRAPHQL_DOOR_URL || '';
  const key = env.GRAPHQL_AGENT_KEY || '';
  const missing = [!url && 'GRAPHQL_DOOR_URL', !key && 'GRAPHQL_AGENT_KEY'].filter(Boolean);
  let validation = null;
  if (url && key) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && LOCAL.includes(parsed.hostname))) throw new Error('Door URL must use HTTPS (or HTTP on loopback for tests).');
      if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('Door URL cannot contain credentials, query parameters or a fragment.');
    } catch (e) { validation = e.message; }
  }
  return {
    available: !missing.length && !validation,
    missing,
    lockedReason: missing.length ? `Real is locked: set ${missing.join(' and ')} in the server environment, never in the browser bundle.` : validation ? `Real is locked: ${validation}` : null,
    // The key is deliberately never returned. UI gets availability and a reason only.
    real: { door: 'lab-graphql-full', limitedDoor: 'lab-graphql-limited', blockedDoor: 'lab-graphql-blocked' },
  };
}
export function safeInfo(env = process.env) { return { app: 'graphql-field-access-lab', mode: env.DEMO_DEFAULT_MODE === 'real' && realSettings(env).available ? 'real' : 'mock', schema: 'demo-health/1', real: realSettings(env) }; }
export const resolvePort = (env = process.env) => { const port = Number(env.PORT || 7853); if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.'); return port; };
export const bindHost = (env = process.env) => env.LAB_BIND || '127.0.0.1';
export function assertBindAllowed(host, env = process.env) { if (!['127.0.0.1', '::1', 'localhost'].includes(host) && !(host === '0.0.0.0' && env.LAB_BIND === '0.0.0.0')) throw new Error('This local prototype binds to loopback only, except inside its loopback-published container.'); return host; }
