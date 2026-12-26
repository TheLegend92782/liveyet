// Checks every file in features/, then writes dist/features.json and the web page.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { scanLuau } from '../src/luau.js';

const root = new URL('../', import.meta.url);
const errors = [];
const features = [];
const KNOWN = new Set(['id', 'name', 'status', 'area', 'since', 'summary', 'players', 'instead', 'note', 'apis', 'detect', 'test', 'source', 'checked']);
const isDate = (s, short) => (short ? /^\d{4}-\d\d(-\d\d)?$/ : /^\d{4}-\d\d-\d\d$/).test(s ?? '');

for (const file of readdirSync(new URL('features/', root)).sort()) {
  const bad = (m) => errors.push(`features/${file}: ${m}`);
  let f;
  try { f = JSON.parse(readFileSync(new URL(`features/${file}`, root), 'utf8')); } catch (e) { bad(`not valid JSON (${e.message})`); continue; }
  for (const k of Object.keys(f)) if (!KNOWN.has(k)) bad(`unknown field "${k}"`);
  for (const k of ['id', 'name', 'status', 'area', 'since', 'summary', 'source', 'checked']) if (!f[k]) bad(`missing "${k}"`);
  if (`${f.id}.json` !== file) bad(`id "${f.id}" must match the file name`);
  if (!['live', 'studio', 'early'].includes(f.status)) bad('status must be live, studio or early');
  if (!isDate(f.since, true)) bad('since must look like 2026-12-09');
  if (!isDate(f.checked)) bad('checked must look like 2026-12-09');
  if (!/^https:\/\/(devforum|create)\.roblox\.com\//.test(f.source ?? '')) bad('source must be a devforum.roblox.com or create.roblox.com link');
  if (f.status !== 'live' && !f.players) bad('say what players see in "players"');
  if (f.status === 'live' && !f.apis?.length) bad('a live feature needs "apis"');
  if (f.detect && (!f.test?.flags?.length || !f.test?.ignores?.length)) bad('"detect" needs "test" with at least one "flags" and one "ignores" snippet');
  for (const s of f.test?.flags ?? []) if (!scanLuau(s, [f]).length) bad(`test.flags snippet was not caught: ${JSON.stringify(s)}`);
  for (const s of f.test?.ignores ?? []) if (scanLuau(s, [f]).length) bad(`test.ignores snippet was caught by mistake: ${JSON.stringify(s)}`);
  features.push(f);
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }

features.sort((a, b) => b.since.localeCompare(a.since) || a.id.localeCompare(b.id));
const slim = features.map(({ test, ...f }) => f);
mkdirSync(new URL('dist/', root), { recursive: true });
writeFileSync(new URL('dist/features.json', root), `${JSON.stringify(slim, null, 1)}\n`);

// One self-contained page: data + scanner + zstd reader inlined, so it also works offline.
const js = (p) => readFileSync(new URL(p, root), 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '');
const zstd = readFileSync(new URL('node_modules/fzstd/umd/index.js', root), 'utf8');
const data = { features: slim };
const script = [
  zstd,
  `;(() => {\nconst unzstd = fzstd.decompress;\nconst DATA = ${JSON.stringify(data)};`,
  js('src/luau.js'), js('src/place.js'), js('src/lookup.js'), js('site/app.js'), '})();',
].join('\n').replaceAll('</script', '<\\/script');
const page = readFileSync(new URL('site/template.html', root), 'utf8')
  .replace('/*CSS*/', () => readFileSync(new URL('site/style.css', root), 'utf8'))
  .replace('/*JS*/', () => script);
writeFileSync(new URL('dist/index.html', root), page);
console.log(`${features.length} features OK (${features.filter((f) => f.status === 'live').length} live, ${features.filter((f) => f.status !== 'live').length} not yet)`);
