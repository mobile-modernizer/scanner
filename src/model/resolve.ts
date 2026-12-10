import type { BabelNode, ImportGraph, ParsedFile, Resolved } from '../types.ts';
import { moduleExportName, sourceText, unwrap } from './util.ts';
import { isNode, walk } from './walk.ts';

export interface ResolveContext {
  ast(rel: string): ParsedFile | null;
  imports: ImportGraph;
}

/** How many times the resolver may follow an import into another file. */
const MAX_FILE_HOPS = 5;
/** A bound on the work for one expression, which also stops cycles. */
const MAX_STEPS = 200;

type Evaluated =
  | { kind: 'value'; value: number | string | boolean | null }
  | { kind: 'object'; rel: string; node: BabelNode & { type: 'ObjectExpression' } }
  | { kind: 'module'; rel: string }
  | { kind: 'unknown' };

const UNKNOWN: Evaluated = { kind: 'unknown' };

interface State {
  steps: number;
  hops: number;
}

const FUNCTION_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ObjectMethod',
  'ClassMethod',
  'ClassPrivateMethod',
]);

/** Parent links per parsed file, built on first use. */
const parentMaps = new WeakMap<object, Map<BabelNode, BabelNode>>();

function parentsOf(file: ParsedFile): Map<BabelNode, BabelNode> {
  let map = parentMaps.get(file.program);
  if (!map) {
    const m = new Map<BabelNode, BabelNode>();
    walk(file.program, (n, parents) => {
      const p = parents[parents.length - 1];
      if (p) m.set(n, p);
    });
    map = m;
    parentMaps.set(file.program, map);
  }
  return map;
}

/** Every name a binding pattern declares. */
function patternNames(p: BabelNode | null | undefined, out: string[] = []): string[] {
  if (!p) return out;
  switch (p.type) {
    case 'Identifier':
      out.push(p.name);
      break;
    case 'ObjectPattern':
      for (const prop of p.properties) {
        if (prop.type === 'RestElement') patternNames(prop.argument, out);
        else patternNames(prop.value as BabelNode, out);
      }
      break;
    case 'ArrayPattern':
      for (const el of p.elements) patternNames(el, out);
      break;
    case 'AssignmentPattern':
      patternNames(p.left, out);
      break;
    case 'RestElement':
      patternNames(p.argument, out);
      break;
    case 'TSParameterProperty':
      patternNames(p.parameter, out);
      break;
  }
  return out;
}

type Declared =
  | { kind: 'const'; id: BabelNode; init: BabelNode }
  | { kind: 'import' }
  | { kind: 'other' };

/** Looks for a declaration of `name` among the direct statements of a block or program. */
function declaredIn(statements: BabelNode[], name: string): Declared | null {
  for (const raw of statements) {
    const stmt =
      (raw.type === 'ExportNamedDeclaration' || raw.type === 'ExportDefaultDeclaration') && raw.declaration
        ? (raw.declaration as BabelNode)
        : raw;
    switch (stmt.type) {
      case 'VariableDeclaration':
        for (const d of stmt.declarations) {
          if (!patternNames(d.id).includes(name)) continue;
          if (stmt.kind === 'const' && d.init) return { kind: 'const', id: d.id, init: d.init };
          return { kind: 'other' };
        }
        break;
      case 'FunctionDeclaration':
      case 'ClassDeclaration':
      case 'TSEnumDeclaration':
        if (stmt.id?.name === name) return { kind: 'other' };
        break;
      case 'ImportDeclaration':
        if (stmt.specifiers.some((s) => s.local.name === name)) return { kind: 'import' };
        break;
    }
  }
  return null;
}

/** True when a function declares `name` with `var` anywhere in its own body. */
function hasVar(fn: BabelNode, name: string): boolean {
  let found = false;
  walk(fn, (n) => {
    if (found) return false;
    if (n !== fn && FUNCTION_TYPES.has(n.type)) return false;
    if (n.type === 'VariableDeclaration' && n.kind === 'var' && n.declarations.some((d) => patternNames(d.id).includes(name))) {
      found = true;
    }
    return undefined;
  });
  return found;
}

/** Names bound by the head of a scope-creating node (parameters, catch clause, loop head, function name). */
function boundByHead(scope: BabelNode, name: string): boolean {
  if (FUNCTION_TYPES.has(scope.type)) {
    const fn = scope as BabelNode & { params: BabelNode[]; id?: BabelNode | null };
    if (fn.params.some((p) => patternNames(p).includes(name))) return true;
    if (fn.type !== 'FunctionDeclaration' && fn.id && patternNames(fn.id).includes(name)) return true;
    return hasVar(scope, name);
  }
  if (scope.type === 'CatchClause') return patternNames(scope.param).includes(name);
  if (scope.type === 'ForStatement' && scope.init?.type === 'VariableDeclaration') {
    return scope.init.declarations.some((d) => patternNames(d.id).includes(name));
  }
  if ((scope.type === 'ForInStatement' || scope.type === 'ForOfStatement') && scope.left.type === 'VariableDeclaration') {
    return scope.left.declarations.some((d) => patternNames(d.id).includes(name));
  }
  return false;
}

function statementsOf(scope: BabelNode): BabelNode[] | null {
  if (scope.type === 'Program' || scope.type === 'BlockStatement' || scope.type === 'StaticBlock') return scope.body;
  if (scope.type === 'SwitchCase') return scope.consequent;
  return null;
}

function staticKey(prop: BabelNode & { key: BabelNode; computed: boolean }): string | null {
  const k = prop.key;
  if (!prop.computed && k.type === 'Identifier') return k.name;
  if (k.type === 'StringLiteral') return k.value;
  if (k.type === 'NumericLiteral') return String(k.value);
  return null;
}

function memberName(node: BabelNode & { property: BabelNode; computed: boolean }): string | null {
  const p = node.property;
  if (!node.computed && p.type === 'Identifier') return p.name;
  if (p.type === 'StringLiteral') return p.value;
  if (p.type === 'NumericLiteral') return String(p.value);
  return null;
}

class Resolver {
  private readonly ctx: ResolveContext;

  constructor(ctx: ResolveContext) {
    this.ctx = ctx;
  }

  evaluate(rel: string, node: BabelNode, st: State): Evaluated {
    if (++st.steps > MAX_STEPS) return UNKNOWN;
    node = unwrap(node);

    switch (node.type) {
      case 'NumericLiteral':
      case 'StringLiteral':
      case 'BooleanLiteral':
        return { kind: 'value', value: node.value };
      case 'NullLiteral':
        return { kind: 'value', value: null };
      case 'TemplateLiteral':
        if (node.expressions.length === 0 && node.quasis[0]?.value.cooked != null) {
          return { kind: 'value', value: node.quasis[0].value.cooked };
        }
        return UNKNOWN;
      case 'UnaryExpression': {
        const arg = this.evaluate(rel, node.argument, st);
        if (arg.kind !== 'value') return UNKNOWN;
        if (node.operator === '-' && typeof arg.value === 'number') return { kind: 'value', value: -arg.value };
        if (node.operator === '+' && typeof arg.value === 'number') return arg;
        if (node.operator === '!' && typeof arg.value === 'boolean') return { kind: 'value', value: !arg.value };
        return UNKNOWN;
      }
      case 'ObjectExpression':
        return { kind: 'object', rel, node };
      case 'Identifier':
        return this.identifier(rel, node, st);
      case 'MemberExpression':
      case 'OptionalMemberExpression': {
        const key = memberName(node);
        if (key === null) return UNKNOWN;
        const obj = this.evaluate(rel, node.object, st);
        if (obj.kind === 'object') return this.property(obj.rel, obj.node, key, st);
        if (obj.kind === 'module') return this.exported(obj.rel, key, st);
        return UNKNOWN;
      }
      default:
        return UNKNOWN;
    }
  }

  /** A property of an object literal; the last one written wins, and a spread after it hides it. */
  private property(rel: string, obj: BabelNode & { type: 'ObjectExpression' }, key: string, st: State): Evaluated {
    for (let i = obj.properties.length - 1; i >= 0; i--) {
      const p = obj.properties[i]!;
      if (p.type === 'SpreadElement') return UNKNOWN;
      if (staticKey(p) !== key) continue;
      if (p.type === 'ObjectMethod') return UNKNOWN;
      return this.evaluate(rel, p.value as BabelNode, st);
    }
    return UNKNOWN;
  }

  /** Follows a name to its declaration: the nearest enclosing scope first, then the file's imports. */
  private identifier(rel: string, id: BabelNode & { type: 'Identifier' }, st: State): Evaluated {
    const file = this.ctx.ast(rel);
    if (!file) return UNKNOWN;
    const name = id.name;
    const parents = parentsOf(file);

    // A node that is not part of this file's tree is looked up at the top level only.
    let scope: BabelNode | undefined = parents.get(id) ?? file.program;
    while (scope) {
      if (boundByHead(scope, name)) return UNKNOWN;
      const statements = statementsOf(scope);
      if (statements) {
        const d = declaredIn(statements, name);
        if (d) return this.fromDeclaration(rel, d, name, st);
      }
      scope = parents.get(scope);
    }
    if (name === 'undefined') return { kind: 'value', value: null };
    return UNKNOWN;
  }

  private fromDeclaration(rel: string, d: Declared, name: string, st: State): Evaluated {
    if (d.kind === 'other') return UNKNOWN;
    if (d.kind === 'import') return this.imported(rel, name, st);
    if (d.id.type === 'Identifier') return this.evaluate(rel, d.init, st);
    // `const { large } = sizes`: one level of object destructuring, without defaults.
    if (d.id.type === 'ObjectPattern') {
      for (const p of d.id.properties) {
        if (p.type !== 'ObjectProperty' || p.value.type !== 'Identifier' || p.value.name !== name) continue;
        const key = staticKey(p);
        if (key === null) return UNKNOWN;
        const obj = this.evaluate(rel, d.init, st);
        if (obj.kind === 'object') return this.property(obj.rel, obj.node, key, st);
        if (obj.kind === 'module') return this.exported(obj.rel, key, st);
      }
    }
    return UNKNOWN;
  }

  private imported(rel: string, localName: string, st: State): Evaluated {
    const origin = this.ctx.imports.importedName(rel, localName);
    if (origin.from === null || origin.from === rel) return UNKNOWN;
    if (origin.name === '*') return { kind: 'module', rel: origin.from };
    return this.exported(origin.from, origin.name, st);
  }

  /** The value a file exports under `name` (`default` for its default export). */
  private exported(rel: string, name: string, st: State): Evaluated {
    if (++st.hops > MAX_FILE_HOPS) return UNKNOWN;
    const file = this.ctx.ast(rel);
    if (!file) return UNKNOWN;
    const local = (localName: string): Evaluated => {
      const d = declaredIn(file.program.body, localName);
      return d ? this.fromDeclaration(rel, d, localName, st) : UNKNOWN;
    };

    for (const stmt of file.program.body) {
      if (stmt.type === 'ExportDefaultDeclaration' && name === 'default') {
        const decl = stmt.declaration as BabelNode;
        if (decl.type === 'Identifier') return local(decl.name);
        if (decl.type === 'FunctionDeclaration' || decl.type === 'ClassDeclaration') return UNKNOWN;
        return this.evaluate(rel, decl, st);
      }
      if (stmt.type !== 'ExportNamedDeclaration') continue;
      if (stmt.declaration) {
        const d = declaredIn([stmt.declaration], name);
        if (d) return this.fromDeclaration(rel, d, name, st);
        continue;
      }
      for (const s of stmt.specifiers) {
        if (s.type !== 'ExportSpecifier' || moduleExportName(s.exported) !== name) continue;
        if (stmt.source) {
          const target = this.ctx.imports.resolveImport(rel, stmt.source.value);
          return target ? this.exported(target, moduleExportName(s.local), st) : UNKNOWN;
        }
        return local(moduleExportName(s.local));
      }
    }
    if (name !== 'default') {
      for (const stmt of file.program.body) {
        if (stmt.type !== 'ExportAllDeclaration') continue;
        const target = this.ctx.imports.resolveImport(rel, stmt.source.value);
        if (!target) continue;
        const r = this.exported(target, name, st);
        if (r.kind !== 'unknown') return r;
      }
    }
    return UNKNOWN;
  }
}

/**
 * The value of an expression of file `rel`: literals; `const` declarations
 * in the same file (nearest scope first; parameters, `let` and `var` stay
 * unknown); named, default and namespace imports from the app's own files,
 * up to 5 files deep; member access on object literals. Anything else is
 * unknown, with the expression's source text.
 */
export function resolveValue(ctx: ResolveContext, rel: string, node: unknown): Resolved {
  if (!isNode(node)) return { kind: 'unknown', expr: '' };
  const r = new Resolver(ctx).evaluate(rel, node, { steps: 0, hops: 0 });
  if (r.kind === 'value') return r;
  return { kind: 'unknown', expr: sourceText(ctx.ast(rel), node) };
}
