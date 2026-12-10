import type { BabelNode, ConfigTextComponent, ParsedFile, ProjectModel, TextProp } from '../types.ts';
import { moduleExportName, unwrap } from './util.ts';
import { jsxAttr, jsxName, walk } from './walk.ts';

/** React Native's own text elements. */
const RN_TEXT = new Set(['Text', 'TextInput']);
/** The text elements of react-native the scan knows by name, `Animated.Text` included. */
export const RN_TEXT_ELEMENTS = [...RN_TEXT, 'Animated.Text'];
/** Wrappers a component may be declared in: `forwardRef(…)`, `memo(…)`, also as `React.…`. */
const COMPONENT_WRAPPERS = new Set(['forwardRef', 'memo']);
const FUNCTION_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
/** How many rounds wrappers of wrappers are looked for. */
const MAX_ROUNDS = 5;
/** How many re-exports are followed to the file that declares a component. */
const MAX_REEXPORTS = 5;

/** True when `name`, as used in `file`, is react-native's export `exported`. */
function isReactNative(model: ProjectModel, file: string, name: string, exported: Set<string>): boolean {
  const imported = model.imports.importedName(file, name);
  return imported.pkg === 'react-native' && exported.has(imported.name);
}

/** True when `name`, as used in `file`, is the namespace or default import of the package `pkg`. */
function isModule(model: ProjectModel, file: string, name: string, pkg: string): boolean {
  const imported = model.imports.importedName(file, name);
  return imported.pkg === pkg && (imported.name === '*' || imported.name === 'default');
}

/** True when `name`, as used in `file`, is the namespace or default import of react-native. */
function isReactNativeModule(model: ProjectModel, file: string, name: string): boolean {
  return isModule(model, file, name, 'react-native');
}

/**
 * The file that declares `name` as exported by `file`, following
 * `export { x } from './y'` and `export * from './y'`; the same file when it
 * declares it itself or when no re-export is found.
 */
function declaringFile(model: ProjectModel, file: string, name: string, depth = 0): { file: string; name: string } {
  const parsed = depth < MAX_REEXPORTS ? model.ast(file) : null;
  if (!parsed) return { file, name };
  for (const stmt of parsed.program.body) {
    if (stmt.type === 'ExportNamedDeclaration' && stmt.source) {
      for (const s of stmt.specifiers) {
        if (s.type !== 'ExportSpecifier' || moduleExportName(s.exported) !== name) continue;
        const target = model.imports.resolveImport(file, stmt.source.value);
        return target ? declaringFile(model, target, moduleExportName(s.local), depth + 1) : { file, name };
      }
    }
  }
  // A file's own export wins over `export *`, which never re-exports `default`.
  if (name === 'default' || declaresExport(model, file, name)) return { file, name };
  for (const stmt of parsed.program.body) {
    if (stmt.type !== 'ExportAllDeclaration') continue;
    const target = model.imports.resolveImport(file, stmt.source.value);
    if (!target) continue;
    const found = declaringFile(model, target, name, depth + 1);
    if (found.file !== target || declaresExport(model, target, name)) return found;
  }
  return { file, name };
}

/** True when `file` declares an export named `name` itself. */
function declaresExport(model: ProjectModel, file: string, name: string): boolean {
  const parsed = model.ast(file);
  if (!parsed) return false;
  for (const stmt of parsed.program.body) {
    if (stmt.type !== 'ExportNamedDeclaration' || stmt.source) continue;
    const d = stmt.declaration;
    if (d?.type === 'FunctionDeclaration' || d?.type === 'ClassDeclaration') {
      if (d.id?.name === name) return true;
    } else if (d?.type === 'VariableDeclaration') {
      if (d.declarations.some((x) => x.id.type === 'Identifier' && x.id.name === name)) return true;
    }
    if (stmt.specifiers.some((s) => s.type === 'ExportSpecifier' && moduleExportName(s.exported) === name)) return true;
  }
  return false;
}

/** The set key of a component used as `name` (or `name.member`) in `file`, when it comes from the app. */
function componentKey(model: ProjectModel, file: string, name: string, member: string | null): string | null {
  const imported = model.imports.importedName(file, name);
  if (imported.from === null) return null;
  if (imported.from === file && imported.name === name) return member === null ? `${file}#${name}` : null;
  if (imported.name === '*') {
    if (member === null) return null;
    const d = declaringFile(model, imported.from, member);
    return `${d.file}#${d.name}`;
  }
  if (member !== null) return null;
  const d = declaringFile(model, imported.from, imported.name);
  return `${d.file}#${d.name}`;
}

/** Extensions an app file's path may end in, taken off when a config entry's `from` names the file. */
const FILE_EXTENSION = /\.(?:js|jsx|ts|tsx|mjs|cjs)$/;

/** True when a statement at the top level of `file` declares `name`: a function, a class or a variable, also when exported. */
function declaresAtTop(model: ProjectModel, file: string, name: string): boolean {
  const parsed = model.ast(file);
  if (!parsed) return false;
  return parsed.program.body.some((raw) => {
    const stmt =
      (raw.type === 'ExportNamedDeclaration' || raw.type === 'ExportDefaultDeclaration') && raw.declaration
        ? (raw.declaration as BabelNode)
        : raw;
    return statementNames(stmt).includes(name);
  });
}

/** The package a module name belongs to: `@acme/ui` for `@acme/ui/text`, `lib` for `lib/x`. */
function packageName(source: string): string {
  const parts = source.split('/');
  return source.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!;
}

/** The ways a config entry's `from` may name an app file: its path, without its extension, and without a final `/index`. */
function pathForms(rel: string): string[] {
  const stem = rel.replace(FILE_EXTENSION, '');
  return stem.endsWith('/index') ? [rel, stem, stem.slice(0, -'/index'.length)] : [rel, stem];
}

/**
 * The entries of the config's `textComponents` that name a JSX element. An
 * entry names an element when the element's name (or, for `UI.Label`, the
 * member of a namespace import) is bound by an import whose imported name is
 * the entry's name, or by a default import or a top-level declaration of the
 * same file whose local name is the entry's name; and the entry has no
 * `from`, or `from` is the import's package, the app file the import leads
 * to, or the app file that declares the component (each with or without its
 * extension and a final `/index`). Where the scan cannot tell where the name
 * comes from, no entry names the element.
 */
export function configTextComponents(model: ProjectModel, file: string, element: unknown): ConfigTextComponent[] {
  const entries = model.config.textComponents;
  if (entries.length === 0) return [];
  const parts = jsxName(element as BabelNode).split('.');
  let name: string;
  let pkg: string | undefined;
  let appFile: string | null = null;
  let exported: string;
  if (parts.length === 1) {
    const local = parts[0]!;
    const imported = model.imports.importedName(file, local);
    if (imported.from === file && imported.name === local) {
      // Not imported: the name must be declared at the top level of this file.
      if (!declaresAtTop(model, file, local)) return [];
      name = local;
      appFile = file;
      exported = local;
    } else {
      if (imported.name === '*') return [];
      name = imported.name === 'default' ? local : imported.name;
      pkg = imported.pkg;
      appFile = imported.from;
      exported = imported.name;
    }
  } else if (parts.length === 2) {
    const imported = model.imports.importedName(file, parts[0]!);
    if (imported.name !== '*' || imported.from === file) return [];
    name = parts[1]!;
    pkg = imported.pkg;
    appFile = imported.from;
    exported = name;
  } else {
    return [];
  }
  const named = entries.filter((e) => e.name === name);
  if (named.length === 0) return [];
  const forms = new Set<string>();
  if (appFile !== null) {
    for (const f of pathForms(appFile)) forms.add(f);
    for (const f of pathForms(declaringFile(model, appFile, exported).file)) forms.add(f);
  }
  return named.filter(
    (e) =>
      e.from === undefined ||
      (pkg !== undefined && (pkg === e.from || packageName(pkg) === e.from)) ||
      forms.has(e.from),
  );
}

/** The entry numbers of the config's `textComponents` that name at least one JSX element of the app. */
export function usedTextComponents(model: ProjectModel): Set<number> {
  const used = new Set<number>();
  if (model.config.textComponents.length === 0) return used;
  for (const file of model.sourceFiles) {
    const parsed = model.ast(file);
    if (!parsed) continue;
    walk(parsed.program, (node) => {
      if (node.type !== 'JSXElement') return;
      for (const e of configTextComponents(model, file, node)) used.add(e.entry);
    });
  }
  return used;
}

/**
 * Says what a JSX element is: react-native's `Text`, `TextInput` or
 * `Animated.Text` (under any import alias, or as a member of react-native's
 * namespace or default import), `Animated.Text` of react-native-reanimated
 * (its default or namespace import), a component of `components` (found through
 * the imports, or declared in the same file), a component the team's config
 * file names as text, a forwarder of `prop` in `forwarders`, or unknown.
 * `name` is the element's name as written.
 */
function target(
  model: ProjectModel,
  file: string,
  element: unknown,
  components: Set<string>,
  forwarders?: Map<string, Set<TextProp>>,
  prop?: TextProp,
): { known: boolean; name: string } {
  const el = element as BabelNode;
  const name = jsxName(el);
  const opening = el.type === 'JSXElement' ? el.openingElement : el;
  if (opening.type !== 'JSXOpeningElement') return { known: false, name };
  const parts = name.split('.');
  const isApps = (key: string | null): boolean =>
    key !== null && (components.has(key) || (prop !== undefined && !!forwarders?.get(key)?.has(prop)));
  let known = false;
  if (parts.length === 1) {
    known = isReactNative(model, file, parts[0]!, RN_TEXT) || isApps(componentKey(model, file, parts[0]!, null));
  } else if (parts.length === 2) {
    const [object, member] = parts as [string, string];
    known =
      (isReactNativeModule(model, file, object) && RN_TEXT.has(member)) ||
      (member === 'Text' && isReactNative(model, file, object, new Set(['Animated']))) ||
      // Reanimated's built-in `Animated.Text`, the animated version of react-native's `Text`.
      (member === 'Text' && isModule(model, file, object, 'react-native-reanimated')) ||
      isApps(componentKey(model, file, object, member));
  } else if (parts.length === 3) {
    // `RN.Animated.Text`
    known = parts[1] === 'Animated' && parts[2] === 'Text' && isReactNativeModule(model, file, parts[0]!);
  }
  if (!known && configTextComponents(model, file, el).length > 0) known = true;
  return { known, name };
}

/**
 * Says what a JSX element is, as `target` does, with the app's text
 * components; with `prop`, a forwarder of that prop counts as known too.
 */
export function textTarget(
  model: ProjectModel,
  file: string,
  element: unknown,
  prop?: TextProp,
): { known: boolean; name: string } {
  return target(model, file, element, model.textComponents, model.textForwarders, prop);
}

/** `forwardRef`, `memo`, `React.forwardRef` or `React.memo` as a callee. */
function isComponentWrapper(callee: BabelNode): boolean {
  if (callee.type === 'Identifier') return COMPONENT_WRAPPERS.has(callee.name);
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property.type === 'Identifier' &&
    COMPONENT_WRAPPERS.has(callee.property.name)
  );
}

/** The function of a component's declaration, looking through `forwardRef(…)` and `memo(…)`; null for anything else. */
function componentFunction(init: BabelNode | null | undefined): BabelNode | null {
  let n = init ? unwrap(init) : null;
  for (let depth = 0; n && depth < 4; depth++) {
    if (FUNCTION_TYPES.has(n.type)) return n;
    if (n.type !== 'CallExpression' || !isComponentWrapper(n.callee) || !n.arguments[0]) return null;
    n = unwrap(n.arguments[0] as BabelNode);
  }
  return null;
}

/** The JSX roots a function returns: each `return` of its own body that returns JSX, or the arrow's expression body. */
function returnedRoots(fn: BabelNode): BabelNode[] {
  const roots: BabelNode[] = [];
  const add = (expr: BabelNode | null | undefined): void => {
    if (!expr) return;
    const e = unwrap(expr);
    if (e.type === 'JSXElement' || e.type === 'JSXFragment') roots.push(e);
  };
  const body = (fn as unknown as { body: BabelNode }).body;
  if (body.type !== 'BlockStatement') {
    add(body);
    return roots;
  }
  walk(body, (node) => {
    if (FUNCTION_TYPES.has(node.type) || node.type === 'ObjectMethod' || node.type === 'ClassMethod') return false;
    if (node.type === 'ReturnStatement') add(node.argument);
    return undefined;
  });
  return roots;
}

/** The components declared at the top level of a file: their names and functions; `default` for the default export. */
function declaredComponents(model: ProjectModel, file: string): { names: string[]; fn: BabelNode }[] {
  const parsed = model.ast(file);
  if (!parsed) return [];
  const out: { names: string[]; fn: BabelNode }[] = [];
  for (const raw of parsed.program.body) {
    const isDefault = raw.type === 'ExportDefaultDeclaration';
    const stmt =
      (raw.type === 'ExportNamedDeclaration' || raw.type === 'ExportDefaultDeclaration') && raw.declaration
        ? (raw.declaration as BabelNode)
        : raw;
    if (stmt.type === 'FunctionDeclaration') {
      const names = [stmt.id?.name, isDefault ? 'default' : undefined].filter((x): x is string => !!x);
      if (names.length > 0) out.push({ names, fn: stmt });
    } else if (stmt.type === 'VariableDeclaration' && stmt.kind === 'const') {
      for (const d of stmt.declarations) {
        const fn = componentFunction(d.init);
        if (fn && d.id.type === 'Identifier') out.push({ names: [d.id.name], fn });
      }
    } else if (isDefault) {
      // `export default forwardRef(…)`, `export default () => …`
      const fn = componentFunction(stmt);
      if (fn) out.push({ names: ['default'], fn });
    }
  }
  return out;
}

/** Local names a file exports under other names: `export default X`, `export { X as Y }`. */
function exportAliases(model: ProjectModel, file: string): { local: string; exported: string }[] {
  const parsed = model.ast(file);
  if (!parsed) return [];
  const out: { local: string; exported: string }[] = [];
  for (const stmt of parsed.program.body) {
    if (stmt.type === 'ExportDefaultDeclaration' && stmt.declaration.type === 'Identifier') {
      out.push({ local: stmt.declaration.name, exported: 'default' });
    } else if (stmt.type === 'ExportNamedDeclaration' && !stmt.source) {
      for (const s of stmt.specifiers) {
        if (s.type === 'ExportSpecifier') out.push({ local: moduleExportName(s.local), exported: moduleExportName(s.exported) });
      }
    }
  }
  return out;
}

/** The names a binding pattern declares: `a`, `{ a, b: c, ...d }`, `[e = 1, ...f]`. */
function bindingNames(pattern: BabelNode | null | undefined, out: string[] = []): string[] {
  if (!pattern) return out;
  switch (pattern.type) {
    case 'Identifier':
      out.push(pattern.name);
      break;
    case 'ObjectPattern':
      for (const p of pattern.properties) bindingNames(p.type === 'RestElement' ? p : (p.value as BabelNode), out);
      break;
    case 'ArrayPattern':
      for (const e of pattern.elements) bindingNames(e as BabelNode | null, out);
      break;
    case 'AssignmentPattern':
      bindingNames(pattern.left, out);
      break;
    case 'RestElement':
      bindingNames(pattern.argument, out);
      break;
    case 'TSParameterProperty':
      bindingNames(pattern.parameter as BabelNode, out);
      break;
  }
  return out;
}

/** The names a statement declares in the block it stands in. */
function statementNames(stmt: BabelNode): string[] {
  if (stmt.type === 'VariableDeclaration') return stmt.declarations.flatMap((d) => bindingNames(d.id));
  if ((stmt.type === 'FunctionDeclaration' || stmt.type === 'ClassDeclaration') && stmt.id) return [stmt.id.name];
  return [];
}

/** The `var` names declared in a function's body, outside nested functions: they belong to the whole function. */
function hoistedNames(body: BabelNode): string[] {
  const out: string[] = [];
  walk(body, (n) => {
    if (FUNCTION_TYPES.has(n.type) || n.type === 'ObjectMethod' || n.type === 'ClassMethod') return false;
    if (n.type === 'VariableDeclaration' && n.kind === 'var') out.push(...n.declarations.flatMap((d) => bindingNames(d.id)));
    return undefined;
  });
  return out;
}

/**
 * True when the scope that `node` opens declares `name`: a function's
 * parameters, its own name and its `var`s; a block's `const`, `let`, `var`,
 * function and class declarations; a loop's head; a `catch` parameter.
 */
function scopeDeclares(node: BabelNode, name: string): boolean {
  switch (node.type) {
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
    case 'ObjectMethod':
    case 'ClassMethod':
    case 'ClassPrivateMethod': {
      const fn = node as unknown as { params: BabelNode[]; id?: BabelNode | null; body: BabelNode };
      if (fn.params.some((p) => bindingNames(p).includes(name))) return true;
      if (node.type === 'FunctionExpression' && fn.id?.type === 'Identifier' && fn.id.name === name) return true;
      return fn.body.type === 'BlockStatement' && hoistedNames(fn.body).includes(name);
    }
    case 'BlockStatement':
    case 'StaticBlock':
      return node.body.some((s) => statementNames(s).includes(name));
    case 'SwitchStatement':
      return node.cases.some((c) => c.consequent.some((s) => statementNames(s).includes(name)));
    case 'ForStatement':
      return !!node.init && statementNames(node.init).includes(name);
    case 'ForInStatement':
    case 'ForOfStatement':
      return statementNames(node.left).includes(name);
    case 'CatchClause':
      return bindingNames(node.param).includes(name);
    case 'ClassExpression':
      return node.id?.name === name;
    default:
      return false;
  }
}

/**
 * True when a scope between a component's function and a place declares
 * `name` again, so that the name at the place is not the component's.
 * `parents` are the place's ancestors as `walk` gives them from the
 * component's function (which is `parents[0]`); scopes from index `from` on
 * are looked at.
 */
function shadowed(parents: readonly BabelNode[], name: string, from = 1): boolean {
  return parents.slice(from).some((p) => scopeDeclares(p, name));
}

/**
 * A name whose spread hands a component's own props on: the first parameter
 * (`props`), the rest of the object pattern that is the first parameter
 * (`({ style, ...rest })`), or the rest of an object pattern declared with
 * `const` or `let` directly in the body from one of those
 * (`const { style, ...rest } = props`).
 */
interface PropsName {
  name: string;
  /** From which ancestor on (as in `shadowed`) a declaration of the same name hides it. */
  from: number;
  /** For a rest element: the keys its pattern takes out, which the rest never holds. */
  excludes: Set<string>;
}

/** The keys an object pattern names before its rest element. */
function patternKeys(pattern: BabelNode): Set<string> {
  const keys = new Set<string>();
  if (pattern.type !== 'ObjectPattern') return keys;
  for (const p of pattern.properties) {
    if (p.type === 'ObjectProperty' && !p.computed) keys.add(moduleExportName(p.key));
  }
  return keys;
}

/** The rest element's name of an object pattern, or null. */
function restName(pattern: BabelNode): string | null {
  if (pattern.type !== 'ObjectPattern') return null;
  const last = pattern.properties[pattern.properties.length - 1];
  return last?.type === 'RestElement' && last.argument.type === 'Identifier' ? last.argument.name : null;
}

/** The names of a component whose spread is a props spread. */
function propsNames(fn: BabelNode): PropsName[] {
  const out: PropsName[] = [];
  let first = (fn as unknown as { params: BabelNode[] }).params[0];
  if (first?.type === 'AssignmentPattern') first = first.left;
  if (first?.type === 'Identifier') out.push({ name: first.name, from: 1, excludes: new Set() });
  const rest = first ? restName(first) : null;
  if (first && rest !== null) out.push({ name: rest, from: 1, excludes: patternKeys(first) });
  const body = (fn as unknown as { body: BabelNode }).body;
  if (body.type !== 'BlockStatement') return out;
  const sources = new Set(out.map((p) => p.name));
  for (const stmt of body.body) {
    if (stmt.type !== 'VariableDeclaration' || (stmt.kind !== 'const' && stmt.kind !== 'let')) continue;
    for (const d of stmt.declarations) {
      const init = d.init ? unwrap(d.init) : null;
      const name = restName(d.id);
      // Declared in the body itself, so only scopes below the body can hide it.
      if (name !== null && init?.type === 'Identifier' && sources.has(init.name)) {
        out.push({ name, from: 2, excludes: patternKeys(d.id) });
      }
    }
  }
  return out;
}

/** A spread attribute of a JSX element, as read inside the component it stands in. */
interface SpreadAttr {
  /** Its position among the element's attributes. */
  index: number;
  /** True when it spreads the component's own props. */
  props: boolean;
  /** Keys it cannot hold: those taken out of a rest element before the rest. */
  excludes: Set<string>;
}

/** The spread attributes of a JSX element; none read as props spreads when `names` is empty. */
function spreadsOf(element: BabelNode, parents: readonly BabelNode[], names: PropsName[]): SpreadAttr[] {
  const opening = element.type === 'JSXElement' ? element.openingElement : element;
  if (opening.type !== 'JSXOpeningElement') return [];
  const out: SpreadAttr[] = [];
  opening.attributes.forEach((a, index) => {
    if (a.type !== 'JSXSpreadAttribute') return;
    const arg = unwrap(a.argument);
    const match =
      arg.type === 'Identifier' ? names.find((p) => p.name === arg.name && !shadowed(parents, p.name, p.from)) : undefined;
    out.push({ index, props: !!match, excludes: match?.excludes ?? new Set() });
  });
  return out;
}

const spreadCache = new WeakMap<ParsedFile['program'], WeakMap<BabelNode, SpreadAttr[]>>();

/**
 * The spread attributes of every JSX element of a file. Inside a component
 * declared at the top level, a spread of the component's own props is
 * marked; any other spread (`{...defaults}`, `{...styles.x}`,
 * `{...getProps()}`) is not.
 */
function fileSpreads(model: ProjectModel, file: string): WeakMap<BabelNode, SpreadAttr[]> {
  const parsed = model.ast(file);
  const map = new WeakMap<BabelNode, SpreadAttr[]>();
  if (!parsed) return map;
  const cached = spreadCache.get(parsed.program);
  if (cached) return cached;
  walk(parsed.program, (node, parents) => {
    if (node.type === 'JSXElement') map.set(node, spreadsOf(node, parents, []));
  });
  for (const { fn } of declaredComponents(model, file)) {
    const names = propsNames(fn);
    walk(fn, (node, parents) => {
      if (node.type === 'JSXElement') map.set(node, spreadsOf(node, parents, names));
    });
  }
  spreadCache.set(parsed.program, map);
  return map;
}

/** True when the element spreads the props of the component it stands in. */
function hasPropsSpread(model: ProjectModel, file: string, element: BabelNode): boolean {
  return (fileSpreads(model, file).get(element) ?? []).some((s) => s.props);
}

/**
 * True when a spread attribute that may hold `name` follows `attr` on the
 * element: such a spread can replace the attribute's value, so the attribute
 * is only a default. A rest element never holds the keys its pattern takes
 * out before it, so `{...rest}` after `maxFontSizeMultiplier={m}` in
 * `({ maxFontSizeMultiplier: m, ...rest })` does not count.
 */
export function beforeSpread(model: ProjectModel, file: string, element: BabelNode, attr: BabelNode, name: string): boolean {
  const opening = element.type === 'JSXElement' ? element.openingElement : element;
  if (opening.type !== 'JSXOpeningElement') return false;
  const at = opening.attributes.indexOf(attr as (typeof opening.attributes)[number]);
  if (at < 0) return false;
  return (fileSpreads(model, file).get(element) ?? []).some((s) => s.index > at && !s.excludes.has(name));
}

/**
 * The app's own text components, keyed `<file>#<name>` (`<file>#default` for
 * a default export). A component declared at the top level of a source file
 * (a function declaration, or a `const` holding an arrow function or a
 * function expression, also inside `forwardRef(…)` or `memo(…)`) is a text
 * component when the JSX root of everything it returns is a text element
 * (react-native's or one already in the set) **with a props spread**: a
 * spread of the component's own props (see `propsNames`), so that the props
 * given to the component reach the text. Any other spread does not count.
 * Repeated for wrappers of wrappers, at most five rounds. `styled(Text)`, a
 * package's component and a wrapper without a props spread are not in the set.
 */
export function buildTextComponents(model: ProjectModel): Set<string> {
  const set = new Set<string>();
  const declared = model.sourceFiles.map((file) => ({
    file,
    components: declaredComponents(model, file),
    aliases: exportAliases(model, file),
  }));
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const before = set.size;
    for (const { file, components, aliases } of declared) {
      for (const { names, fn } of components) {
        if (set.has(`${file}#${names[0]}`)) continue;
        const roots = returnedRoots(fn);
        const isText =
          roots.length > 0 &&
          roots.every(
            (root) => root.type === 'JSXElement' && hasPropsSpread(model, file, root) && target(model, file, root, set).known,
          );
        if (isText) for (const name of names) set.add(`${file}#${name}`);
      }
      for (const { local, exported } of aliases) {
        if (set.has(`${file}#${local}`)) set.add(`${file}#${exported}`);
      }
    }
    if (set.size === before) break;
  }
  return set;
}

/** The text props a component may hand on. */
export const TEXT_PROPS: TextProp[] = ['allowFontScaling', 'maxFontSizeMultiplier'];

/** A prop a component is given, as read from its first parameter. */
export interface OwnProp {
  /** The name the prop is given under: `maxFontSizeMultiplier` in `{ maxFontSizeMultiplier: cap = 1.5 }`. */
  outer: string;
  /** The default written in the parameter list, or null. */
  default: BabelNode | null;
}

/**
 * A hand-on: an attribute `allowFontScaling={X}` or
 * `maxFontSizeMultiplier={X}` inside a component, where `X` is an own prop
 * of that component. A hand-on is not a place of its own.
 */
export interface HandOn {
  /** The JSX attribute. */
  attr: BabelNode;
  /** The JSX element that carries it: the receiver. */
  element: BabelNode;
  prop: TextProp;
  own: OwnProp;
  /** The enclosing component's name as declared (`default` for an unnamed default export). */
  component: string;
  /** The enclosing component's keys, as text components are keyed. */
  keys: string[];
}

/**
 * The own props of a component: names bound by destructuring its first
 * parameter (also when renamed, with or without a default), and the name of
 * the first parameter when it is a plain identifier (`p` of `p.<name>`).
 */
function ownProps(fn: BabelNode): { locals: Map<string, OwnProp>; param: string | null } {
  const locals = new Map<string, OwnProp>();
  let first = (fn as unknown as { params: BabelNode[] }).params[0];
  if (first?.type === 'AssignmentPattern') first = first.left;
  if (first?.type === 'Identifier') return { locals, param: first.name };
  if (first?.type === 'ObjectPattern') {
    for (const p of first.properties) {
      if (p.type !== 'ObjectProperty' || p.computed) continue;
      const outer = moduleExportName(p.key);
      if (outer === '') continue;
      const v = p.value;
      if (v.type === 'Identifier') locals.set(v.name, { outer, default: null });
      else if (v.type === 'AssignmentPattern' && v.left.type === 'Identifier') locals.set(v.left.name, { outer, default: v.right });
    }
  }
  return { locals, param: null };
}

/** The own prop an attribute's value is, with the local name it is read through; null for anything else. */
function ownPropOf(
  expr: BabelNode,
  own: { locals: Map<string, OwnProp>; param: string | null },
): { prop: OwnProp; local: string } | null {
  const e = unwrap(expr);
  if (e.type === 'Identifier') {
    const prop = own.locals.get(e.name);
    return prop ? { prop, local: e.name } : null;
  }
  if (
    (e.type === 'MemberExpression' || e.type === 'OptionalMemberExpression') &&
    !e.computed &&
    e.object.type === 'Identifier' &&
    e.object.name === own.param &&
    e.property.type === 'Identifier'
  ) {
    return { prop: { outer: e.property.name, default: null }, local: e.object.name };
  }
  return null;
}

const handOnCache = new WeakMap<ParsedFile['program'], { hands: HandOn[]; unread: Set<BabelNode> }>();

/**
 * The hand-ons of a file, and the attributes that name an own prop but are
 * no hand-on: the name is declared again between the component and the
 * attribute, or a spread that may hold the prop follows the attribute.
 */
function readHandOns(model: ProjectModel, file: string): { hands: HandOn[]; unread: Set<BabelNode> } {
  const parsed = model.ast(file);
  if (!parsed) return { hands: [], unread: new Set() };
  const cached = handOnCache.get(parsed.program);
  if (cached) return cached;
  const hands: HandOn[] = [];
  const unread = new Set<BabelNode>();
  const aliases = exportAliases(model, file);
  for (const { names, fn } of declaredComponents(model, file)) {
    const own = ownProps(fn);
    if (own.locals.size === 0 && own.param === null) continue;
    const keys = names.map((n) => `${file}#${n}`);
    for (const a of aliases) if (names.includes(a.local)) keys.push(`${file}#${a.exported}`);
    walk(fn, (node, parents) => {
      if (node.type !== 'JSXElement') return;
      for (const prop of TEXT_PROPS) {
        const attr = jsxAttr(node, prop);
        const found = attr?.expr ? ownPropOf(attr.expr, own) : null;
        if (!attr || !found) continue;
        if (shadowed(parents, found.local) || beforeSpread(model, file, node, attr.node, prop)) unread.add(attr.node);
        else hands.push({ attr: attr.node, element: node, prop, own: found.prop, component: names[0]!, keys });
      }
    });
  }
  const result = { hands, unread };
  handOnCache.set(parsed.program, result);
  return result;
}

/**
 * The hand-ons in the components declared at the top level of `file`. An
 * attribute is a hand-on only when the own prop is not declared again
 * between the component and the attribute, and no spread that may hold the
 * prop follows it on the same element.
 */
export function handOns(model: ProjectModel, file: string): HandOn[] {
  return readHandOns(model, file).hands;
}

/**
 * The attributes of `file` that name a component's own prop but are no
 * hand-on (see `handOns`): ordinary places whose value the scan cannot read.
 */
export function unreadHandOns(model: ProjectModel, file: string): Set<BabelNode> {
  return readHandOns(model, file).unread;
}

/**
 * The app's components that hand a text prop on to text, keyed as text
 * components are. A component is a forwarder of a prop when it has a
 * hand-on of that prop, whose own prop is given under the same name, on a
 * known text element, a text component, or a forwarder of that prop.
 * Repeated for forwarders of forwarders, at most five rounds.
 */
export function buildTextForwarders(model: ProjectModel): Map<string, Set<TextProp>> {
  const forwarders = new Map<string, Set<TextProp>>();
  const all = model.sourceFiles.flatMap((file) => handOns(model, file).map((h) => ({ file, h })));
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let added = false;
    for (const { file, h } of all) {
      if (h.own.outer !== h.prop || h.keys.every((k) => forwarders.get(k)?.has(h.prop))) continue;
      if (!target(model, file, h.element, model.textComponents, forwarders, h.prop).known) continue;
      for (const k of h.keys) forwarders.set(k, new Set([...(forwarders.get(k) ?? []), h.prop]));
      added = true;
    }
    if (!added) break;
  }
  return forwarders;
}
