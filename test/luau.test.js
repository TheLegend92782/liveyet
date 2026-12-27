import assert from 'node:assert/strict';
import { test } from 'node:test';
import { features, lookup, scanLuau, tokenize } from '../src/index.js';

const ids = (src) => scanLuau(src, features.filter((f) => f.status !== 'live')).map((r) => `${r.id}:${r.line}:${r.sure}`);

test('finds a class made in a script and gives the right line', () => {
  assert.deepEqual(ids('local x = 1\n\nlocal b = Instance.new("UIBlur")'), ['ui-blur:3:true']);
});
test('finds classes in React and Fusion style code', () => {
  assert.deepEqual(ids('return e("UIBlur", { Size = 4 })'), ['ui-blur:1:true']);
  assert.deepEqual(ids('return New "UIBlur" { Size = 4 }'), ['ui-blur:1:true']);
});
test('ignores comments, plain strings and long strings', () => {
  assert.deepEqual(ids('-- Instance.new("UIBlur")\n--[[ Instance.new("UIBlur")\n]] print("UIBlur")\nlocal s = [[Instance.new("UIBlur")]]'), []);
});
test('code inside an interpolated string still counts', () => {
  assert.deepEqual(ids('print(`a {Instance.new("UIBlur").Name} b`)\nlocal t = {}'), ['ui-blur:1:true']);
});
test('line numbers survive long comments and strings', () => {
  assert.equal(tokenize('--[==[\n]]\n]==]\nlocal s = [[\n\n]] x').at(-1).line, 6);
});
test('never hangs or throws on broken code', () => {
  for (const s of ['"abc', '[[abc', '--[[', '`a {', '`', '}}}', 'x = {', '\\', '"\\']) scanLuau(s, features);
});

test('a table inside an interpolated string does not end it early', () => {
  assert.deepEqual(ids('print(`a {f({ x = 1 })} "b`)\nlocal b = Instance.new("UIBlur")\nprint("`")'), ['ui-blur:2:true']);
  assert.deepEqual(ids('print(`{f({ x = 1 }, Instance.new("UIBlur"))}`)'), ['ui-blur:1:true']);
});
test('\\z and escaped line breaks keep the string together and the line right', () => {
  assert.deepEqual(ids('print("a \\z\n  Instance.new(\'UIBlur\')")'), []);
  assert.deepEqual(ids('print("a \\\n b")\nInstance.new("UIBlur")'), ['ui-blur:3:true']);
  assert.deepEqual(ids('print("a \\\r\n b")\r\nInstance.new("UIBlur")'), ['ui-blur:3:true']);
  assert.deepEqual(ids('print(`a \\\n b`)\nInstance.new("UIBlur")'), ['ui-blur:3:true']);
});
test('a sure match wins over a maybe on the same line', () => {
  assert.deepEqual(ids('local s = Instance.new("Sound")\nx.AcousticSimulationEnabled = true; s.AcousticSimulationEnabled = true'), ['sound-acoustics:2:true']);
});
test('a later statement does not change what a variable is', () => {
  assert.deepEqual(ids('local function f(s: Sound)\n  local p = Instance.new("Part")\n  s.AcousticSimulationEnabled = true\nend'), ['sound-acoustics:3:true']);
  assert.deepEqual(ids('local s = Instance.new("Sound")\ns:Play()\nlocal p = Instance.new("Part")\ns.AcousticSimulationEnabled = true'), ['sound-acoustics:4:true']);
  assert.deepEqual(ids('local s: Sound\nlocal p = Instance.new("Part")\ns.AcousticSimulationEnabled = true'), ['sound-acoustics:3:true']);
});
test('typed variables with longer types are still understood', () => {
  assert.deepEqual(ids('local s: Sound? = Instance.new("Sound")\ns.AcousticSimulationEnabled = true'), ['sound-acoustics:2:true']);
  assert.deepEqual(ids('local s: typeof(Instance.new("Sound")) = Instance.new("Sound")\ns.AcousticSimulationEnabled = true'), ['sound-acoustics:2:true']);
});
test('the same variable name used twice in a file', () => {
  assert.deepEqual(ids('do local o = Instance.new("Sound")\no.AcousticSimulationEnabled = true end\ndo local o = Instance.new("Part") end'), ['sound-acoustics:2:true']);
  assert.deepEqual(ids('local s = nil\nlocal function f()\ns.AcousticSimulationEnabled = true end\ns = Instance.new("Sound")'), ['sound-acoustics:3:true']);
});
test('several variables made on one line', () => {
  assert.deepEqual(ids('local p, s = Instance.new("Part"), Instance.new("Sound")\ns.AcousticSimulationEnabled = true'), ['sound-acoustics:2:true']);
});
test('the camera, however it is reached', () => {
  for (const c of ['workspace', 'Workspace', 'game.Workspace', 'game:GetService("Workspace")']) assert.deepEqual(ids(`local cam = ${c}.CurrentCamera\ncam.ProjectionType = 1`), ['orthographic-camera:2:true'], c);
});
test('something inside a service is not the service, and "any" is not a class', () => {
  assert.deepEqual(ids('local s = game:GetService("SoundService").Music\nif s:IsA("Sound") then s.AcousticSimulationEnabled = true end'), ['sound-acoustics:2:false']);
  assert.deepEqual(ids('local s = x :: any\nif s:IsA("Sound") then s.AcousticSimulationEnabled = true end'), ['sound-acoustics:2:false']);
});
test('properties in New("Class") { ... } with brackets', () => {
  assert.deepEqual(ids('New("Sound") { AcousticSimulationEnabled = true }'), ['sound-acoustics:1:true']);
  assert.deepEqual(ids('New("Sound")({ AcousticSimulationEnabled = true })'), ['sound-acoustics:1:true']);
});
test('lookup knows full enum and property names', () => {
  assert.equal(lookup('Enum.KeyCode.YawRate', features)[0]?.id, 'motion-sensors');
  assert.equal(lookup('Workspace.NextGenerationPhysicsSolver', features)[0]?.id, 'next-gen-physics');
});
