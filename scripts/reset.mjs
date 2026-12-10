#!/usr/bin/env node
const base = new URL(process.argv[2] || `http://127.0.0.1:${process.env.PORT || 7853}`);
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(base.hostname)) throw new Error('Reset is loopback-only.');
const response = await fetch(new URL('/api/reset', base), { method: 'POST', headers: { origin: base.origin } });
const body = await response.json();
if (!response.ok) throw new Error(body.message || `Reset failed with HTTP ${response.status}.`);
console.log(`Reset: ${body.source}; app allow ${body.layers.application.allowedRoot.join(' ')}; runs cleared.`);
