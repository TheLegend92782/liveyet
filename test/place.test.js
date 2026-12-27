import assert from 'node:assert/strict';
import { test } from 'node:test';
import { features, scanPlace } from '../src/index.js';

const rules = features.filter((f) => f.status !== 'live');
const enc = new TextEncoder();
const utf = (s) => [...enc.encode(s)];
const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const str = (s) => [...u32(utf(s).length), ...utf(s)];
const inter = (list) => [24, 16, 8, 0].flatMap((s) => list.map((v) => (v >>> s) & 255));
const refs = (list) => inter(list.map((v, i) => v - (i ? list[i - 1] : 0)).map((d) => ((d << 1) ^ (d >> 31)) >>> 0));
const lz4 = (d) => { // one block of plain bytes
  let n = d.length - 15;
  const head = d.length < 15 ? [d.length << 4] : [0xf0];
  if (n >= 0) { while (n >= 255) { head.push(255); n -= 255; } head.push(n); }
  return [...head, ...d];
};
const chunk = (kind, d, packed) => {
  const body = packed ? lz4(d) : d;
  return [...utf(kind.padEnd(4, '\0')), ...u32(packed ? body.length : 0), ...u32(d.length), 0, 0, 0, 0, ...body];
};
/** Build a small binary model: Gui > Blur, Gui > Main (LocalScript), one MaterialVariant. */
const binary = (packed) => {
  const inst = (t, cls, id) => chunk('INST', [...u32(t), ...str(cls), 0, ...u32(1), ...refs([id])], packed);
  const text = (t, prop, v) => chunk('PROP', [...u32(t), ...str(prop), 1, ...str(v)], packed);
  return new Uint8Array([
    ...utf('<roblox!'), 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, ...u32(4), ...u32(4), ...Array(8).fill(0),
    ...inst(0, 'ScreenGui', 0), ...inst(1, 'UIBlur', 1), ...inst(2, 'LocalScript', 2), ...inst(3, 'MaterialVariant', 3),
    ...text(0, 'Name', 'Gui'), ...text(1, 'Name', 'Blur'), ...text(2, 'Name', 'Main'),
    ...text(2, 'Source', '\nlocal v = Instance.new("VideoPlayer")'),
    ...chunk('PROP', [...u32(3), ...str('AlphaMode'), 0x12, ...inter([1])], packed),
    ...chunk('PRNT', [0, ...u32(4), ...refs([0, 1, 2, 3]), ...refs([-1, 0, 0, -1])], packed),
    ...chunk('END', utf('</roblox>'), false),
  ]);
};
const WANT = [
  ['advanced-video', 'Gui.Main', 2],
  ['material-variant-alpha', 'MaterialVariant', undefined],
  ['ui-blur', 'Gui.Blur', undefined],
];
const got = (bytes) => scanPlace(bytes, rules).findings.map((r) => [r.id, r.where, r.line]).sort();

test('reads a binary model, plain chunks', () => assert.deepEqual(got(binary(false)), WANT));
test('reads a binary model, LZ4 chunks', () => assert.deepEqual(got(binary(true)), WANT));
test('reads an XML model', () => {
  const xml = `<roblox version="4"><Item class="ScreenGui" referent="0"><Properties><string name="Name">Gui</string></Properties>
    <Item class="UIBlur" referent="1"><Properties><string name="Name">Blur</string></Properties></Item>
    <Item class="LocalScript" referent="2"><Properties><string name="Name">Main</string><ProtectedString name="Source"><![CDATA[
local v = Instance.new("VideoPlayer") -- <Item class="UIBlur">]]></ProtectedString></Properties></Item></Item>
    <Item class="MaterialVariant" referent="3"><Properties><token name="AlphaMode">1</token></Properties></Item></roblox>`;
  assert.deepEqual(got(enc.encode(xml)), WANT);
});
test('reads XML that starts with an <?xml ?> line, a BOM or a comment', () => {
  const body = '<roblox version="4"><Item class="UIBlur" referent="0"><Properties><string name="Name">Blur</string></Properties></Item></roblox>\n';
  for (const top of ['<?xml version="1.0" encoding="utf-8"?>\n', '\uFEFF<?xml version="1.0"?>\r\n', '<!-- made by a tool -->\n']) {
    assert.deepEqual(got(enc.encode(top + body)), [['ui-blur', 'Blur', undefined]]);
  }
});
test('MaterialVariant: every mode but the default (Opaque, 3) is flagged', () => {
  const at = (n) => got(enc.encode(`<roblox version="4"><Item class="MaterialVariant" referent="0"><Properties><token name="AlphaMode">${n}</token></Properties></Item></roblox>`)).length;
  assert.deepEqual([0, 1, 2, 3].map(at), [1, 1, 1, 0]);
});
test('says so when the file is not a place', () => assert.throws(() => scanPlace(enc.encode('hello world'), rules), /not a Roblox/));
test('says so when the file is cut off', () => { const b = binary(true); assert.throws(() => scanPlace(b.subarray(0, b.length - 200), rules), /cut off/);
  assert.throws(() => scanPlace(enc.encode('<roblox version="4"><Item class="Folder">'), rules), /cut off/);
});

const head = [...utf('<roblox!'), 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, ...Array(16).fill(0)];
test('binary: names with accents or emoji do not shift the next script', () => {
  const src = 'local v = Instance.new("VideoPlayer")';
  const file = new Uint8Array([...head,
    ...chunk('INST', [...u32(0), ...str('Script'), 0, ...u32(2), ...refs([0, 1])]),
    ...chunk('PROP', [...u32(0), ...str('Name'), 1, ...str('Café 日本'), ...str('Main')]),
    ...chunk('PROP', [...u32(0), ...str('Source'), 1, ...str('-- é 日本'), ...str(src)]),
    ...chunk('END', utf('</roblox>'))]);
  assert.deepEqual(got(file), [['advanced-video', 'Main', 1]]);
});
test('binary: a damaged LZ4 chunk is an error, not a clean file', () => {
  const d = [...u32(0), ...str('UIBlur'), 0, ...u32(1), ...refs([0])];
  for (const body of [lz4(d).slice(0, -10), lz4(d.slice(0, 5)), [0xf0, 255]]) {
    const file = new Uint8Array([...head, ...utf('INST'), ...u32(body.length), ...u32(d.length), 0, 0, 0, 0, ...body, ...chunk('END', utf('</roblox>'))]);
    assert.throws(() => scanPlace(file, rules), /LZ4/);
  }
});
const xml = (s) => enc.encode(`<roblox version="4">${s}</roblox>`);
test('XML: text is unescaped once only', () => {
  const src = (s) => xml(`<Item class="Script"><Properties><string name="Name">A&amp;lt;B</string><ProtectedString name="Source">${s}</ProtectedString></Properties></Item>`);
  assert.deepEqual(got(src('Instance.new(&quot;UIBlur&quot;)')), [['ui-blur', 'A&lt;B', 1]]);
  assert.deepEqual(got(src('print("&amp;quot;) Instance.new(&amp;quot;UIBlur")')), []);
});
test('XML: an empty <Item/> does not swallow what follows', () => {
  assert.deepEqual(got(xml('<Item class="Folder" referent="0"/><Item class="UIBlur" referent="1"></Item>')), [['ui-blur', 'UIBlur', undefined]]);
});
test('XML: attributes in any order', () => {
  assert.deepEqual(got(xml('<Item referent="0" class="UIBlur"></Item>')), [['ui-blur', 'UIBlur', undefined]]);
});
