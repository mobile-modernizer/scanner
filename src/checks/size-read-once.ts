import { makeFinding } from '../finding.ts';
import { propertyName } from '../model/util.ts';
import { walk } from '../model/walk.ts';
import type { BabelNode, Check, Confidence, Evidence, Finding, ParsedFile, ProjectModel } from '../types.ts';

const ID = 'size-read-once';

/**
 * Nodes whose body does not run when the file loads: functions, and class
 * fields and static blocks (a field's value is computed for each instance).
 */
const BOUNDARY_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ObjectMethod',
  'ClassMethod',
  'ClassPrivateMethod',
  'ClassProperty',
  'ClassPrivateProperty',
  'ClassAccessorProperty',
  'StaticBlock',
]);

/**
 * True when `node` is React Native's `Dimensions`: a name imported from
 * `react-native` as `Dimensions` (renamed or by `require`), or
 * `<namespace>.Dimensions` where the namespace is `react-native`.
 */
function isDimensions(model: ProjectModel, rel: string, node: BabelNode): boolean {
  if (node.type === 'Identifier') {
    const imported = model.imports.importedName(rel, node.name);
    return imported.pkg === 'react-native' && imported.name === 'Dimensions';
  }
  if (propertyName(node) === 'Dimensions' && (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression')) {
    const object = node.object;
    if (object.type !== 'Identifier') return false;
    const imported = model.imports.importedName(rel, object.name);
    return imported.pkg === 'react-native' && (imported.name === '*' || imported.name === 'default');
  }
  return false;
}

/** `Dimensions.<method>(…)` with React Native's `Dimensions`. */
function isDimensionsCall(model: ProjectModel, rel: string, node: BabelNode, method: string): node is BabelNode & { type: 'CallExpression' | 'OptionalCallExpression' } {
  if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') return false;
  const callee = node.callee;
  if (propertyName(callee) !== method) return false;
  if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') return false;
  return isDimensions(model, rel, callee.object);
}

function argumentText(file: ParsedFile, call: BabelNode & { type: 'CallExpression' | 'OptionalCallExpression' }): string | undefined {
  const arg = call.arguments[0];
  if (!arg) return undefined;
  if (arg.type === 'StringLiteral') return arg.value;
  if (arg.start == null || arg.end == null) return undefined;
  return file.text.slice(arg.start, arg.end).replace(/\s+/g, ' ').trim();
}

/**
 * Sure when the read has no enclosing function: it runs once, when the file
 * loads. Not a finding when the nearest function is the callback of
 * `Dimensions.addEventListener('change', …)`. Check by hand inside any other function.
 */
function confidenceOf(model: ProjectModel, rel: string, parents: readonly BabelNode[]): Confidence | null {
  for (let i = parents.length - 1; i >= 0; i--) {
    const p = parents[i]!;
    if (!BOUNDARY_TYPES.has(p.type)) continue;
    const holder = parents[i - 1];
    if (
      holder &&
      isDimensionsCall(model, rel, holder, 'addEventListener') &&
      holder.arguments[0]?.type === 'StringLiteral' &&
      holder.arguments[0].value === 'change' &&
      holder.arguments.includes(p as (typeof holder.arguments)[number])
    ) {
      return null;
    }
    return 'check-by-hand';
  }
  return 'sure';
}

const TEXTS: Record<Confidence, { explanation: string; fix: string }> = {
  sure: {
    explanation:
      'The screen size is read once when the file loads. After rotation, folding or resizing the value is out of date.',
    fix: 'Read the size with useWindowDimensions() inside the component, so that it follows rotation, folding and resizing.',
  },
  'check-by-hand': {
    explanation:
      'The screen size is read inside a function. Whether it is read again after rotation, folding or resizing depends on when that function runs.',
    fix: 'Check that this value is read again after rotation, folding or resizing; useWindowDimensions() does that.',
  },
};

/**
 * Check 4: `Dimensions.get(…)` of React Native read where it is not read again
 * after rotation, folding or resizing. One finding per confidence, with every place.
 */
export const sizeReadOnce: Check = {
  id: ID,
  run(model) {
    const places: Record<Confidence, Evidence[]> = { sure: [], 'check-by-hand': [] };
    for (const rel of model.sourceFiles) {
      const file = model.ast(rel);
      if (!file) continue;
      walk(file.program, (node, parents) => {
        if (!isDimensionsCall(model, rel, node, 'get')) return;
        const confidence = confidenceOf(model, rel, parents);
        if (!confidence) return;
        const evidence: Evidence = {
          file: rel,
          line: node.loc?.start.line ?? 0,
          column: node.loc?.start.column ?? 0,
          setting: 'Dimensions.get',
        };
        const value = argumentText(file, node);
        if (value !== undefined) evidence.value = value;
        places[confidence].push(evidence);
      });
    }
    const findings: Finding[] = [];
    for (const confidence of ['sure', 'check-by-hand'] as const) {
      if (places[confidence].length === 0) continue;
      findings.push(
        makeFinding({
          key: `dimensions-get:${confidence}`,
          check: ID,
          title: 'Screen size read once',
          rank: 'medium',
          confidence,
          platform: 'both',
          wcag: ['1.3.4'],
          evidence: places[confidence],
          ...TEXTS[confidence],
        }),
      );
    }
    return { findings, notChecked: [], inventory: [] };
  },
};
