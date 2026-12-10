import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, emptyConfig } from '../src/model/model.ts';
import { buildTextComponents, buildTextForwarders, handOns, textTarget } from '../src/model/text-components.ts';
import { jsxName, walk } from '../src/model/walk.ts';
import type { BabelNode, ProjectModel } from '../src/types.ts';
import { fixture } from './helpers.ts';

function model(name: string): ProjectModel {
  return buildModel({ root: fixture('_text-components', name) }, emptyConfig());
}

/** The first JSX element named `name` in `file`. */
function element(m: ProjectModel, file: string, name: string): BabelNode {
  let found: BabelNode | undefined;
  walk(m.ast(file)!.program, (node) => {
    if (!found && node.type === 'JSXElement' && jsxName(node) === name) found = node;
  });
  assert.ok(found, `no <${name}> in ${file}`);
  return found;
}

test('a wrapper that spreads its props onto Text is a text component', () => {
  const m = model('wrapper-spread');
  assert.deepEqual([...buildTextComponents(m)], ['src/AppText.tsx#AppText']);
  // The model holds the same set.
  assert.deepEqual([...m.textComponents], ['src/AppText.tsx#AppText']);
  assert.deepEqual(textTarget(m, 'src/AppText.tsx', element(m, 'src/AppText.tsx', 'Text')), { known: true, name: 'Text' });
});

test('a wrapper without a spread is not', () => {
  const m = model('wrapper-no-spread');
  assert.equal(buildTextComponents(m).size, 0);
});

test('a wrapper of a wrapper is found', () => {
  const m = model('wrapper-of-wrapper');
  assert.deepEqual([...buildTextComponents(m)].sort(), ['src/AppText.tsx#AppText', 'src/Title.tsx#Title']);
  // The use of the inner wrapper inside the outer one is a known text element.
  assert.deepEqual(textTarget(m, 'src/Title.tsx', element(m, 'src/Title.tsx', 'AppText')), {
    known: true,
    name: 'AppText',
  });
});

test('forwardRef and memo are looked through', () => {
  const m = model('forward-ref');
  assert.deepEqual([...buildTextComponents(m)].sort(), [
    'src/Typography.tsx#Body',
    'src/Typography.tsx#Caption',
    'src/Typography.tsx#Small',
  ]);
  // An aliased import of Text and Animated.Text are react-native's text elements.
  assert.equal(textTarget(m, 'src/Typography.tsx', element(m, 'src/Typography.tsx', 'RNText')).known, true);
  assert.equal(textTarget(m, 'src/Typography.tsx', element(m, 'src/Typography.tsx', 'Animated.Text')).known, true);
});

test('a default export gets the key #default', () => {
  const m = model('default-export');
  assert.deepEqual([...buildTextComponents(m)].sort(), ['src/Paragraph.tsx#Paragraph', 'src/Paragraph.tsx#default']);
  // A default import under another name is found through the imports.
  assert.deepEqual(textTarget(m, 'src/Screen.tsx', element(m, 'src/Screen.tsx', 'P')), { known: true, name: 'P' });
});

test('styled(Text) is unknown', () => {
  const m = model('styled-unknown');
  assert.equal(buildTextComponents(m).size, 0);
  assert.deepEqual(textTarget(m, 'src/App.tsx', element(m, 'src/App.tsx', 'StyledText')), {
    known: false,
    name: 'StyledText',
  });
  // A package's Text is not react-native's.
  assert.deepEqual(textTarget(m, 'src/App.tsx', element(m, 'src/App.tsx', 'PaperText')), {
    known: false,
    name: 'PaperText',
  });
});

function capsModel(name: string): ProjectModel {
  return buildModel({ root: fixture('font-size-capped', name) }, emptyConfig());
}

/** The forwarders of a model as sorted `key: props` lines. */
function forwarders(m: ProjectModel): string[] {
  return [...m.textForwarders].map(([key, props]) => `${key}: ${[...props].sort().join(', ')}`).sort();
}

test('a component that hands its own prop on to Text is a forwarder of that prop', () => {
  const m = capsModel('handed-on-default');
  assert.deepEqual(forwarders(m), ['src/Label.tsx#Label: maxFontSizeMultiplier']);
  assert.deepEqual(forwarders(m), [...buildTextForwarders(m)].map(([k, p]) => `${k}: ${[...p].join(', ')}`));
  // Not a text component: its root is a View.
  assert.equal(m.textComponents.size, 0);
  // A use of the forwarder with the prop is a known text element; without the prop it is not.
  const label = element(m, 'src/App.tsx', 'Label');
  assert.deepEqual(textTarget(m, 'src/App.tsx', label, 'maxFontSizeMultiplier'), { known: true, name: 'Label' });
  assert.deepEqual(textTarget(m, 'src/App.tsx', label, 'allowFontScaling'), { known: false, name: 'Label' });
  assert.deepEqual(textTarget(m, 'src/App.tsx', label), { known: false, name: 'Label' });
});

test('a renamed own prop, props.<name> and a chain of forwarders are followed', () => {
  assert.deepEqual(forwarders(capsModel('handed-on-renamed')), ['src/Caption.tsx#Caption: maxFontSizeMultiplier']);
  assert.deepEqual(forwarders(capsModel('handed-on-props-member')), ['src/Note.tsx#Note: maxFontSizeMultiplier']);
  assert.deepEqual(forwarders(capsModel('handed-on-chain')), [
    'src/Outer.tsx#Outer: maxFontSizeMultiplier',
    'src/text/Inner.tsx#Inner: maxFontSizeMultiplier',
  ]);
});

test('a hand-on to a component chosen at run time makes no forwarder; a local value is no hand-on', () => {
  const m = capsModel('handed-on-to-unknown');
  assert.deepEqual(forwarders(m), []);
  assert.deepEqual(
    handOns(m, 'src/Label.tsx').map((h) => ({ prop: h.prop, outer: h.own.outer, component: h.component, receiver: jsxName(h.element) })),
    [{ prop: 'maxFontSizeMultiplier', outer: 'maxFontSizeMultiplier', component: 'Label', receiver: 'T' }],
  );
  assert.deepEqual(handOns(capsModel('local-variable'), 'src/App.tsx'), []);
});

test('Animated.Text of another package is unknown', () => {
  const m = buildModel({ root: fixture('font-scaling-off', 'reanimated-text') }, emptyConfig());
  assert.deepEqual(textTarget(m, 'src/App.tsx', element(m, 'src/App.tsx', 'Animated.Text')), {
    known: true,
    name: 'Animated.Text',
  });
  assert.deepEqual(textTarget(m, 'src/Counter.tsx', element(m, 'src/Counter.tsx', 'Motion.Text')), {
    known: true,
    name: 'Motion.Text',
  });
  assert.deepEqual(textTarget(m, 'src/Other.tsx', element(m, 'src/Other.tsx', 'Animated.Text')), {
    known: false,
    name: 'Animated.Text',
  });
});

test('spread-of-defaults: a root spread of an object that is not the props does not make a text component', () => {
  const m = model('spread-of-defaults');
  // `{...defaults}`, `{...styles.caption}` and `{...getProps()}` on the root.
  assert.equal(buildTextComponents(m).size, 0);
  assert.deepEqual(textTarget(m, 'src/App.tsx', element(m, 'src/App.tsx', 'AppText')), { known: false, name: 'AppText' });
});

test('spread-of-rest-in-body: the rest of a destructuring in the body counts', () => {
  const m = model('spread-of-rest-in-body');
  assert.deepEqual([...buildTextComponents(m)], ['src/Body.tsx#Body']);
});

test('spread-of-both: one props spread among other spreads is enough', () => {
  const m = model('spread-of-both');
  assert.deepEqual([...buildTextComponents(m)], ['src/Title.tsx#Title']);
});

test('handed-on-shadowed and handed-on-then-spread: no forwarder, no hand-on', () => {
  const shadowed = capsModel('handed-on-shadowed');
  assert.deepEqual(forwarders(shadowed), []);
  assert.deepEqual(handOns(shadowed, 'src/Rows.tsx'), []);
  const spread = capsModel('handed-on-then-spread');
  assert.deepEqual(forwarders(spread), []);
  assert.deepEqual(handOns(spread, 'src/Note.tsx'), []);
});
