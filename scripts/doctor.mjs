#!/usr/bin/env node
// Local preflight only: reads no credentials and makes no upstream request.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* optional */ }
const { realSettings, resolvePort, bindHost, assertBindAllowed } = await import('../server/src/config.js');
let failures = 0;
function report(ok, name, detail) { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${detail}`); }
for (const file of ['web/src/App.jsx', 'web/src/agent-run/ConsoleViews.jsx', 'server/src/policy.js', 'docs/talk-track.md', 'docs/content-pack.schema.json']) report(fs.existsSync(path.join(root, file)), 'files', file);
const settings = realSettings(process.env);
report(true, 'mock', 'Fixed agent, policy engine and invented backend are fully in process.');
report(true, 'real', settings.available ? 'Configured server-side; preflight makes no upstream call.' : settings.lockedReason);
try { assertBindAllowed(bindHost(process.env), process.env); report(true, 'bind', bindHost(process.env)); } catch (error) { report(false, 'bind', error.message); }
const port = resolvePort(process.env);
await new Promise((resolve) => {
 const server = net.createServer();
 server.once('error', (error) => { report(false, 'port', `${port} unavailable (${error.code}); choose a free PORT.`); resolve(); });
 server.listen(port, '127.0.0.1', () => server.close(() => { report(true, 'port', `${port} is free on host loopback.`); resolve(); }));
});
process.exitCode = failures ? 1 : 0;
