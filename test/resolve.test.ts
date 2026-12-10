import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, emptyConfig } from '../src/model/model.ts';
import { jsxAttr, jsxName, walk } from '../src/model/walk.ts';
import type { BabelNode, ProjectModel, Resolved } from '../src/types.ts';
import { fixture } from './helpers.ts';

const SCREEN = 'src/Screen.tsx';

function capsOf(model: ProjectModel): Resolved[] {
  const file = model.ast(SCREEN);
  assert.ok(file);
  const out: Resolved[] = [];
  walk(file.program, (n: BabelNode) => {
    if (n.type !== 'JSXElement' || jsxName(n) !== 'Text') return;
    const attr = jsxAttr(n, 'maxFontSizeMultiplier');
    if (attr?.expr) out.push(model.resolve(SCREEN, attr.expr));
  });
  return out;
}

test('resolves literal, local const, imported const, theme member', () => {
  const caps = capsOf(buildModel({ root: fixture('_resolve') }, emptyConfig()));
  assert.deepEqual(caps.slice(0, 4), [
    { kind: 'value', value: 1.2 },
    { kind: 'value', value: 1.3 },
    { kind: 'value', value: 1.2 },
    { kind: 'value', value: 1.5 },
  ]);
});

test('function call stays unknown', () => {
  const caps = capsOf(buildModel({ root: fixture('_resolve') }, emptyConfig()));
  assert.deepEqual(caps[4], { kind: 'unknown', expr: 'getCap()' });
});

test('renamed exports and re-exports are followed', () => {
  const caps = capsOf(buildModel({ root: fixture('_resolve') }, emptyConfig()));
  assert.deepEqual(caps[5], { kind: 'value', value: 9 });
  assert.deepEqual(caps[6], { kind: 'value', value: 1.2 });
});

test('a parameter that shadows a module const stays unknown', () => {
  const caps = capsOf(buildModel({ root: fixture('_resolve') }, emptyConfig()));
  assert.deepEqual(caps[7], { kind: 'unknown', expr: 'LOCAL_CAP' });
  assert.equal(caps.length, 8);
});
