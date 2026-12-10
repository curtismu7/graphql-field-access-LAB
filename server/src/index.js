import { installNetguard } from './netguard.js';
installNetguard();
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, startHttpServer } from './app.js';
import { assertBindAllowed, bindHost, resolvePort } from './config.js';
try { process.loadEnvFile(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env')); } catch { /* optional local file */ }
const { url } = await startHttpServer({ app: createApp(), port: resolvePort(), host: assertBindAllowed(bindHost()) });
console.log(`graphql-field-access-LAB at ${url} (local-only; health /api/health)`);
