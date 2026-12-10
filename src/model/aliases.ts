import { posix } from 'node:path';
import type { AliasInfo, AliasRule, BabelNode, NotChecked } from '../types.ts';
import { parseFile } from './parse.ts';
import { errorReason, readerOf, type AppReader } from './reader.ts';
import { walk } from './walk.ts';

/** TypeScript's config, or JavaScript's when there is none. */
const TS_CONFIGS = ['tsconfig.json', 'jsconfig.json'];
/** Babel's config files at the app root, in the order they are looked for; the first that exists is read. */
const BABEL_CONFIGS = [
  'babel.config.js',
  'babel.config.cjs',
  'babel.config.mjs',
  'babel.config.ts',
  '.babelrc.js',
  '.babelrc',
  '.babelrc.json',
];
const BABEL_JSON = new Set(['.babelrc', '.babelrc.json']);
const RESOLVER_PLUGINS = new Set(['module-resolver', 'babel-plugin-module-resolver']);

/**
 * JSON with comments, as TypeScript and Babel read it, made plain JSON:
 * `//` to the end of the line and `/* … *\/` are taken off outside strings
 * (a comment's line breaks are kept), and so is a comma before `}` or `]`.
 */
export function stripJsonComments(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, '');
      i = stop;
    } else {
      out += c;
      i++;
    }
  }
  // Comments are gone, so a comma before a closing bracket is followed by white space only.
  let result = '';
  for (let k = 0; k < out.length; k++) {
    const c = out[k]!;
    if (c === '"') {
      let j = k + 1;
      while (j < out.length && out[j] !== '"') j += out[j] === '\\' ? 2 : 1;
      result += out.slice(k, j + 1);
      k = j;
    } else if (c === ',' && /^\s*[}\]]/.test(out.slice(k + 1))) {
      continue;
    } else {
      result += c;
    }
  }
  return result;
}

/** A path of a config file made relative to the app root and `/`-separated; null when it leaves the root or is absolute. */
function appPath(base: string, path: string): string | null {
  if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return null;
  const p = posix.normalize(posix.join(base, path.replace(/\\/g, '/'))).replace(/\/$/, '');
  if (p === '..' || p.startsWith('../')) return null;
  return p === '' ? '.' : p;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * `compilerOptions.baseUrl` and `compilerOptions.paths` of TypeScript's
 * config. Each key of `paths` may hold one `*`; its targets are relative to
 * `baseUrl`, without it to the folder of the config file (the app root).
 * With `baseUrl` set, bare names are also looked up from it. `extends` is not followed.
 */
function fromTsConfig(json: unknown): { rules: AliasRule[]; roots: string[] } {
  const rules: AliasRule[] = [];
  const roots: string[] = [];
  const options = isObject(json) ? json.compilerOptions : undefined;
  if (!isObject(options)) return { rules, roots };
  const baseUrl = typeof options.baseUrl === 'string' ? appPath('.', options.baseUrl) : null;
  if (baseUrl !== null) roots.push(baseUrl);
  const paths = options.paths;
  if (!isObject(paths)) return { rules, roots };
  for (const [key, targets] of Object.entries(paths)) {
    if (key.split('*').length > 2 || !Array.isArray(targets)) continue;
    const to: string[] = [];
    for (const t of targets) {
      if (typeof t !== 'string' || t.split('*').length > 2) continue;
      const p = appPath(baseUrl ?? '.', t);
      if (p !== null) to.push(p);
    }
    if (to.length > 0) rules.push({ from: key, to, source: 'tsconfig' });
  }
  return { rules, roots };
}

/** The options of a module-resolver entry, as plain values: strings, arrays and objects of literals; anything else is left out. */
type Plain = string | Plain[] | { [key: string]: Plain };

function plainOf(node: BabelNode): Plain | undefined {
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0]?.value.cooked ?? undefined;
  if (node.type === 'ArrayExpression') {
    const out: Plain[] = [];
    for (const el of node.elements) {
      const v = el && el.type !== 'SpreadElement' ? plainOf(el) : undefined;
      if (v !== undefined) out.push(v);
    }
    return out;
  }
  if (node.type === 'ObjectExpression') {
    const out: { [key: string]: Plain } = {};
    for (const p of node.properties) {
      if (p.type !== 'ObjectProperty' || p.computed) continue;
      const key = p.key.type === 'Identifier' ? p.key.name : p.key.type === 'StringLiteral' ? p.key.value : null;
      const v = key === null ? undefined : plainOf(p.value as BabelNode);
      if (key !== null && v !== undefined) out[key] = v;
    }
    return out;
  }
  return undefined;
}

/** The options objects of every `['module-resolver', { … }]` in a JavaScript config, read as plain values. */
function resolverOptionsInCode(program: BabelNode): Record<string, Plain>[] {
  const out: Record<string, Plain>[] = [];
  walk(program, (n) => {
    if (n.type !== 'ArrayExpression') return;
    const [name, options] = n.elements;
    if (name?.type !== 'StringLiteral' || !RESOLVER_PLUGINS.has(name.value) || options?.type !== 'ObjectExpression') return;
    out.push(plainOf(options) as Record<string, Plain>);
  });
  return out;
}

/** The options objects of every `["module-resolver", { … }]` in a JSON config. */
function resolverOptionsInJson(json: unknown): Record<string, Plain>[] {
  const out: Record<string, Plain>[] = [];
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) {
      if (typeof v[0] === 'string' && RESOLVER_PLUGINS.has(v[0]) && isObject(v[1])) out.push(v[1] as Record<string, Plain>);
      v.forEach(visit);
    } else if (isObject(v)) {
      Object.values(v).forEach(visit);
    }
  };
  visit(json);
  return out;
}

/**
 * `alias` and `root` of babel-plugin-module-resolver. An alias `k` applies to
 * `k` and `k/<rest>`; a key that starts with `^` is a regular expression and
 * is not read. A target that is not a relative path (`./…`, `../…`) names a
 * package, not a file of the app, and is not read either. Paths are relative
 * to the app root.
 */
function fromBabel(list: Record<string, Plain>[]): { rules: AliasRule[]; roots: string[] } {
  const rules: AliasRule[] = [];
  const roots: string[] = [];
  for (const options of list) {
    const alias = options.alias;
    if (isObject(alias)) {
      for (const [key, target] of Object.entries(alias)) {
        if (key.startsWith('^') || typeof target !== 'string') continue;
        if (!/^\.\.?(\/|$)/.test(target)) continue;
        const p = appPath('.', target);
        if (p !== null) rules.push({ from: key.replace(/\/$/, ''), to: [p], source: 'babel' });
      }
    }
    const root = options.root;
    for (const r of typeof root === 'string' ? [root] : Array.isArray(root) ? root : []) {
      if (typeof r !== 'string' || r.includes('*')) continue;
      const p = appPath('.', r);
      if (p !== null && !roots.includes(p)) roots.push(p);
    }
  }
  return { rules, roots };
}

/**
 * The import aliases of the app at `root`: `compilerOptions.paths` and
 * `baseUrl` of `tsconfig.json` (or `jsconfig.json`), and the `alias` and
 * `root` options of babel-plugin-module-resolver in the first Babel config
 * found. No config file is executed: JavaScript is parsed and only plain
 * values are read. A file that cannot be parsed gives a note and no rules.
 */
export function readAliases(rootOrReader: string | AppReader): { aliases: AliasInfo; notChecked: NotChecked[] } {
  const reader = readerOf(rootOrReader);
  const aliases: AliasInfo = { rules: [], roots: [], files: [] };
  const notChecked: NotChecked[] = [];
  const add = (file: string, found: { rules: AliasRule[]; roots: string[] }): void => {
    aliases.files.push(file);
    aliases.rules.push(...found.rules);
    for (const r of found.roots) if (!aliases.roots.includes(r)) aliases.roots.push(r);
  };

  const tsFile = TS_CONFIGS.find((f) => reader.exists(f));
  if (tsFile) {
    try {
      const text = reader.readText(tsFile).replace(/^﻿/, '');
      add(tsFile, fromTsConfig(JSON.parse(stripJsonComments(text))));
    } catch (e) {
      notChecked.push({ what: tsFile, reason: errorReason(e, 'parse-json') });
    }
  }

  const babelFile = BABEL_CONFIGS.find((f) => reader.exists(f));
  if (babelFile) {
    let text: string | null = null;
    try {
      text = reader.readText(babelFile);
    } catch (e) {
      notChecked.push({ what: babelFile, reason: errorReason(e, 'read') });
    }
    if (text === null) {
      // Noted above.
    } else if (BABEL_JSON.has(babelFile)) {
      try {
        add(babelFile, fromBabel(resolverOptionsInJson(JSON.parse(stripJsonComments(text.replace(/^﻿/, ''))))));
      } catch (e) {
        notChecked.push({ what: babelFile, reason: errorReason(e, 'parse-json') });
      }
    } else {
      const parsed = parseFile(babelFile, text);
      if ('program' in parsed) add(babelFile, fromBabel(resolverOptionsInCode(parsed.program)));
      else notChecked.push({ what: babelFile, reason: parsed.error });
    }
  }
  return { aliases, notChecked };
}

/** `k` or `k/<rest>` of a Babel alias: the rest, with its `/`, or null when `source` is not under `k`. */
function babelRest(key: string, source: string): string | null {
  if (source === key) return '';
  return source.startsWith(`${key}/`) ? source.slice(key.length) : null;
}

/** The text a TypeScript `*` stands for in `source`, or null when `source` does not match `key`. */
function starMatch(key: string, source: string): string | null {
  const [prefix, suffix] = key.split('*') as [string, string];
  if (source.length < prefix.length + suffix.length) return null;
  return source.startsWith(prefix) && source.endsWith(suffix) ? source.slice(prefix.length, source.length - suffix.length) : null;
}

/**
 * The paths an import name may stand for, relative to the app root, before
 * extensions are tried, in this order: Babel aliases, longest key first;
 * TypeScript keys without `*` that equal the name; TypeScript keys with `*`,
 * longest text before the `*` first; each root folder followed by the name.
 * A path is given once, at its first place.
 */
export function aliasCandidates(aliases: AliasInfo, source: string): string[] {
  const out: string[] = [];
  const push = (p: string): void => {
    const n = posix.normalize(p).replace(/\/$/, '');
    if (n === '..' || n.startsWith('../') || n.startsWith('/')) return;
    if (!out.includes(n)) out.push(n);
  };
  const babel = aliases.rules.filter((r) => r.source === 'babel').sort((a, b) => b.from.length - a.from.length);
  for (const rule of babel) {
    const rest = babelRest(rule.from, source);
    if (rest !== null) for (const to of rule.to) push(`${to}${rest}`);
  }
  const ts = aliases.rules.filter((r) => r.source === 'tsconfig');
  for (const rule of ts) {
    if (!rule.from.includes('*') && rule.from === source) for (const to of rule.to) push(to);
  }
  const starred = ts
    .filter((r) => r.from.includes('*'))
    .sort((a, b) => b.from.indexOf('*') - a.from.indexOf('*'));
  for (const rule of starred) {
    const star = starMatch(rule.from, source);
    if (star !== null) for (const to of rule.to) push(to.replace('*', star));
  }
  for (const root of aliases.roots) push(posix.join(root, source));
  return out;
}
