'use strict';
// Finds names that are used but never made: a function that was renamed or deleted while something still calls it.
// Such a call only fails when somebody presses the button, so nothing else notices it.
//
//   npm run check:names        (node --expose-internals: reads the code with the parser Node brings along, nothing to install)
const fs = require('node:fs');
const path = require('node:path');
let acorn;
try { acorn = require('internal/deps/acorn/acorn/dist/acorn'); } catch { console.log('skipped: this Node has no parser to lend'); process.exit(0); }

const ROOT = path.join(__dirname, '..', '..');
const COMMON = 'undefined NaN Infinity globalThis console Object Array String Number Boolean Math JSON Date Map Set WeakMap WeakSet Symbol RegExp Error TypeError RangeError Promise Proxy Reflect Intl BigInt '
  + 'Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float32Array Float64Array ArrayBuffer DataView parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI '
  + 'setTimeout clearTimeout setInterval clearInterval queueMicrotask structuredClone fetch URL URLSearchParams AbortController AbortSignal TextEncoder TextDecoder Blob FormData Headers Request Response atob btoa crypto performance WebSocket Event EventTarget';
const NODE = `${COMMON} require module exports process Buffer __dirname __filename setImmediate clearImmediate`;
const PAGE = `${COMMON} require module window document navigator localStorage location self addEventListener removeEventListener dispatchEvent requestAnimationFrame cancelAnimationFrame matchMedia getComputedStyle innerWidth innerHeight `
  + 'devicePixelRatio customElements HTMLElement CustomEvent KeyboardEvent MouseEvent Image Audio AudioContext OffscreenCanvas Path2D ImageData Node CSS MutationObserver ResizeObserver FileReader File MediaRecorder createImageBitmap DOMParser Notification IntersectionObserver screen';

/** The names a pattern makes: a, { b, c: d }, [e, ...f] */
function made(p, out = []) {
  if (!p) return out;
  if (p.type === 'Identifier') out.push(p.name);
  else if (p.type === 'ObjectPattern') p.properties.forEach(q => made(q.type === 'RestElement' ? q.argument : q.value, out));
  else if (p.type === 'ArrayPattern') p.elements.forEach(q => made(q, out));
  else if (p.type === 'AssignmentPattern') made(p.left, out);
  else if (p.type === 'RestElement') made(p.argument, out);
  return out;
}

/** What a script makes for everybody, and the names it takes from outside (with their first line). */
function read(source) {
  const tree = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: true });
  const outside = new Map();
  const has = (scope, name) => { for (let s = scope; s; s = s.up) if (s.names.has(name)) return true; return false; };
  const inner = scope => ({ up: scope, names: new Set() });

  function hoist(node, scope) { // var: belongs to the whole function
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(n => hoist(n, scope)); return; }
    if (/Function/.test(node.type)) return;
    if (node.type === 'VariableDeclaration' && node.kind === 'var') node.declarations.forEach(d => made(d.id).forEach(n => scope.names.add(n)));
    for (const key in node) if (key !== 'loc') hoist(node[key], scope);
  }
  function block(body, scope) { // let, const, class and functions: belong to their block
    for (const n of body) {
      if (n.type === 'VariableDeclaration') n.declarations.forEach(d => made(d.id).forEach(x => scope.names.add(x)));
      else if (/^(Function|Class)Declaration$/.test(n.type) && n.id) scope.names.add(n.id.name);
    }
  }
  function defaults(p, scope) { // the parts of a pattern that are code: { a = b }, { [c]: d }
    if (!p) return;
    if (p.type === 'MemberExpression') visit(p, scope);
    else if (p.type === 'ObjectPattern') p.properties.forEach(q => { if (q.computed) visit(q.key, scope); defaults(q.type === 'RestElement' ? q.argument : q.value, scope); });
    else if (p.type === 'ArrayPattern') p.elements.forEach(q => defaults(q, scope));
    else if (p.type === 'AssignmentPattern') { defaults(p.left, scope); visit(p.right, scope); }
    else if (p.type === 'RestElement') defaults(p.argument, scope);
  }
  function visit(n, scope) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(x => visit(x, scope)); return; }
    switch (n.type) {
      case 'Identifier': if (!has(scope, n.name) && !outside.has(n.name)) outside.set(n.name, n.loc.start.line); return;
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': {
        const s = inner(scope);
        s.names.add('arguments');
        if (n.id) s.names.add(n.id.name);
        n.params.forEach(p => made(p).forEach(x => s.names.add(x)));
        if (n.body.type === 'BlockStatement') { hoist(n.body.body, s); block(n.body.body, s); }
        n.params.forEach(p => defaults(p, s));
        visit(n.body.type === 'BlockStatement' ? n.body.body : n.body, s);
        return;
      }
      case 'BlockStatement': case 'StaticBlock': { const s = inner(scope); block(n.body, s); visit(n.body, s); return; }
      case 'ForStatement': case 'ForInStatement': case 'ForOfStatement': {
        const s = inner(scope); block([n.init || n.left].filter(Boolean), s);
        visit(n.init || n.left, s); visit(n.test || n.right, s); visit(n.update, s); visit(n.body, s);
        return;
      }
      case 'SwitchStatement': { visit(n.discriminant, scope); const s = inner(scope); n.cases.forEach(c => block(c.consequent, s)); n.cases.forEach(c => { visit(c.test, s); visit(c.consequent, s); }); return; }
      case 'CatchClause': { const s = inner(scope); made(n.param).forEach(x => s.names.add(x)); visit(n.body, s); return; }
      case 'VariableDeclarator': defaults(n.id, scope); visit(n.init, scope); return;
      case 'MemberExpression': visit(n.object, scope); if (n.computed) visit(n.property, scope); return;
      case 'Property': case 'MethodDefinition': case 'PropertyDefinition': if (n.computed) visit(n.key, scope); visit(n.value, scope); return;
      case 'LabeledStatement': visit(n.body, scope); return;
      case 'BreakStatement': case 'ContinueStatement': case 'MetaProperty': return;
      default: for (const key in n) if (key !== 'loc') visit(n[key], scope);
    }
  }
  const top = inner(null);
  hoist(tree.body, top); block(tree.body, top); visit(tree.body, top);
  const gives = [...source.matchAll(/\b(?:window|root|global|globalThis)\.([A-Za-z_$][\w$]*)\s*(?:\|\||\?\?)?=(?!=)/g)].map(m => m[1]); // window.name = …
  return { makes: top.names, gives, outside };
}

const files = dir => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(js|cjs)$/.test(e.name) ? [`${dir}/${e.name}`] : []);
const problems = [];
const check = (parts, known) => { // parts: scripts that share their top-level names
  const all = new Set(known.split(' ').concat(parts.flatMap(p => [...p.makes, ...p.gives])));
  for (const p of parts) for (const [name, line] of p.outside) if (!all.has(name)) problems.push(`${p.file}:${p.at + line}  ${name}`);
};

for (const file of ['main.js', 'preload.js', 'buddy-preload.js', 'settings-app-preload.js', ...files('src/main'), ...files('src/shared')]) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  check([{ file, at: 0, ...read(text) }], /preload/.test(file) ? `${NODE} window document` : NODE);
}
for (const file of ['mascot.html', 'buddy.html', 'desk.html', 'settings-app.html', ...fs.readdirSync(path.join(ROOT, 'src/ui')).filter(f => f.endsWith('.html')).map(f => `src/ui/${f}`)]) {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  check([...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].map(m => {
    const src = /src="([^"]+)"/.exec(m[1])?.[1];
    if (!src) return { file, at: html.slice(0, m.index).split('\n').length - 1, ...read(m[2]) };
    const script = path.join(path.dirname(file), src).replace(/\\/g, '/');
    return { file: script, at: 0, ...read(fs.readFileSync(path.join(ROOT, script), 'utf8')) };
  }), PAGE);
}

if (problems.length) { console.error('Used, but never made:\n  ' + [...new Set(problems)].join('\n  ')); process.exit(1); }
console.log('every name is made somewhere');
