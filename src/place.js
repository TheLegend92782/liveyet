// Reads Roblox place and model files: .rbxl/.rbxm (binary) and .rbxlx/.rbxmx (XML).
import { decompress as unzstd } from 'fzstd';
import { scanLuau } from './luau.js';

const SCRIPTS = new Set(['Script', 'LocalScript', 'ModuleScript']);
const text = new TextDecoder('utf-8');

function unlz4(src, size) {
  const out = new Uint8Array(size);
  let i = 0;
  let o = 0;
  while (i < src.length) {
    const token = src[i++];
    let n = token >> 4;
    if (n === 15) { let b; do { b = src[i++]; n += b; } while (b === 255); }
    if (!(i + n <= src.length && o + n <= size)) throw new Error('bad LZ4 data');
    out.set(src.subarray(i, i + n), o);
    i += n; o += n;
    if (i >= src.length) break;
    const back = src[i] | (src[i + 1] << 8);
    i += 2;
    if (back === 0 || back > o) throw new Error('bad LZ4 data');
    n = (token & 15) + 4;
    if ((token & 15) === 15) { let b; do { b = src[i++]; n += b; } while (b === 255); }
    if (!(o + n <= size)) throw new Error('bad LZ4 data');
    while (n--) { out[o] = out[o - back]; o++; }
  }
  if (o !== size) throw new Error('bad LZ4 data');
  return out;
}

const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

/** 4-byte numbers are stored "interleaved": all first bytes, then all second bytes, ... */
function interleaved(b, at, n) {
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = ((b[at + i] << 24) | (b[at + n + i] << 16) | (b[at + 2 * n + i] << 8) | b[at + 3 * n + i]) >>> 0;
  return out;
}
const unzigzag = (v) => (v >>> 1) ^ -(v & 1);
function refs(b, at, n) {
  let last = 0;
  return interleaved(b, at, n).map((v) => (last = (last + unzigzag(v)) | 0));
}

/** Read a binary place. Returns [{ class, name, parent, props }] with only the props we were asked for. */
function readBinary(b, wanted) {
  const types = new Map();
  const items = new Map();
  let i = 32; // 8 magic + 6 signature + 2 version + 4 + 4 + 8 reserved
  while (i + 16 <= b.length) {
    const kind = text.decode(b.subarray(i, i + 4)).replace(/\0/g, '');
    const packed = u32(b, i + 4);
    const size = u32(b, i + 8);
    if (i + 16 + (packed || size) > b.length) break;
    const raw = b.subarray(i + 16, i + 16 + (packed || size));
    i += 16 + (packed || size);
    if (kind === 'END') return items;
    if (kind !== 'INST' && kind !== 'PROP' && kind !== 'PRNT') continue;
    const isZstd = raw[0] === 0x28 && raw[1] === 0xb5 && raw[2] === 0x2f && raw[3] === 0xfd;
    const d = !packed ? raw : isZstd ? unzstd(raw) : unlz4(raw, size);
    if (kind === 'INST') {
      const len = u32(d, 4);
      const cls = text.decode(d.subarray(8, 8 + len));
      const n = u32(d, 9 + len);
      const ids = refs(d, 13 + len, n);
      types.set(u32(d, 0), { cls, ids });
      for (const id of ids) items.set(id, { class: cls, name: cls, parent: -1, props: {} });
    } else if (kind === 'PROP') {
      const t = types.get(u32(d, 0));
      const len = u32(d, 4);
      const prop = text.decode(d.subarray(8, 8 + len));
      const type = d[8 + len];
      let at = 9 + len;
      const isSource = prop === 'Source' && SCRIPTS.has(t?.cls);
      if (!t || !(prop === 'Name' || isSource || wanted.has(`${t.cls}.${prop}`))) continue;
      if (type === 1) {
        for (const id of t.ids) {
          const l = u32(d, at);
          const s = text.decode(d.subarray(at + 4, at + 4 + l));
          at += 4 + l; // bytes, not letters
          if (prop === 'Name') items.get(id).name = s; else items.get(id).props[prop] = s;
        }
      } else if (type === 2) t.ids.forEach((id, k) => { items.get(id).props[prop] = d[at + k] === 1; });
      else if (type === 0x12) interleaved(d, at, t.ids.length).forEach((v, k) => { items.get(t.ids[k]).props[prop] = v; });
      // Other value types are not used by any rule yet.
    } else {
      const n = u32(d, 1);
      const kids = refs(d, 5, n);
      const parents = refs(d, 5 + 4 * n, n);
      kids.forEach((id, k) => { if (items.has(id)) items.get(id).parent = parents[k]; });
    }
  }
  // A half-read file must never look like a clean one.
  throw new Error('This file is cut off or damaged.');
}

const unxml = (s) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e) => {
  if (e[0] === '#') return String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e.toLowerCase()];
});

function readXml(src, wanted) {
  if (!/<\/roblox>\s*$/.test(src.slice(-200))) throw new Error('This file is cut off or damaged.');
  const items = new Map();
  const stack = [];
  let next = 0;
  // CDATA is matched first so script source can never look like a tag.
  const re = /<!\[CDATA\[[\s\S]*?\]\]>|<Item\s(?:[^>]*?\s)?class="([^"]+)"[^>]*?(\/)?>|<\/Item>|<(string|ProtectedString|bool|token) name="([^"]+)">(<!\[CDATA\[([\s\S]*?)\]\]>|[^<]*)<\/\3>/g;
  for (let m; (m = re.exec(src));) {
    if (m[1]) {
      items.set(next, { class: m[1], name: m[1], parent: stack.length ? stack[stack.length - 1] : -1, props: {} });
      if (!m[2]) stack.push(next); // <Item ... /> has no closing tag
      next++;
    } else if (m[0] === '</Item>') stack.pop();
    else if (m[3]) {
      const it = items.get(stack[stack.length - 1]);
      if (!it) continue;
      const val = m[6] ?? unxml(m[5]);
      if (m[4] === 'Name') it.name = val;
      else if (m[4] === 'Source' && SCRIPTS.has(it.class)) it.props.Source = val;
      else if (wanted.has(`${it.class}.${m[4]}`)) it.props[m[4]] = m[3] === 'bool' ? val === 'true' : m[3] === 'token' ? Number(val) : val;
    }
  }
  return items;
}

function pathOf(items, id) {
  const parts = [];
  for (let n = 0, it = items.get(id); it && n < 100; n++, it = items.get(it.parent)) parts.unshift(it.name);
  return parts.join('.');
}

/** Check a place or model file. bytes: Uint8Array. */
export function scanPlace(bytes, features) {
  const isBinary = text.decode(bytes.subarray(0, 8)) === '<roblox!';
  // Some tools write an <?xml ...?> line or a comment before <roblox>.
  const xmlStart = /^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<roblox[\s>]/;
  if (!isBinary && !xmlStart.test(text.decode(bytes.subarray(0, 4096)))) throw new Error('This is not a Roblox place or model file.');
  const wanted = new Set();
  const classes = new Map();
  const props = [];
  for (const f of features) {
    for (const c of f.detect?.classes ?? []) classes.set(c, f);
    for (const p of f.detect?.props ?? []) { wanted.add(`${p.class}.${p.name}`); props.push({ f, p }); }
  }
  const items = isBinary ? readBinary(bytes, wanted) : readXml(text.decode(bytes), wanted);
  const findings = [];
  let scripts = 0;
  for (const [id, it] of items) {
    if (classes.has(it.class)) findings.push({ id: classes.get(it.class).id, where: pathOf(items, id), match: it.class, sure: true });
    for (const { f, p } of props) {
      if (it.class !== p.class || !(p.name in it.props)) continue;
      if ([].concat(p.equals).includes(it.props[p.name])) findings.push({ id: f.id, where: pathOf(items, id), match: `${p.class}.${p.name}`, sure: true });
    }
    if (it.props.Source) {
      scripts++;
      for (const x of scanLuau(it.props.Source, features)) findings.push({ ...x, where: pathOf(items, id) });
    }
  }
  return { findings, objects: items.size, scripts };
}
