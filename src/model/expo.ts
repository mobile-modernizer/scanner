import { parseExpression } from '@babel/parser';
import type { BabelNode, ExpoInfo, Located, NotChecked } from '../types.ts';
import { parseFile } from './parse.ts';
import { errorReason, readerOf, type AppReader } from './reader.ts';
import { unwrap } from './util.ts';
import { walk } from './walk.ts';

const CONFIG_FILES = ['app.config.ts', 'app.config.js', 'app.config.mjs', 'app.config.cjs'];
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

type ObjectNode = BabelNode & { type: 'ObjectExpression' };

function dependsOnExpo(pkg: Record<string, unknown> | null): boolean {
  return ['dependencies', 'devDependencies'].some((field) => {
    const deps = pkg?.[field];
    return !!deps && typeof deps === 'object' && 'expo' in deps;
  });
}

function keyOf(p: BabelNode): string | null {
  if (p.type !== 'ObjectProperty' && p.type !== 'ObjectMethod') return null;
  if (p.key.type === 'StringLiteral') return p.key.value;
  if (!p.computed && p.key.type === 'Identifier') return p.key.name;
  return null;
}

/** The last property `key` of an object literal, or undefined. */
function prop(obj: ObjectNode, key: string): (BabelNode & { type: 'ObjectProperty' }) | undefined {
  for (let i = obj.properties.length - 1; i >= 0; i--) {
    const p = obj.properties[i]!;
    if (p.type === 'ObjectProperty' && keyOf(p) === key) return p;
  }
  return undefined;
}

function literal(n: BabelNode): string | boolean | number | null | undefined {
  const v = unwrap(n);
  if (v.type === 'StringLiteral' || v.type === 'BooleanLiteral' || v.type === 'NumericLiteral') return v.value;
  if (v.type === 'NullLiteral') return null;
  if (v.type === 'TemplateLiteral' && v.expressions.length === 0) return v.quasis[0]?.value.cooked ?? undefined;
  return undefined;
}

/** The single `return {…}` of a function, or a concise arrow body that is an object. */
function returnedObject(fn: BabelNode & { body: BabelNode }): ObjectNode | null {
  const body = unwrap(fn.body);
  if (body.type !== 'BlockStatement') return body.type === 'ObjectExpression' ? body : null;
  const returns: BabelNode[] = [];
  walk(body, (n) => {
    if (FUNCTIONS.has(n.type)) return false;
    if (n.type === 'ReturnStatement') returns.push(n);
    return undefined;
  });
  const only = returns.length === 1 ? returns[0] : undefined;
  const arg = only?.type === 'ReturnStatement' && only.argument ? unwrap(only.argument) : null;
  return arg?.type === 'ObjectExpression' ? arg : null;
}

/**
 * The object an Expo config file exports: `export default`, or
 * `module.exports =`; an object literal, a top-level const holding one, or a
 * function whose only return is one. Null for anything else.
 */
function exportedObject(program: BabelNode & { type: 'Program' }): ObjectNode | null {
  let exported: BabelNode | null = null;
  for (const stmt of program.body) {
    if (stmt.type === 'ExportDefaultDeclaration') exported = stmt.declaration as BabelNode;
    if (
      stmt.type === 'ExpressionStatement' &&
      stmt.expression.type === 'AssignmentExpression' &&
      stmt.expression.left.type === 'MemberExpression' &&
      stmt.expression.left.object.type === 'Identifier' &&
      stmt.expression.left.object.name === 'module' &&
      stmt.expression.left.property.type === 'Identifier' &&
      stmt.expression.left.property.name === 'exports'
    ) {
      exported = stmt.expression.right;
    }
  }

  const objectOf = (node: BabelNode | null, depth: number): ObjectNode | null => {
    if (!node || depth > 3) return null;
    const n = unwrap(node);
    if (n.type === 'ObjectExpression') return n;
    if (FUNCTIONS.has(n.type)) return returnedObject(n as BabelNode & { body: BabelNode });
    if (n.type !== 'Identifier') return null;
    for (const stmt of program.body) {
      const decl = stmt.type === 'ExportNamedDeclaration' && stmt.declaration ? stmt.declaration : stmt;
      if (decl.type === 'FunctionDeclaration' && decl.id?.name === n.name) return returnedObject(decl);
      if (decl.type === 'VariableDeclaration' && decl.kind === 'const') {
        for (const d of decl.declarations) {
          if (d.id.type === 'Identifier' && d.id.name === n.name && d.init) return objectOf(d.init, depth + 1);
        }
      }
    }
    return null;
  };
  return objectOf(exported, 0);
}

/** The plugin name an entry of a `plugins` array names, when written as a string literal. */
function pluginNamesOfEntry(el: BabelNode): string[] {
  const item = unwrap(el);
  if (item.type === 'ArrayExpression') return item.elements[0] ? pluginNamesOfEntry(item.elements[0]) : [];
  // `cond && 'plugin'`, `cond ? 'a' : 'b'`
  if (item.type === 'LogicalExpression') return [...pluginNamesOfEntry(item.left), ...pluginNamesOfEntry(item.right)];
  if (item.type === 'ConditionalExpression') return [...pluginNamesOfEntry(item.consequent), ...pluginNamesOfEntry(item.alternate)];
  const name = literal(item);
  return typeof name === 'string' ? [name] : [];
}

/** Plugin names written as string literals in a `plugins` value: an array, or a call on one (`[…].filter(Boolean)`). */
function pluginNamesIn(value: BabelNode): string[] {
  const v = unwrap(value);
  if (v.type === 'ArrayExpression') {
    return v.elements.flatMap((el) => (el && el.type !== 'SpreadElement' ? pluginNamesOfEntry(el) : []));
  }
  if (v.type === 'CallExpression' && v.callee.type === 'MemberExpression') {
    return [
      ...pluginNamesIn(v.callee.object),
      ...v.arguments.flatMap((a) => (unwrap(a).type === 'ArrayExpression' ? pluginNamesIn(a) : [])),
    ];
  }
  return [];
}

/** Plugin names from every `plugins` property in the file. */
function pluginsAnywhere(root: BabelNode): string[] {
  const names: string[] = [];
  walk(root, (n) => {
    if (n.type !== 'ObjectProperty' || keyOf(n) !== 'plugins') return;
    for (const name of pluginNamesIn(n.value as BabelNode)) if (!names.includes(name)) names.push(name);
  });
  return names;
}

type PropNode = BabelNode & { type: 'ObjectProperty' };
/** A property and the object literal that holds it. */
type Step = { obj: ObjectNode; prop: PropNode };

/** The first spread written after the step's property in its object literal. */
function spreadAfter(step: Step): (BabelNode & { type: 'SpreadElement' }) | undefined {
  const i = step.obj.properties.indexOf(step.prop);
  for (const p of step.obj.properties.slice(i + 1)) if (p.type === 'SpreadElement') return p;
  return undefined;
}

/**
 * Reads the values the checks need, key by key. A key whose value is a
 * literal is read unless a spread follows it in its own object literal or in
 * an object literal that holds that one (the spread may override it). Any
 * other value is listed in `unresolved` with its source text. Returns null
 * when the config's `expo` key does not hold an object literal.
 */
function readValues(
  outer: ObjectNode,
  file: string,
  text: string,
): (Pick<ExpoInfo, 'values' | 'unresolved'> & { spread: string | null }) | null {
  const values: ExpoInfo['values'] = {};
  const unresolved: ExpoInfo['unresolved'] = [];
  const source = (n: BabelNode): string => text.slice(n.start ?? 0, n.end ?? 0);
  const spreads: string[] = [];
  const noteSpreads = (o: ObjectNode): void => {
    for (const p of o.properties) if (p.type === 'SpreadElement') spreads.push(source(p.argument));
  };

  let base = outer;
  let chain: Step[] = [];
  let prefix = '';
  noteSpreads(outer);
  const expo = prop(outer, 'expo');
  if (expo) {
    const v = unwrap(expo.value as BabelNode);
    if (v.type !== 'ObjectExpression') return null;
    base = v;
    chain = [{ obj: outer, prop: expo }];
    prefix = 'expo.';
    noteSpreads(base);
  }

  const read = <T extends string | boolean>(
    holder: ObjectNode,
    holderChain: Step[],
    key: string,
    name: string,
    type: 'string' | 'boolean',
  ): Located<T> | undefined => {
    const p = prop(holder, key);
    if (!p) return undefined;
    const line = p.loc?.start.line ?? 0;
    const v = literal(p.value as BabelNode);
    if (v === undefined) {
      unresolved.push({ key: name, expr: source(p.value as BabelNode), line });
      return undefined;
    }
    if (typeof v !== type) return undefined;
    if ([...holderChain, { obj: holder, prop: p }].some((step) => spreadAfter(step))) {
      unresolved.push({ key: name, expr: `${source(p.value as BabelNode)} (a spread follows)`, line });
      return undefined;
    }
    return { value: v as T, file, line, setting: `${prefix}${name}` };
  };
  const sub = (key: string): { obj: ObjectNode; chain: Step[] } | null => {
    const p = prop(base, key);
    if (!p) return null;
    const v = unwrap(p.value as BabelNode);
    if (v.type !== 'ObjectExpression') {
      unresolved.push({ key, expr: source(p.value as BabelNode), line: p.loc?.start.line ?? 0 });
      return null;
    }
    noteSpreads(v);
    return { obj: v, chain: [...chain, { obj: base, prop: p }] };
  };

  const orientation = read<string>(base, chain, 'orientation', 'orientation', 'string');
  if (orientation) values.orientation = orientation;
  const newArchEnabled = read<boolean>(base, chain, 'newArchEnabled', 'newArchEnabled', 'boolean');
  if (newArchEnabled) values.newArchEnabled = newArchEnabled;
  const ios = sub('ios');
  const requireFullScreen = ios
    ? read<boolean>(ios.obj, ios.chain, 'requireFullScreen', 'ios.requireFullScreen', 'boolean')
    : undefined;
  if (requireFullScreen) values.requireFullScreen = requireFullScreen;
  const android = sub('android');
  const screenOrientation = android
    ? read<string>(android.obj, android.chain, 'screenOrientation', 'android.screenOrientation', 'string')
    : undefined;
  if (screenOrientation) values.androidScreenOrientation = screenOrientation;

  return { values, unresolved, spread: spreads[0] ?? null };
}

/**
 * Reads the Expo config. The app counts as Expo only when it depends on
 * `expo` or its app.json has an `expo` key: a bare app's app.json often holds
 * only `name` and `displayName`. `app.config.*` wins over app.json. Keys are
 * read one by one; the config is `dynamic` only when no object literal for it
 * is found, and then no value is reported, only the plugin names found.
 */
export function readExpo(
  rootOrReader: string | AppReader,
  packageJson: Record<string, unknown> | null,
): { info: ExpoInfo | null; notChecked: NotChecked[] } {
  const reader = readerOf(rootOrReader);
  const notChecked: NotChecked[] = [];
  let appJson: { obj: ObjectNode; text: string } | null = null;
  if (reader.exists('app.json')) {
    try {
      const text = reader.readText('app.json').replace(/^\uFEFF/, '');
      const expr = parseExpression(text);
      if (expr.type === 'ObjectExpression') appJson = { obj: expr, text };
    } catch (e) {
      notChecked.push({ what: 'app.json', reason: errorReason(e, 'parse-json') });
    }
  }
  if (!dependsOnExpo(packageJson) && !(appJson && prop(appJson.obj, 'expo'))) return { info: null, notChecked: [] };

  const dynamicInfo = (file: string, plugins: string[]): ExpoInfo => ({
    file,
    dynamic: true,
    values: {},
    unresolved: [],
    plugins,
  });
  const staticInfo = (file: string, obj: ObjectNode, text: string, plugins: string[]): ExpoInfo => {
    const read = readValues(obj, file, text);
    if (!read) return dynamicInfo(file, plugins);
    if (read.spread !== null) {
      notChecked.push({ what: file, reason: `part of the Expo config comes from a spread: ${read.spread}` });
    }
    return { file, dynamic: false, values: read.values, unresolved: read.unresolved, plugins };
  };

  const configFile = CONFIG_FILES.find((f) => reader.exists(f));
  if (configFile) {
    let text: string;
    try {
      text = reader.readText(configFile);
    } catch (e) {
      notChecked.push({ what: configFile, reason: errorReason(e, 'read') });
      return { info: dynamicInfo(configFile, []), notChecked };
    }
    const parsed = parseFile(configFile, text);
    if (!('program' in parsed)) {
      notChecked.push({ what: configFile, reason: parsed.error });
      return { info: dynamicInfo(configFile, []), notChecked };
    }
    const plugins = pluginsAnywhere(parsed.program);
    const obj = exportedObject(parsed.program);
    const info = obj ? staticInfo(configFile, obj, parsed.text, plugins) : dynamicInfo(configFile, plugins);
    return { info, notChecked };
  }

  if (appJson) {
    return { info: staticInfo('app.json', appJson.obj, appJson.text, pluginsAnywhere(appJson.obj)), notChecked };
  }
  return { info: null, notChecked };
}
