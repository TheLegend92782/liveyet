import assert from 'node:assert/strict';
import { test } from 'node:test';
import { features, scanLuau, tokenize } from '../src/index.js';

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
