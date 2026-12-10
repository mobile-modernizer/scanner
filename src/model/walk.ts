import type { AttrValue, BabelNode } from '../types.ts';

const SKIP_KEYS = new Set([
  'loc',
  'start',
  'end',
  'range',
  'extra',
  'leadingComments',
  'trailingComments',
  'innerComments',
  'comments',
  'tokens',
  'parent',
]);

export function isNode(v: unknown): v is BabelNode {
  return !!v && typeof v === 'object' && typeof (v as { type?: unknown }).type === 'string';
}

/** The child nodes of a node, in source order. */
export function childNodes(node: BabelNode): BabelNode[] {
  const out: BabelNode[] = [];
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue;
    const v = (node as unknown as Record<string, unknown>)[key];
    if (Array.isArray(v)) {
      for (const item of v) if (isNode(item)) out.push(item);
    } else if (isNode(v)) {
      out.push(v);
    }
  }
  return out;
}

/**
 * Visits `node` and every node below it, depth first in source order.
 * `parents` holds the ancestors, nearest last; it is reused during the walk,
 * so copy it to keep it. Returning `false` from `visit` skips the node's children.
 */
export function walk(node: BabelNode, visit: (node: BabelNode, parents: readonly BabelNode[]) => void | boolean): void {
  // An explicit stack, so that deeply nested generated code cannot overflow the call stack.
  const EXIT = null;
  const parents: BabelNode[] = [];
  const stack: (BabelNode | typeof EXIT)[] = [node];
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (item === EXIT) {
      parents.pop();
      continue;
    }
    if (visit(item, parents) === false) continue;
    parents.push(item);
    stack.push(EXIT);
    const children = childNodes(item);
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!);
  }
}

function openingOf(el: BabelNode): BabelNode | null {
  if (el.type === 'JSXElement') return el.openingElement;
  if (el.type === 'JSXOpeningElement') return el;
  return null;
}

function nameOf(n: BabelNode): string {
  switch (n.type) {
    case 'JSXIdentifier':
      return n.name;
    case 'JSXMemberExpression':
      return `${nameOf(n.object)}.${n.property.name}`;
    case 'JSXNamespacedName':
      return `${n.namespace.name}:${n.name.name}`;
    default:
      return '';
  }
}

/** The element's name as written: `Text`, `Animated.View`; '' for anything else. */
export function jsxName(el: BabelNode): string {
  const opening = openingOf(el);
  return opening && opening.type === 'JSXOpeningElement' ? nameOf(opening.name) : '';
}

/** The attribute `name` of a JSX element (the last one, as in React), or undefined. */
export function jsxAttr(el: BabelNode, name: string): AttrValue | undefined {
  const opening = openingOf(el);
  if (!opening || opening.type !== 'JSXOpeningElement') return undefined;
  let found: AttrValue | undefined;
  for (const attr of opening.attributes) {
    if (attr.type !== 'JSXAttribute' || nameOf(attr.name) !== name) continue;
    let expr: BabelNode | null = null;
    const v = attr.value;
    if (v) {
      if (v.type === 'JSXExpressionContainer') expr = v.expression.type === 'JSXEmptyExpression' ? null : v.expression;
      else expr = v;
    }
    found = { name, node: attr, expr, line: attr.loc?.start.line ?? 0, column: attr.loc?.start.column ?? 0 };
  }
  return found;
}
