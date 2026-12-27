import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const bin = fileURLToPath(new URL('../bin/liveyet.js', import.meta.url));
const run = (...a) => spawnSync(process.execPath, [bin, ...a], { encoding: 'utf8' });
const folder = (files) => { const d = mkdtempSync(join(tmpdir(), 'liveyet-')); for (const [n, s] of Object.entries(files)) writeFileSync(join(d, n), s); return d; };

test('lookup: known, live and unknown', () => {
  assert.match(run('uiblur').stdout, /NOT YET.*UIBlur/);
  assert.match(run('UIShadow').stdout, /YES/);
  const none = run('NoSuchThing');
  assert.equal(none.status, 2);
  assert.match(none.stdout, /does NOT mean it is live/);
});
test('check: 1 when something is not live, 0 when clean, 2 when nothing was checked', () => {
  const bad = folder({ 'a.luau': 'local b = Instance.new("UIBlur")' });
  assert.equal(run('check', bad).status, 1);
  assert.equal(run('check', bad, '--allow', 'ui-blur').status, 0);
  assert.equal(run('check', folder({ 'a.luau': 'print(1)' })).status, 0);
  assert.equal(run('check', folder({ 'a.txt': 'hi' })).status, 2);
  assert.equal(run('check', '/no/such/path').status, 2);
  assert.equal(run('check', folder({ 'a.rbxl': 'broken' })).status, 2);
});
test('a clean check names what it cannot find', () => {
  assert.match(run('check', folder({ 'a.luau': 'print(1)' })).stdout, /Can't be checked.*High-Fidelity Motion/);
});
test('check --json', () => {
  const j = JSON.parse(run('check', folder({ 'a.luau': 'local b = Instance.new("UIBlur")' }), '--json').stdout);
  assert.equal(j.files, 1);
  assert.equal(j.results[0].feature.id, 'ui-blur');
});

test('check: finds files with capital letters in the ending', () => {
  assert.equal(run('check', folder({ 'a.LUA': 'local b = Instance.new("UIBlur")' })).status, 1);
  assert.equal(run('check', folder({ 'a.luau': '', 'b.RBXL': 'broken' })).status, 2);
});
test('check: --allow can be repeated, spaced, and needs a value', () => {
  const d = folder({ 'a.luau': 'Instance.new("UIBlur")\nInstance.new("VideoPlayer")' });
  assert.equal(run('check', d, '--allow', 'ui-blur', '--allow', 'advanced-video').status, 0);
  assert.equal(run('check', d, '--allow', 'ui-blur, advanced-video').status, 0);
  assert.equal(run('check', d, '--allow').status, 2);
});
test('check: an unreadable file is never summed up as clean', () => {
  const r = run('check', folder({ 'a.rbxl': 'broken' }));
  assert.doesNotMatch(r.stdout, /Nothing here is known/);
  assert.match(r.stdout, /Nothing was checked/);
  const mixed = run('check', folder({ 'a.rbxl': 'broken', 'b.luau': 'print(1)' }));
  assert.equal(mixed.status, 2);
  assert.doesNotMatch(mixed.stdout, /Nothing here is known/);
});
test('check: a folder that cannot be opened is an error (2), not a finding (1)', () => {
  // Fake the failure, so this also works as root and on Windows.
  const hook = `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
    const real = fs.readdirSync; fs.readdirSync = (p, o) => { if (String(p).endsWith('locked')) throw new Error('EACCES'); return real(p, o); }; syncBuiltinESMExports();`;
  const d = folder({ 'a.luau': 'print(1)' });
  mkdirSync(join(d, 'locked'));
  const r = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(hook)}`, bin, 'check', d], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /CAN'T READ.*locked/);
});
