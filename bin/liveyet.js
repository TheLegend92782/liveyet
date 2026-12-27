#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { features, lookup, scanLuau, scanPlace, STATUS } from '../src/index.js';

const HELP = `liveyet: is this Roblox feature live yet?

  liveyet UIBlur              look up one feature
  liveyet check [path ...]    check scripts and place files (default: this folder)
  liveyet list [live|studio|early]

Options
  --json      print JSON
  --strict    also fail on "maybe" matches
  --allow a,b skip these feature ids

check reads .luau .lua .rbxl .rbxm .rbxlx .rbxmx
Exit code: 0 = fine, 1 = found something that is not live, 2 = error`;

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (n) => (s) => (color ? `\x1b[${n}m${s}\x1b[0m` : s);
const [red, green, yellow, dim, bold] = [31, 32, 33, 2, 1].map(paint);
const SKIP = new Set(['node_modules', '.git', 'Packages', 'ServerPackages', 'DevPackages', '_Index']);
const CODE = new Set(['.luau', '.lua']);
const PLACE = new Set(['.rbxl', '.rbxm', '.rbxlx', '.rbxmx']);

function die(msg) { console.error(msg); process.exit(2); }

function* walk(path, onError, top = true) {
  let s;
  try { s = statSync(path); } catch { die(`Can't find ${path}`); }
  const ext = extname(path).toLowerCase();
  if (!s.isDirectory()) { if (top || CODE.has(ext) || PLACE.has(ext)) yield path; return; }
  let entries;
  try { entries = readdirSync(path, { withFileTypes: true }); } catch (e) { onError(path, e); return; }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.isSymbolicLink() || SKIP.has(e.name)) continue;
    yield* walk(join(path, e.name), onError, false);
  }
}

function show(f) {
  const s = STATUS[f.status];
  const tag = f.status === 'live' ? green(s.short) : red(s.short);
  console.log(`\n${tag}  ${bold(f.name)}  ${dim(`${s.label}, since ${f.since}`)}`);
  console.log(`  ${f.summary}`);
  if (f.players) console.log(`  ${bold('In live games:')} ${f.players}`);
  if (f.instead) console.log(`  ${bold(f.status === 'live' ? 'Good to know:' : 'Use for now:')} ${f.instead}`);
  if (f.note) console.log(`  ${bold('Note:')} ${f.note}`);
  if (f.status !== 'live' && !f.detect) console.log(`  ${bold('Heads up:')} check can't find this one, look for it yourself.`);
  if (f.apis) console.log(`  ${dim(f.apis.join('  '))}`);
  console.log(`  ${dim(`${f.source}  (checked ${f.checked})`)}`);
}

const args = process.argv.slice(2);
const opts = { json: false, strict: false, allow: [] };
const rest = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--json') opts.json = true;
  else if (args[i] === '--strict') opts.strict = true;
  else if (args[i] === '--allow') {
    const ids = (args[++i] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!ids.length) die('--allow needs a feature id, for example --allow ui-blur');
    opts.allow.push(...ids);
  }
  else if (args[i] === '-h' || args[i] === '--help') { console.log(HELP); process.exit(0); }
  else if (args[i].startsWith('--')) die(`Unknown option ${args[i]}\n\n${HELP}`);
  else rest.push(args[i]);
}
for (const id of opts.allow) if (!features.some((f) => f.id === id)) die(`--allow: no feature called "${id}"`);

const [cmd, ...params] = rest;
if (!cmd) { console.log(HELP); process.exit(0); }

if (cmd === 'list') {
  const list = features.filter((f) => !params[0] || f.status === params[0]);
  if (!list.length) die(`Nothing with status "${params[0]}". Use live, studio or early.`);
  if (opts.json) console.log(JSON.stringify(list, null, 2));
  else for (const f of list) console.log(`${(f.status === 'live' ? green : red)(STATUS[f.status].label.padEnd(13))} ${f.since.padEnd(11)} ${f.name}`);
} else if (cmd === 'check') {
  const rules = features.filter((f) => f.status !== 'live' && f.detect && !opts.allow.includes(f.id));
  const byId = new Map(features.map((f) => [f.id, f]));
  const results = [];
  const broken = [];
  let files = 0;
  for (const p of params.length ? params : ['.']) {
    for (const file of walk(p, (dir, e) => broken.push({ file: relative(process.cwd(), dir) || dir, error: e.message }))) {
      const ext = extname(file).toLowerCase();
      if (!CODE.has(ext) && !PLACE.has(ext)) die(`Can't read ${file}. Give me a script or a place file.`);
      const name = relative(process.cwd(), file) || file;
      try {
        const found = CODE.has(ext) ? scanLuau(readFileSync(file, 'utf8'), rules) : scanPlace(new Uint8Array(readFileSync(file)), rules).findings;
        for (const x of found) results.push({ file: name, ...x });
        files++;
      } catch (e) { broken.push({ file: name, error: e.message }); }
    }
  }
  const bad = results.filter((r) => r.sure || opts.strict);
  if (opts.json) console.log(JSON.stringify({ files, results: results.map((r) => ({ ...r, feature: byId.get(r.id) })), errors: broken }, null, 2));
  else {
    for (const id of new Set(results.map((r) => r.id))) {
      const f = byId.get(id);
      const hits = results.filter((r) => r.id === id);
      console.log(`\n${hits.some((h) => h.sure) ? red('NOT LIVE') : yellow('MAYBE')}  ${bold(f.name)}  ${dim(STATUS[f.status].label)}`);
      for (const h of hits.slice(0, 10)) console.log(`  ${h.file}${h.where ? ` > ${h.where}` : ''}${h.line ? `:${h.line}` : ''}  ${dim(h.match + (h.sure ? '' : ' (maybe)'))}`);
      if (hits.length > 10) console.log(dim(`  and ${hits.length - 10} more`));
      console.log(`  ${bold('Players see:')} ${f.players}`);
      if (f.instead) console.log(`  ${bold('Use for now:')} ${f.instead}`);
      console.log(`  ${dim(f.source)}`);
    }
    for (const b of broken) console.error(`\n${red("CAN'T READ")}  ${b.file}: ${b.error}`);
    const blind = features.filter((f) => f.status !== 'live' && !f.detect);
    const n = new Set(bad.map((r) => r.id)).size;
    const maybe = new Set(results.map((r) => r.id)).size - n;
    if (!files && broken.length) console.log(yellow('\nNothing was checked.'));
    else if (!files) console.log(yellow('No scripts or place files found here, so nothing was checked.'));
    else console.log(`\n${n ? red(`${n} feature${n > 1 ? 's' : ''} not live yet`) : broken.length ? yellow('Not everything could be checked') : green('Nothing here is known to be stuck in beta')}${maybe ? yellow(`, ${maybe} to look at`) : ''}  ${dim(`(${files} file${files === 1 ? '' : 's'} checked${broken.length ? `, ${broken.length} could not be read` : ''})`)}`);
    if (files && blind.length) console.log(dim(`Only covers features on the list. Can't be checked, look yourself: ${blind.map((f) => f.name).join('; ')}.`));
  }
  // exitCode, not exit(): long output to a pipe must finish first.
  process.exitCode = broken.length || !files ? 2 : bad.length ? 1 : 0;
} else {
  const q = rest.join(' ');
  const hits = lookup(q, features).slice(0, 5);
  if (opts.json) console.log(JSON.stringify(hits, null, 2));
  else if (!hits.length) { console.log(`I don't have "${q}" yet. That does NOT mean it is live.\nCheck https://devforum.roblox.com/c/updates/announcements/36, then add it (see CONTRIBUTING.md).`); }
  else hits.forEach(show);
  process.exitCode = hits.length ? 0 : 2;
}
