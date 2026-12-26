// Looks for Roblox announcements that may change the list. Prints markdown; prints nothing if all is quiet.
// Usage: node scripts/watch.js [days]
import { readdirSync, readFileSync } from 'node:fs';

const BASE = 'https://devforum.roblox.com';
const days = Number(process.argv[2] ?? 8);
const since = Date.now() - days * 864e5;
const root = new URL('../', import.meta.url);
const features = readdirSync(new URL('features/', root)).map((f) => JSON.parse(readFileSync(new URL(`features/${f}`, root), 'utf8')));
const topicOf = (url) => Number(/\/t\/(?:[^/]+\/)?(\d+)/.exec(url)?.[1]);
const known = new Map(features.map((f) => [topicOf(f.source), f]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  await wait(1200); // be polite to the forum
  const r = await fetch(BASE + path, { headers: { 'user-agent': 'liveyet-watch', accept: 'application/json' } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}
const clean = (s) => s.replace(/[[\]|<>@`]/g, ' ').replace(/\s+/g, ' ').trim();
const line = (id, title, extra = '') => `- [ ] [${clean(title)}](${BASE}/t/${id})${extra}`;

const fresh = [];
for (let page = 0; page < 4; page++) {
  const { topic_list: { topics } } = await get(`/c/updates/announcements/36/l/latest.json?page=${page}&order=created`);
  for (const t of topics) {
    if (Date.parse(t.created_at) >= since && !known.has(t.id) && /\b(beta|early access|full release|now live|released?|available|introducing)\b/i.test(t.title)) fresh.push(line(t.id, t.title, `, ${t.created_at.slice(0, 10)}`));
  }
  if (topics.filter((t) => !t.pinned).every((t) => Date.parse(t.created_at) < since)) break;
}

const moved = [];
const missed = [];
for (const [id, f] of known) {
  if (f.status === 'live' || !id) continue;
  try {
    const t = await get(`/t/${id}.json`);
    const released = /\b(full release|released|now live|out of beta)\b/i.test(t.title);
    const edited = Date.parse(t.post_stream.posts[0].updated_at) >= since;
    if (released) moved.push(line(id, t.title, `. The title says released, but \`${f.id}\` is still "${f.status}".`));
    else if (edited) moved.push(line(id, t.title, `. First post was edited, check \`${f.id}\`.`));
  } catch (e) { missed.push(`- ${f.id}: ${e.message}`); }
}

const out = [];
if (fresh.length) out.push('## New posts, not on the list yet', ...fresh, '');
if (moved.length) out.push('## Features that may have changed', ...moved, '');
if (missed.length) out.push('## Could not check', ...missed, '');
if (out.length) console.log(out.join('\n'));
