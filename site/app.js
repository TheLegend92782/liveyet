const features = DATA.features;
const byId = new Map(features.map((f) => [f.id, f]));
const pending = features.filter((f) => f.status !== 'live');
const blind = pending.filter((f) => !f.detect);
const $ = (id) => document.getElementById(id);

/** Tiny element helper. Text always goes in as text, never as HTML. */
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null));
  return n;
}
const tag = (f) => el('span', { className: `tag ${f.status}` }, STATUS[f.status].label);
const row = (f, pick) => el('li', {}, el('button', { type: 'button', onclick: () => pick(f) }, el('span', {}, f.name), tag(f)));
const niceDate = (d) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day || 1).toLocaleDateString('en-US', { year: 'numeric', month: 'short', ...(day ? { day: 'numeric' } : {}) });
};

// The city: one window per feature. Lit = live.
function drawCity() {
  const NS = 'http://www.w3.org/2000/svg';
  const heights = [5, 7, 4, 8, 6, 5, 8, 6];
  const spots = [];
  heights.forEach((h, b) => {
    const x = 6 + b * 48;
    const y = 288 - h * 17 - 8;
    const wall = document.createElementNS(NS, 'path');
    wall.setAttribute('class', `b${b % 2}`);
    wall.setAttribute('d', `M${x} 292V${y}h42V292z`);
    $('city').append(wall);
    for (let r = 0; r < h; r++) for (const c of [0, 1]) spots.push([x + 7 + c * 16, y + 8 + r * 17]);
  });
  // Spread the features over the windows instead of filling one tower first.
  features.forEach((f, i) => {
    const [x, y] = spots[(i * 37) % spots.length];
    const w = document.createElementNS(NS, 'rect');
    for (const [k, v] of Object.entries({ x, y, width: 12, height: 10, rx: 1.5, class: `win ${f.status}`, 'data-id': f.id })) w.setAttribute(k, v);
    $('city').append(w);
  });
}

function show(f, setHash = true) {
  const s = STATUS[f.status];
  $('scene').dataset.state = f.status === 'live' ? 'open' : 'shut';
  $('bName').textContent = f.name;
  $('bState').textContent = s.short;
  $('bState').classList.remove('flip');
  void $('bState').offsetWidth;
  $('bState').classList.add('flip');
  for (const w of document.querySelectorAll('.win')) w.classList.toggle('now', w.dataset.id === f.id);
  const facts = [
    ['What it does', f.summary],
    ['What players see', f.players ?? s.line],
    [f.status === 'live' ? 'Good to know' : 'Use this for now', f.instead],
    ['Note', f.note],
    ['Heads up', f.status !== 'live' && !f.detect && 'The game check below can\'t find this one. Look for it yourself.'],
    ['API', f.apis?.join(', ')],
  ].filter(([, v]) => v);
  $('answer').replaceChildren(
    el('h2', {}, el('span', { className: f.status }, `${s.label} since ${niceDate(f.since)}`), f.name),
    el('dl', {}, ...facts.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v)))),
    el('p', { className: 'tiny' }, el('a', { href: f.source, rel: 'noopener' }, 'Roblox post'), `, checked ${niceDate(f.checked)}`),
  );
  if (setHash) try { history.replaceState(null, '', `#${f.id}`); } catch { /* sandboxed frame */ }
}

function search() {
  const q = $('q').value.trim();
  const hits = lookup(q, features).slice(0, 6);
  $('hits').hidden = !q;
  $('hits').replaceChildren(...(hits.length ? hits.map((f) => row(f, choose)) : [el('li', {}, el('p', {}, `"${q}" is not on the list yet. That does not mean it is live.`))]));
  return hits;
}
function choose(f) { $('q').value = f.name; $('hits').hidden = true; show(f); }

function report(results, files, errors) {
  const ids = [...new Set(results.map((r) => r.id))];
  const sure = ids.filter((id) => results.some((r) => r.id === id && r.sure)).length;
  const maybe = ids.length - sure;
  const sum = sure ? `${sure} feature${sure > 1 ? 's' : ''} not live yet` : maybe ? 'Nothing certain, but take a look' : files ? 'Nothing here is known to be stuck in beta' : 'Nothing was checked';
  $('report').replaceChildren(...[
    el('p', { className: 'sum' }, sum),
    ...ids.map((id) => {
      const f = byId.get(id);
      const hits = results.filter((r) => r.id === id);
      return el('div', { className: 'find' },
        el('h3', {}, f.name + (hits.some((h) => h.sure) ? '' : ' (maybe)')),
        el('ul', {}, ...hits.slice(0, 6).map((h) => el('li', {}, [h.file, h.where].filter(Boolean).join(' > ') + (h.line ? ` line ${h.line}` : ''))), hits.length > 6 ? el('li', {}, `and ${hits.length - 6} more`) : null),
        el('p', {}, f.players),
        f.instead ? el('p', {}, el('b', {}, 'Use this for now: '), f.instead) : null);
    }),
    ...errors.map((e) => el('p', {}, e)),
    files ? el('p', { className: 'tiny' }, `This only covers features on the list. ${blind.length} of them can't be found by a check, so look yourself: ${blind.map((f) => f.name).join('; ')}.`) : null,
  ].filter(Boolean));
  if (ids.length) show(byId.get(ids[0]));
}

async function checkFiles(list) {
  const results = [];
  const errors = [];
  let files = 0;
  $('report').replaceChildren(el('p', {}, 'Reading...'));
  await new Promise((r) => setTimeout(r, 30));
  for (const file of list) {
    try {
      if (/\.luau?$/i.test(file.name)) results.push(...scanLuau(await file.text(), pending).map((r) => ({ file: file.name, ...r })));
      else if (/\.rbx[lm]x?$/i.test(file.name)) results.push(...scanPlace(new Uint8Array(await file.arrayBuffer()), pending).findings.map((r) => ({ file: file.name, ...r })));
      else throw new Error('pick a .rbxl, .rbxm, .rbxlx, .rbxmx, .lua or .luau file');
      files++;
    } catch (e) { errors.push(`Could not read ${file.name}: ${e.message}`); }
  }
  report(results, files, errors);
}

drawCity();
$('city').addEventListener('click', (e) => { const f = byId.get(e.target.dataset?.id); if (f) choose(f); });
$('ticket').addEventListener('click', () => {
  const now = byId.get(document.querySelector('.win.now')?.dataset.id);
  // Swap between live and not live, so the gate always does something.
  const pool = features.filter((f) => (f.status === 'live') !== (now?.status === 'live'));
  choose(pool[Math.floor(Math.random() * pool.length)]);
});
$('q').addEventListener('input', search);
$('q').addEventListener('focus', () => $('q').select());
$('find').addEventListener('submit', (e) => { e.preventDefault(); const [f] = search(); if (f) choose(f); });
$('file').addEventListener('change', (e) => { checkFiles([...e.target.files]); e.target.value = ''; });
const checkCode = () => {
  const src = $('code').value;
  try { sessionStorage.setItem('liveyet-code', src); } catch { /* storage off */ }
  if (src.trim()) report(scanLuau(src, pending), 1, []);
  else $('report').replaceChildren();
};
$('code').addEventListener('input', checkCode);
for (const type of ['dragover', 'dragleave', 'drop']) {
  document.addEventListener(type, (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    document.body.classList.toggle('drag', type === 'dragover');
    if (type === 'drop') { checkFiles([...e.dataTransfer.files]); $('check').scrollIntoView({ block: 'start' }); }
  });
}

$('allSum').textContent = `All ${features.length} features (${pending.length} not live yet)`;
const tabs = [['Not live yet', (f) => f.status !== 'live'], ['Live', (f) => f.status === 'live']];
$('tabs').append(...tabs.map(([name, keep], i) => el('button', {
  type: 'button',
  onclick: (e) => {
    for (const b of $('tabs').children) b.setAttribute('aria-pressed', b === e.currentTarget);
    $('list').replaceChildren(...features.filter(keep).map((f) => row(f, (x) => { choose(x); $('answer').scrollIntoView({ block: 'center' }); })));
  },
}, name)));
$('tabs').firstChild.click();

const fromHash = () => { const f = byId.get(location.hash.slice(1)); if (f) choose(f); return f; };
addEventListener('hashchange', fromHash);
if (!fromHash()) show(byId.get('ui-blur') ?? features[0], false);
try { $('code').value = sessionStorage.getItem('liveyet-code') ?? ''; if ($('code').value) checkCode(); } catch { /* storage off */ }
