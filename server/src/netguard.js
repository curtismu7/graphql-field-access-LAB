// The Mock never opens a non-loopback connection. During one Real call only the exact configured door origin is allowed.
import net from 'node:net';
import dns from 'node:dns';
import dgram from 'node:dgram';
import { AsyncLocalStorage } from 'node:async_hooks';
let installed = null;
let allowedOrigin = null;
let chain = Promise.resolve();
const context = new AsyncLocalStorage();
const loopback = (host) => ['localhost', '::1'].includes(String(host).replace(/^\[|\]$/g, '')) || /^127\./.test(host);
const matches = (host, port) => { if (!allowedOrigin) return false; const u = new URL(allowedOrigin); return u.hostname.replace(/^\[|\]$/g, '') === String(host).replace(/^\[|\]$/g, '') && (port == null || Number(u.port || (u.protocol === 'https:' ? 443 : 80)) === Number(port)); };
const permitted = (host, port) => context.getStore() ? matches(host, port) : loopback(host);
export function installNetguard() {
  if (installed) return installed;
  const attempts = [];
  const original = { connect: net.Socket.prototype.connect, lookup: dns.lookup, fetch: globalThis.fetch, send: dgram.Socket.prototype.send };
  net.Socket.prototype.connect = function (...args) {
    const a = Array.isArray(args[0]) ? args[0] : args;
    const options = a[0] && typeof a[0] === 'object' ? a[0] : {};
    const host = options.path ? 'unix-socket' : options.host || (typeof a[1] === 'string' ? a[1] : 'localhost');
    const port = options.port || (typeof a[0] === 'number' ? a[0] : 80);
    if (!permitted(host, port)) { attempts.push(`socket:${host}`); throw new Error(`network blocked: ${host}`); }
    return original.connect.apply(this, args);
  };
  dns.lookup = function (host, ...args) {
    if (!permitted(host) && !['0.0.0.0', '::'].includes(host)) { attempts.push(`dns:${host}`); const cb = args.find((a) => typeof a === 'function'); if (cb) return cb(new Error(`network blocked: ${host}`)); throw new Error(`network blocked: ${host}`); }
    return original.lookup.call(dns, host, ...args);
  };
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (context.getStore() ? url.origin !== allowedOrigin : !loopback(url.hostname)) { attempts.push(`fetch:${url.hostname}`); throw new Error(`network blocked: ${url.hostname}`); }
    return original.fetch(input, init);
  };
  dgram.Socket.prototype.send = function (...args) {
    const rest = args.slice(1); const address = typeof rest[1] === 'number' ? rest[3] : rest[1];
    if (address && typeof address === 'string' && !permitted(address)) { attempts.push(`udp:${address}`); throw new Error(`network blocked: ${address}`); }
    return original.send.apply(this, args);
  };
  installed = { attempts, restore() { net.Socket.prototype.connect = original.connect; dns.lookup = original.lookup; globalThis.fetch = original.fetch; dgram.Socket.prototype.send = original.send; allowedOrigin = null; installed = null; } };
  return installed;
}
export function withDoorNetwork(origin, action) {
  const run = async () => { allowedOrigin = origin; try { return await context.run(true, action); } finally { allowedOrigin = null; } };
  const result = chain.then(run, run);
  chain = result.catch(() => {});
  return result;
}
export async function netguardSelfTest() {
  const guard = installNetguard(); const before = guard.attempts.length; const results = [];
  const check = async (name, fn) => { try { await fn(); results.push(`${name}: not blocked`); } catch (e) { results.push(`${name}: ${/network blocked/.test(e.message) ? 'blocked' : 'unexpected error'}`); } };
  await check('fetch', () => fetch('http://netguard.invalid', { signal: AbortSignal.timeout(500) }));
  await check('dns', () => new Promise((resolve, reject) => dns.lookup('netguard.invalid', (e) => e ? reject(e) : resolve())));
  await check('socket', () => { const socket = new net.Socket(); try { socket.connect(80, 'netguard.invalid'); } finally { socket.destroy(); } });
  const blocked = guard.attempts.length - before; guard.attempts.length = before;
  return { ok: results.every((r) => r.endsWith(': blocked')) && blocked === 3, blocked, detail: results.join('; ') };
}
