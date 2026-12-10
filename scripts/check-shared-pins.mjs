import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifests = [];
function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (entry.name.endsWith('.sha256')) manifests.push(file);
  }
}
walk(path.join(root, 'web/src'));
let count = 0;
for (const manifest of manifests) {
  // This manifest pins paths across server/ and web/; its canonical checker
  // below owns its whole path and hash contract.
  if (path.basename(manifest) === 'run-observability.sha256') continue;
  const directory = path.dirname(manifest);
  for (const line of fs.readFileSync(manifest, 'utf8').split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const [expected, listed, ...extra] = line.trim().split(/\s+/);
    // Single-file JsonPane manifests pin the local file without a manifest filename field.
    if (manifest.endsWith('JsonPane.css.sha256') || manifest.endsWith('JsonPane.sha256')) {
      const target = manifest.replace(/\.sha256$/, '.jsx').replace(/\.css\.jsx$/, '.css');
      if (expected !== createHash('sha256').update(fs.readFileSync(target)).digest('hex')) throw new Error(`${manifest}: changed vendored file`);
      count += 1;
      continue;
    }
    if (extra.length || !expected || !listed || (path.isAbsolute(listed) || listed.split('/').includes('..'))) throw new Error(`${manifest}: invalid pin ${line}`);
    const atRoot = /^(?:web|server)\//.test(listed);
    const filename = atRoot ? path.join(root, listed) : path.basename(manifest) === 'gateway-trace.sha256' && listed === 'gatewayTrace.js' ? path.join(root, 'server/src', listed) : path.resolve(directory, listed);
    const file = filename;
    if (!fs.existsSync(file)) throw new Error(`${manifest}: missing ${filename}`);
    const actual = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (actual !== expected) throw new Error(`${manifest}: changed vendored file ${filename}`);
    count += 1;
  }
  console.log(`pin ok: ${path.relative(root, manifest)}`);
}
console.log(`${manifests.length} manifests verified; ${count} byte-for-byte pins.`);
