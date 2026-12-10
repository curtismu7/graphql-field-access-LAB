import express from 'express';
const LOOPBACK = /^(?:127(?:\.\d{1,3}){3}|localhost|::1)$/i;
export function hostCheck(req, res, next) {
  let host = String(req.get('host') || '');
  try { host = new URL(`http://${host}`).hostname; } catch { /* rejected below */ }
  if (host === '[::1]') host = '::1';
  if (!LOOPBACK.test(host)) return res.status(403).json({ error: 'bad_host', message: 'The lab accepts loopback Host headers only.' });
  next();
}
export function sameOriginWrites(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (req.get('sec-fetch-site') && !['same-origin', 'none'].includes(req.get('sec-fetch-site'))) return res.status(403).json({ error: 'cross_origin', message: 'Writes must be same-origin.' });
  const origin = req.get('origin');
  if (origin) { try { if (new URL(origin).host !== req.get('host')) return res.status(403).json({ error: 'cross_origin', message: 'Writes must be same-origin.' }); } catch { return res.status(403).json({ error: 'cross_origin', message: 'Writes must be same-origin.' }); } }
  next();
}
export function requestLimits() { return express.json({ limit: '48kb', strict: true }); }
export const displayText = (value, max = 120) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '_').slice(0, max);
