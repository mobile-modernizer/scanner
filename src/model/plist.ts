import { SaxesParser } from 'saxes';
import type { PlistValue, ReadPlist } from '../types.ts';

/** Thrown for a binary property list (`bplist…`), which this reader does not decode. */
export class BinaryPlist extends Error {
  constructor() {
    super('binary plist');
    this.name = 'BinaryPlist';
  }
}

/** A value with its line; containers keep their children's lines. */
type Node =
  | { kind: 'scalar'; value: string | number | boolean; line: number }
  | { kind: 'array'; items: Node[]; line: number }
  | { kind: 'dict'; entries: Map<string, { keyLine: number; node: Node }>; line: number };

interface Frame {
  tag: string;
  line: number;
  text: string;
  node?: Node;
  /** For a dict: the key read last, waiting for its value. */
  pendingKey?: { key: string; line: number };
}

const SCALARS = new Set(['string', 'integer', 'real', 'true', 'false', 'date', 'data']);

function toPlain(n: Node): PlistValue {
  if (n.kind === 'scalar') return n.value;
  if (n.kind === 'array') return n.items.map(toPlain);
  const out: { [key: string]: PlistValue } = {};
  for (const [k, { node }] of n.entries) out[k] = toPlain(node);
  return out;
}

function scalar(tag: string, text: string): string | number | boolean {
  switch (tag) {
    case 'true':
      return true;
    case 'false':
      return false;
    case 'integer':
    case 'real': {
      const n = Number(text.trim());
      return Number.isNaN(n) ? text.trim() : n;
    }
    case 'data':
      return text.replace(/\s+/g, '');
    default:
      return text;
  }
}

/**
 * Reads an XML property list, keeping the line of every value.
 * Throws `BinaryPlist` for a binary plist and an Error for malformed XML.
 */
export function readPlist(text: string): ReadPlist {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (clean.startsWith('bplist')) throw new BinaryPlist();

  const parser = new SaxesParser({ position: true });
  const stack: Frame[] = [];
  let root: Node | undefined;
  let tagLine = 1;

  const attach = (node: Node): void => {
    const parent = stack[stack.length - 1];
    if (!parent?.node) {
      // The top value, inside the <plist> element.
      root ??= node;
      return;
    }
    if (parent.node?.kind === 'array') {
      parent.node.items.push(node);
    } else if (parent.node?.kind === 'dict' && parent.pendingKey) {
      parent.node.entries.set(parent.pendingKey.key, { keyLine: parent.pendingKey.line, node });
      parent.pendingKey = undefined;
    }
  };

  parser.on('opentagstart', () => {
    tagLine = parser.line;
  });
  parser.on('opentag', (tag) => {
    const frame: Frame = { tag: tag.name, line: tagLine, text: '' };
    if (tag.name === 'array') frame.node = { kind: 'array', items: [], line: tagLine };
    if (tag.name === 'dict') frame.node = { kind: 'dict', entries: new Map(), line: tagLine };
    stack.push(frame);
  });
  parser.on('text', (t) => {
    const top = stack[stack.length - 1];
    if (top) top.text += t;
  });
  parser.on('cdata', (t) => {
    const top = stack[stack.length - 1];
    if (top) top.text += t;
  });
  parser.on('closetag', (tag) => {
    const frame = stack.pop();
    if (!frame) return;
    if (tag.name === 'key') {
      const parent = stack[stack.length - 1];
      if (parent?.node?.kind === 'dict') parent.pendingKey = { key: frame.text, line: frame.line };
    } else if (frame.node) {
      attach(frame.node);
    } else if (SCALARS.has(tag.name)) {
      attach({ kind: 'scalar', value: scalar(tag.name, frame.text), line: frame.line });
    }
  });

  parser.write(clean).close();
  if (!root) throw new Error('no plist value found');
  const top = root;

  return {
    value: toPlain(top),
    getKey(path: string[]) {
      let node: Node = top;
      let line = top.line;
      for (const seg of path) {
        if (node.kind === 'dict') {
          const entry = node.entries.get(seg);
          if (!entry) return undefined;
          node = entry.node;
          line = entry.keyLine;
        } else if (node.kind === 'array' && /^\d+$/.test(seg)) {
          const item = node.items[Number(seg)];
          if (!item) return undefined;
          node = item;
          line = item.line;
        } else {
          return undefined;
        }
      }
      return { value: toPlain(node), line };
    },
  };
}
