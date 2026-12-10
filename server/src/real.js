import { withDoorNetwork } from './netguard.js';
import { realSettings } from './config.js';
const refusal = (body, status) => ({ allowed: false, message: body?.errors?.[0]?.message || `The gateway refused the request with HTTP ${status}.`, refusal: true, fields: [], status, response: { status, body } });
export async function runReal({ query, env = process.env, transport = fetch, signal }) {
  const settings = realSettings(env);
  if (!settings.available) return { allowed: false, fields: [], error: { code: 'REAL_NOT_CONFIGURED', message: settings.lockedReason }, status: 409 };
  const door = new URL(env.GRAPHQL_DOOR_URL);
  try {
    return await withDoorNetwork(door.origin, async () => {
      const timeoutMs = Number(env.GRAPHQL_TIMEOUT_MS || 6000);
      if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) return { allowed: false, fields: [], error: { code: 'BAD_TIMEOUT_CONFIG', message: 'GRAPHQL_TIMEOUT_MS must be 100–30000 milliseconds. No call was made.' }, status: 500 };
      const timeout = AbortSignal.timeout(timeoutMs);
      const composed = signal ? AbortSignal.any([signal, timeout]) : timeout;
      let response;
      try {
        response = await transport(door, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${env.GRAPHQL_AGENT_KEY}` }, body: JSON.stringify({ query }), redirect: 'error', signal: composed });
      } catch (error) {
        const timedOut = !signal?.aborted && (error.name === 'TimeoutError' || composed.aborted);
        return { allowed: false, fields: [], error: { code: timedOut ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE', message: timedOut ? `The configured door timed out after ${timeoutMs} milliseconds. The request failed closed; no policy success is inferred.` : 'The configured door could not be reached or refused the connection. The request failed closed; no policy success is inferred.' }, status: 504 };
      }
      let text;
      if (!response.body) return { allowed: false, fields: [], error: { code: 'UPSTREAM_INVALID_RESPONSE', message: 'The gateway returned no readable response body; no policy success is inferred.' }, status: 502 };
      const reader = response.body.getReader();
      const chunks = [];
      let bytes = 0;
      try {
        while (true) {
          const { done, value } = await Promise.race([
            reader.read(),
            new Promise((_, reject) => {
              const expire = () => { composed.removeEventListener('abort', expire); reject(new Error('upstream response timed out')); };
              if (composed.aborted) expire(); else composed.addEventListener('abort', expire, { once: true });
            }),
          ]);
          if (done) break;
          bytes += value.byteLength;
          if (bytes > 500000) return { allowed: false, fields: [], error: { code: 'UPSTREAM_TOO_LARGE', message: 'The gateway response exceeded 500,000 bytes and failed closed.' }, status: 502 };
          chunks.push(value);
        }
      } catch {
        return { allowed: false, fields: [], error: { code: signal?.aborted ? 'REQUEST_CANCELLED' : 'UPSTREAM_TIMEOUT', message: signal?.aborted ? 'The request was cancelled; no policy success is inferred.' : `Reading the configured door response timed out after ${timeoutMs} milliseconds; no policy success is inferred.` }, status: 504 };
      } finally { reader.cancel().catch(() => {}); }
      text = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8');
      let body = null; try { body = text ? JSON.parse(text) : {}; } catch { return { allowed: false, fields: [], error: { code: 'UPSTREAM_INVALID_JSON', message: 'The gateway returned a non-JSON response; no policy success is inferred.' }, status: 502 }; }
      if (response.status === 422) {
        if (body?.data !== null || !Array.isArray(body.errors) || !body.errors.length || typeof body.errors[0]?.message !== 'string') return { allowed: false, fields: [], error: { code: 'INVALID_REFUSAL_ENVELOPE', message: 'HTTP 422 was not the measured GraphQL refusal envelope. No policy decision is inferred.' }, status: 502 };
        return { ...refusal(body, 422), code: 'GATEWAY_REFUSED', status: 422 };
      }
      // Arbitrary upstream 502s never mean policy success. The provisional signal requires an explicit owner-measured opt-in.
      if (response.status === 502 && env.GRAPHQL_502_MEANS_PASSED === '1') return { allowed: true, policyPassed: true, backendUnreachable: true, fields: [], message: 'The door explicitly reports HTTP 502 as its measured backend-unreachable signal. This is not backend data or a field-level gateway decision.', response: { status: response.status, body }, status: 200 };
      if ([502, 503, 504].includes(response.status)) return { allowed: false, fields: [], error: { code: 'BACKEND_UNREACHABLE', message: `The gateway returned HTTP ${response.status}; it does not establish that policy passed. No GraphQL data or per-field decisions are inferred.` }, response: { status: response.status, body }, status: 502 };
      if (response.status === 401 || response.status === 403) return { allowed: false, fields: [], error: { code: 'UPSTREAM_AUTH_REFUSED', message: `The door refused or rejected the configured credential with HTTP ${response.status}.` }, response: { status: response.status, body }, status: response.status };
      if (!response.ok) return { allowed: false, fields: [], error: { code: 'UPSTREAM_HTTP_ERROR', message: `The door returned HTTP ${response.status}; no policy success is inferred.` }, response: { status: response.status, body }, status: 502 };
      if (Array.isArray(body?.errors) && body.errors.length) {
        if (body.errors.some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entry.message !== 'string')) return { allowed: false, fields: [], error: { code: 'UPSTREAM_INVALID_ENVELOPE', message: 'The GraphQL errors envelope contains an entry without a string message; no policy decision is inferred.' }, response: { status: response.status, body }, status: 502 };
        return { allowed: false, fields: [], error: { code: 'BACKEND_GRAPHQL_ERROR', message: `The backend returned GraphQL errors: ${body.errors.map((e) => e.message).join(' ')}` }, response: { status: response.status, body }, status: 200 };
      }
      if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.hasOwn(body, 'data')) return { allowed: false, fields: [], error: { code: 'UPSTREAM_INVALID_ENVELOPE', message: 'The successful HTTP response is not a GraphQL envelope with a data member; no policy success is inferred.' }, status: 502 };
      return { allowed: true, fields: [], message: 'The door returned a GraphQL response. It does not identify per-field policy decisions.', response: { status: response.status, body }, status: 200 };
    });
  } catch {
    return { allowed: false, fields: [], error: { code: 'UPSTREAM_BLOCKED', message: 'The configured upstream request was blocked by the local network guard. No policy decision is inferred.' }, status: 502 };
  }
}
