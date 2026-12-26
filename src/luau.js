// Small Luau tokenizer + rule matcher. No dependencies, runs in Node and the browser.

/** Split Luau source into tokens, dropping comments. Token: { t: 'id'|'str'|'num'|'p', v, line } */
export function tokenize(src) {
  const out = [];
  let i = 0;
  let line = 1;
  const braces = []; // tracks `{` opened inside interpolated strings
  const push = (t, v, l = line) => out.push({ t, v, line: l });
  const countLines = (s) => { for (const c of s) if (c === '\n') line++; };
  const longClose = () => {
    // at "[" : returns [contentStart, contentEnd, end] for [[...]] / [=[...]=]
    const m = /^\[(=*)\[/.exec(src.slice(i, i + 64));
    if (!m) return null;
    const close = `]${m[1]}]`;
    const end = src.indexOf(close, i + m[0].length);
    const stop = end < 0 ? src.length : end;
    return [i + m[0].length, stop, Math.min(src.length, stop + close.length)];
  };
  const readInterp = () => {
    // i is just after ` or after the } that closed an expression
    let v = '';
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { v += src[i + 1] ?? ''; i += 2; continue; }
      if (c === '\n') line++;
      if (c === '`') { i++; push('str', v); return; }
      if (c === '{') { i++; push('str', v); braces.push(0); return; }
      v += c; i++;
    }
    push('str', v);
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '-' && src[i + 1] === '-') {
      i += 2;
      const lc = src[i] === '[' ? longClose() : null;
      if (lc) { countLines(src.slice(i, lc[2])); i = lc[2]; }
      else while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '[') {
      const lc = longClose();
      if (lc) {
        const l = line;
        countLines(src.slice(i, lc[2]));
        push('str', src.slice(lc[0], lc[1]), l);
        i = lc[2];
        continue;
      }
    }
    if (c === '"' || c === "'") {
      let v = '';
      const l = line;
      i++;
      while (i < src.length && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\') { if (src[i + 1] === '\n') line++; v += src[i + 1] ?? ''; i += 2; } else v += src[i++];
      }
      if (src[i] === c) i++;
      push('str', v, l);
      continue;
    }
    if (c === '`') { i++; readInterp(); continue; }
    if (braces.length && c === '{') { braces[braces.length - 1]++; push('p', c); i++; continue; }
    if (braces.length && c === '}') {
      i++;
      if (braces[braces.length - 1] === 0) { braces.pop(); readInterp(); } else { braces[braces.length - 1]--; push('p', c); }
      continue;
    }
    const id = /^[A-Za-z_]\w*/.exec(src.slice(i, i + 256));
    if (id) { push('id', id[0]); i += id[0].length; continue; }
    const num = /^(0[xXbB][\da-fA-F_]+|\d[\d_]*(\.\d[\d_]*)?([eE][+-]?\d+)?)/.exec(src.slice(i, i + 128));
    if (num) { push('num', num[0]); i += num[0].length; continue; }
    const two = src.slice(i, i + 2);
    if (['::', '..', '==', '~=', '<=', '>=', '->'].includes(two)) { push('p', two); i += 2; continue; }
    push('p', c);
    i++;
  }
  return out;
}

// Calls whose first string argument is a class or service name.
const MAKERS = new Set(['new', 'createElement', 'New', 'create', 'Create', 'e', 'GetService', 'getService', 'FindService']);
const FINDERS = new Set(['FindFirstChildOfClass', 'FindFirstChildWhichIsA', 'FindFirstAncestorOfClass', 'FindFirstAncestorWhichIsA']);

/** Best-effort map of variable name -> class name (or '?' for a required module). */
function guessTypes(toks) {
  const types = new Map();
  const seen = new Set();
  const v = (i) => toks[i]?.v;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'str' && /^[A-Z]\w+$/.test(t.v)) seen.add(t.v);
    if (t.t !== 'id') continue;
    // name: ClassName   (type annotation, including function parameters)
    if (v(i + 1) === ':' && toks[i + 2]?.t === 'id' && /^[A-Z]/.test(v(i + 2)) && !['(', '{', '"'].includes(v(i + 3)) && toks[i + 3]?.t !== 'str') {
      types.set(t.v, v(i + 2));
      seen.add(v(i + 2));
    }
    // name = <expression with a class name in it>
    let j = i + 1;
    if (v(j) === ':') { while (j < toks.length && j < i + 12 && v(j) !== '=') j++; }
    if (v(j) !== '=' || toks[j].t !== 'p') continue;
    if (v(j + 1) === 'require') { types.set(t.v, '?'); continue; }
    if (v(j + 1) === 'workspace' && v(j + 3) === 'CurrentCamera') { types.set(t.v, 'Camera'); continue; }
    const l = toks[j].line;
    for (let k = j + 1; k < j + 24 && toks[k] && toks[k].line === l; k++) {
      if (toks[k].t === 'str' && (MAKERS.has(v(k - 1)) || FINDERS.has(v(k - 1)) || (v(k - 1) === '(' && (MAKERS.has(v(k - 2)) || FINDERS.has(v(k - 2)))))) {
        types.set(t.v, toks[k].v);
        break;
      }
      if (v(k) === '::' && toks[k + 1]?.t === 'id') { types.set(t.v, v(k + 1)); seen.add(v(k + 1)); break; }
    }
  }
  return { types, seen };
}

/**
 * Check one Luau file against features.
 * Returns findings: { id, line, match, sure } where sure=false means "could be, please look".
 */
export function scanLuau(src, features) {
  const toks = tokenize(src);
  const classes = new Map();
  const members = new Map();
  const enums = new Map();
  for (const f of features) {
    for (const c of f.detect?.classes ?? []) classes.set(c, f);
    for (const m of f.detect?.members ?? []) {
      if (!members.has(m.name)) members.set(m.name, []);
      members.get(m.name).push({ f, m });
    }
    for (const e of f.detect?.enums ?? []) enums.set(e, f);
  }
  const { types, seen } = guessTypes(toks);
  const found = new Map();
  const add = (f, tok, match, sure) => {
    const key = `${f.id}:${tok.line}`;
    const old = found.get(key);
    if (!old) found.set(key, { id: f.id, line: tok.line, match, sure });
    else if (sure && !old.sure) { old.sure = true; old.match = match; }
  };
  const stack = []; // for each open `{`: the class being built, if we know it
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const prev = toks[i - 1];
    const next = toks[i + 1];
    if (t.t === 'p' && t.v === '{') {
      // createElement("X", {   or   New "X" {
      const s = prev?.v === ',' ? toks[i - 2] : prev;
      const maker = prev?.v === ',' ? toks[i - 4] : prev?.v === ')' ? null : toks[i - 2];
      stack.push(s?.t === 'str' && MAKERS.has(maker?.v) ? s.v : null);
      continue;
    }
    if (t.t === 'p' && t.v === '}') { stack.pop(); continue; }
    if (t.t === 'str' && classes.has(t.v)) {
      const fn = prev?.v === '(' ? toks[i - 2] : prev;
      if (fn?.t === 'id' && MAKERS.has(fn.v)) add(classes.get(t.v), t, t.v, true);
      continue;
    }
    if (t.t !== 'id') continue;
    if (t.v === 'Enum' && next?.v === '.' && toks[i + 3]?.v === '.') {
      const key = `${toks[i + 2].v}.${toks[i + 4]?.v}`;
      if (enums.has(key)) add(enums.get(key), t, `Enum.${key}`, true);
      continue;
    }
    if (!members.has(t.v)) continue;
    const access = prev?.t === 'p' && (prev.v === '.' || prev.v === ':');
    const key = !access && next?.v === '=' && stack.length > 0;
    if (!access && !key) continue;
    const owner = access && toks[i - 2]?.t === 'id' ? toks[i - 2] : null;
    if (owner?.v === 'Enum' || toks[i - 4]?.v === 'Enum') continue; // Enum.OrthographicMode.X
    if (access && toks[i - 3]?.v === 'function') continue; // their own method with the same name
    const type = access ? (owner?.v === 'CurrentCamera' ? 'Camera' : types.get(owner?.v)) : stack[stack.length - 1];
    if (type === '?') continue; // comes from a module, not the engine
    for (const { f, m } of members.get(t.v)) {
      if (type && m.on && !m.on.includes(type)) continue;
      if (key && !type) continue; // a plain table that happens to use this word
      // `x.Prop = Enum.Kind.Default` changes nothing, so it is fine
      if (m.except && next?.v === '=' && toks[i + 2]?.v === 'Enum' && m.except.includes(toks[i + 6]?.v)) continue;
      const sure = !m.maybe && (!m.on || m.on.includes(type));
      if (!sure && !m.maybe && !m.on.some((c) => seen.has(c))) continue;
      add(f, t, m.on ? `${m.on.includes(type) ? type : m.on[0]}.${m.name}` : m.name, sure);
    }
  }
  return [...found.values()].sort((a, b) => a.line - b.line);
}
