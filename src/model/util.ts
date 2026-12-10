import type { BabelNode } from '../types.ts';

/** `text` cut to at most `max` characters, the last one an ellipsis when it was cut. */
export function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

/** `1 <singular>` or `<n> <plural>`: a count in a fixed text, in the singular or the plural as the number asks. */
export function count(n: number, singular: string, plural: string): string {
  return n === 1 ? `1 ${singular}` : `${n} ${plural}`;
}

/** The first line of an error's message, trimmed. */
export function firstLine(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return (msg.split(/\r?\n/)[0] ?? '').trim();
}

/**
 * The name of a property read from an object: `a.b` and `a?.b` give `b`,
 * `a['b']` gives `b`; anything else, null.
 */
export function propertyName(member: BabelNode): string | null {
  if (member.type !== 'MemberExpression' && member.type !== 'OptionalMemberExpression') return null;
  if (!member.computed && member.property.type === 'Identifier') return member.property.name;
  if (member.computed && member.property.type === 'StringLiteral') return member.property.value;
  return null;
}

/**
 * The name an import or export specifier gives: an identifier, or a string
 * (`export { x as "y" }`); anything else, the empty string.
 */
export function moduleExportName(n: BabelNode): string {
  if (n.type === 'Identifier') return n.name;
  if (n.type === 'StringLiteral') return n.value;
  return '';
}

/** `require('<module>')` with one string: the module; anything else, null. */
export function requiredModule(node: BabelNode | null | undefined): string | null {
  if (
    node?.type === 'CallExpression' &&
    node.callee.type === 'Identifier' &&
    node.callee.name === 'require' &&
    node.arguments.length === 1 &&
    node.arguments[0]!.type === 'StringLiteral'
  ) {
    return node.arguments[0]!.value;
  }
  return null;
}

/** The source text of a node of `file`, its white space runs made one space; empty when unknown. */
export function sourceText(file: { text: string } | null, node: BabelNode): string {
  if (!file || node.start == null || node.end == null) return '';
  return file.text.slice(node.start, node.end).replace(/\s+/g, ' ').trim();
}

/** Expression wrappers that do not change the value: parentheses, `as`, `satisfies`, `!` and type assertions. */
const TRANSPARENT = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'TypeCastExpression',
  'AsExpression',
  'AsConstExpression',
]);

/** The expression inside every wrapper of `TRANSPARENT`. */
export function unwrap(node: BabelNode): BabelNode {
  let n = node;
  while (TRANSPARENT.has(n.type)) n = (n as unknown as { expression: BabelNode }).expression;
  return n;
}
