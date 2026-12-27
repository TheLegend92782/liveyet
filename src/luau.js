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
  const readEscape = () => {
    // at "\" : returns the text it stands for (roughly) and moves past it
    const e = src[i + 1] ?? '';
    i += 2;
    if (e === 'z') { while (i < src.length && /\s/.test(src[i])) if (src[i++] === '\n') line++; return ''; }
    if (e === '\r' && src[i] === '\n') i++;
    if (e === '\n' || e === '\r') { line++; return '\n'; }
    if (e === 'u' && src[i] === '{') { while (i < src.length && /[{\da-fA-F]/.test(src[i])) i++; if (src[i] === '}') i++; return ''; }
    return e;
  };
  const readInterp = () => {
    // i is just after ` or after the } that closed an expression
    let v = '';
    const l = line;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { v += readEscape(); continue; }
      if (c === '\n') line++;
      if (c === '`') { i++; push('str', v, l); return; }
      if (c === '{') { i++; push('str', v, l); braces.push(0); return; }
      v += c; i++;
    }
    push('str', v, l);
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
        if (src[i] === '\\') v += readEscape(); else v += src[i++];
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

/**
 * Best-effort guess of what each variable is: a class name, '?' for a required module, '' for unknown.
 * One name can be used for different things in a file, so ask with the place where it is used.
 */
function guessTypes(toks) {
  const types = new Map(); // name -> [{ at, type }], in file order
  const seen = new Set();
  const v = (i) => toks[i]?.v;
  const is = (i, p) => toks[i]?.t === 'p' && toks[i].v === p;
  const opens = (i) => is(i, '(') || is(i, '{') || is(i, '[');
  const closes = (i) => is(i, ')') || is(i, '}') || is(i, ']');
  const set = (name, at, type) => {
    if (!types.has(name)) types.set(name, []);
    types.get(name).push({ at, type });
  };

  /** Type of the expression at k. Also returns where it ends, so `a, b = x, y` can go on from there. */
  const infer = (k) => {
    if (v(k) === 'require') return { type: '?', end: k };
    const l = toks[k - 1].line;
    const start = k;
    let type = null;
    let depth = 0;
    for (; k < start + 24 && toks[k] && toks[k].line === l; k++) {
      if (opens(k)) depth++;
      else if (closes(k)) { if (--depth < 0) break; }
      else if (is(k, ';') || (toks[k].t === 'id' && v(k) === 'local') || (depth === 0 && is(k, ','))) break;
      if (type !== null) continue;
      if (depth === 0 && v(k) === 'CurrentCamera' && is(k - 1, '.') && !is(k + 1, '.') && !is(k + 1, ':')) { type = 'Camera'; continue; }
      if (toks[k].t === 'str') {
        const call = is(k - 1, '(');
        const fn = v(call ? k - 2 : k - 1);
        if (!MAKERS.has(fn) && !FINDERS.has(fn)) continue;
        let after = k + 1;
        if (call) for (let d = 1; d && after < k + 400 && toks[after]; after++) d += opens(after) ? 1 : closes(after) ? -1 : 0;
        // GetService("X").Child is not an X.
        if (is(after, '.') || (is(after, ':') && v(after + 1) !== 'Clone')) {
          if (v(after + 1) !== 'CurrentCamera') type = '';
        } else type = toks[k].v;
      } else if (is(k, '::') && toks[k + 1]?.t === 'id') {
        type = /^[A-Z]/.test(v(k + 1)) ? v(k + 1) : '';
        if (type) seen.add(type);
      }
    }
    return { type, end: k };
  };

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'str' && /^[A-Z]\w+$/.test(t.v)) seen.add(t.v);
    if (t.t !== 'id') continue;
    let j = i + 1;
    let typed = false;
    if (is(j, ':') && toks[i + 2]?.t !== 'p') {
      // obj:Method(...) is a call, not a type
      if (v(i + 2) !== 'typeof' && (is(i + 3, '(') || is(i + 3, '{') || toks[i + 3]?.t === 'str')) continue;
      // name: ClassName   (type annotation, including function parameters)
      if (toks[i + 2]?.t === 'id' && /^[A-Z]/.test(v(i + 2))) {
        set(t.v, i, v(i + 2));
        seen.add(v(i + 2));
        typed = true;
      }
    }
    if (is(j, ':')) {
      // Skip the type to find its `=`. Stop where the type ends, or we'd read the next statement.
      let depth = 0;
      for (j++; j < i + 40 && toks[j]; j++) {
        if (depth === 0 && (is(j, '=') || is(j, ',') || is(j, ';') || closes(j))) break;
        const wordAfterType = toks[j].t === 'id' && (toks[j - 1].t !== 'p' || closes(j - 1) || is(j - 1, '?') || is(j - 1, '>'));
        if (depth === 0 && wordAfterType) break;
        if (opens(j)) depth++;
        else if (closes(j)) depth--;
      }
    }
    if (!is(j, '=')) continue;
    // name = <expression with a class name in it>, or: local a, b = <one>, <two>
    const names = [i];
    while (is(names[0] - 1, ',') && toks[names[0] - 2]?.t === 'id') names.unshift(names[0] - 2);
    const isLocal = v(names[0] - 1) === 'local';
    if (!isLocal) names.splice(0, names.length - 1);
    let k = j + 1;
    let more = true;
    for (const n of names) {
      const { type, end } = more ? infer(k) : { type: null };
      // A new local hides the old one, also when we can't tell what it is.
      if (type !== null) set(v(n), n, type);
      else if (isLocal && !typed && !(more && v(k) === 'nil')) set(v(n), n, '');
      more = more && is(end, ',');
      k = end + 1;
    }
  }
  /** The last thing `name` was set to before token `at`, else the first thing after it. */
  const typeOf = (name, at) => {
    const all = types.get(name);
    return (all?.findLast((x) => x.at < at) ?? all?.[0])?.type || undefined;
  };
  return { typeOf, seen };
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
  const { typeOf, seen } = guessTypes(toks);
  const found = new Map();
  const add = (f, tok, match, sure) => {
    const key = `${f.id}:${tok.line}`;
    const old = found.get(key);
    // One line can hold a maybe and a sure match: the sure one decides the exit code.
    if (!old || (sure && !old.sure)) found.set(key, { id: f.id, line: tok.line, match, sure });
  };
  const stack = []; // for each open `{`: the class being built, if we know it
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const prev = toks[i - 1];
    const next = toks[i + 1];
    if (t.t === 'p' && t.v === '{') {
      // createElement("X", {   or   New "X" {
      // or   New("X") {   or   New("X")({
      const close = prev?.v === ')' ? i - 1 : prev?.v === '(' && toks[i - 2]?.v === ')' ? i - 2 : 0;
      const s = close ? toks[close - 1] : prev?.v === ',' ? toks[i - 2] : prev;
      const maker = close ? toks[close - 3] : prev?.v === ',' ? toks[i - 4] : toks[i - 2];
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
    const type = access ? (owner?.v === 'CurrentCamera' ? 'Camera' : typeOf(owner?.v, i)) : stack[stack.length - 1];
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
