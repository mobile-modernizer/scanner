import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFile } from '../src/model/parse.ts';
import { jsxAttr, jsxName, walk } from '../src/model/walk.ts';
import { buildModel, emptyConfig } from '../src/model/model.ts';
import { scan } from '../src/scan.ts';
import type { BabelNode, ParsedFile } from '../src/types.ts';
import { fixture } from './helpers.ts';

function parsed(rel: string): ParsedFile {
  const r = parseFile(rel, readFileSync(fixture('_parse', rel), 'utf8'));
  assert.ok('program' in r, `${rel}: ${'error' in r ? r.error : ''}`);
  return r;
}

function find(root: BabelNode, pred: (n: BabelNode) => boolean): BabelNode | undefined {
  let found: BabelNode | undefined;
  walk(root, (n) => {
    if (!found && pred(n)) found = n;
  });
  return found;
}

test('parses tsx, flow, bom+crlf', () => {
  const tsx = parsed('src/App.tsx');
  const flow = parsed('src/flow.js');
  const crlf = parsed('src/bom-crlf.js');
  assert.equal(tsx.program.type, 'Program');
  assert.equal(flow.program.type, 'Program');
  assert.equal(flow.parser, 'babel');
  const third = find(crlf.program, (n) => n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.id.name === 'third');
  assert.ok(third);
  assert.equal(third.loc?.start.line, 3);
  // The byte order mark is gone and line 1 starts at column 0.
  assert.equal(crlf.text.charCodeAt(0), '/'.charCodeAt(0));
});

test('broken file goes to notChecked and scan continues', () => {
  const r = parseFile('src/broken.js', readFileSync(fixture('_parse', 'src/broken.js'), 'utf8'));
  assert.ok('error' in r);
  assert.equal(r.rel, 'src/broken.js');

  const report = scan({ root: fixture('_parse'), now: new Date(0) });
  const item = report.notChecked.find((n) => n.what === 'src/broken.js');
  assert.ok(item, JSON.stringify(report.notChecked));
  assert.match(item.reason, /^could not parse: \S/);
  assert.equal(item.reason.includes('\n'), false);
  assert.equal(report.summary.filesRead, 6);
});

test('decorated class files parse', () => {
  for (const rel of ['src/decorated.tsx', 'src/decorated.js']) {
    const file = parsed(rel);
    assert.equal(file.parser, 'babel', rel);
    let classes = 0;
    let elements = 0;
    walk(file.program, (n) => {
      if (n.type === 'ClassDeclaration') classes++;
      if (n.type === 'JSXElement') elements++;
    });
    assert.equal(classes, 1, rel);
    assert.ok(elements >= 1, rel);
  }
  const report = scan({ root: fixture('_parse'), now: new Date(0) });
  assert.equal(report.notChecked.some((n) => n.what.startsWith('src/decorated')), false);
});

test('a parameter decorator in a .ts file parses', () => {
  const file = parsed('src/param-decorator.ts');
  assert.equal(file.parser, 'babel');
  const report = scan({ root: fixture('_parse'), now: new Date(0) });
  assert.equal(report.notChecked.some((n) => n.what === 'src/param-decorator.ts'), false);
});

test('newer Flow syntax falls back to hermes-parser', () => {
  const text = '// @flow\nimport { Text } from "react-native";\ncomponent Title(label: string) {\n  return <Text>{label}</Text>;\n}\n';
  const r = parseFile('src/Title.js', text);
  assert.ok('program' in r, 'error' in r ? r.error : '');
  assert.equal(r.parser, 'hermes');
  const el = find(r.program, (n) => n.type === 'JSXElement');
  assert.ok(el);
  assert.equal(el.loc?.start.line, 4);
});

test('a .ts file with an angle-bracket type assertion parses', () => {
  const r = parseFile('src/cast.ts', 'const a = <number>(window as unknown);\nexport default a;\n');
  assert.ok('program' in r, 'error' in r ? r.error : '');
});

test('walk gives parents; jsx helpers read names, attributes and spreads', () => {
  const model = buildModel({ root: fixture('_resolve') }, emptyConfig());
  const file = model.ast('src/Screen.tsx');
  assert.ok(file);
  const names: string[] = [];
  let depthOfFirstText = -1;
  walk(file.program, (n, parents) => {
    if (n.type === 'JSXElement') {
      names.push(jsxName(n));
      if (depthOfFirstText < 0 && jsxName(n) === 'Text') depthOfFirstText = parents.length;
    }
  });
  assert.equal(names[0], 'View');
  assert.equal(names.filter((n) => n === 'Text').length, 10);
  assert.ok(depthOfFirstText > 0);

  const texts: BabelNode[] = [];
  walk(file.program, (n) => {
    if (n.type === 'JSXElement' && jsxName(n) === 'Text') texts.push(n);
  });
  const shorthand = jsxAttr(texts[7]!, 'allowFontScaling');
  assert.ok(shorthand);
  assert.equal(shorthand.expr, null);
  assert.equal(shorthand.line, 20);
  assert.equal(jsxAttr(texts[7]!, 'maxFontSizeMultiplier'), undefined);

  const member = parseFile('src/m.tsx', 'const x = <Foo.Bar baz="1" />;\n');
  assert.ok('program' in member);
  const el = find(member.program, (n) => n.type === 'JSXElement');
  assert.ok(el);
  assert.equal(jsxName(el), 'Foo.Bar');
  const baz = jsxAttr(el, 'baz');
  assert.equal(baz?.expr?.type, 'StringLiteral');
});

test('import graph resolves relative imports and names packages', () => {
  const model = buildModel({ root: fixture('_resolve') }, emptyConfig());
  const g = model.imports;
  assert.equal(g.resolveImport('src/Screen.tsx', './constants'), 'src/constants.ts');
  assert.equal(g.resolveImport('src/Screen.tsx', '.'), 'src/index.ts');
  assert.equal(g.resolveImport('src/Screen.tsx', './cap'), 'src/cap.js');
  assert.equal(g.resolveImport('src/Screen.tsx', './missing'), null);
  assert.equal(g.resolveImport('src/Screen.tsx', 'react-native'), null);
  assert.deepEqual(g.importedName('src/Screen.tsx', 'Text'), { from: null, name: 'Text', pkg: 'react-native' });
  assert.deepEqual(g.importedName('src/Screen.tsx', 'theme'), { from: 'src/theme.ts', name: 'default' });
  assert.deepEqual(g.importedName('src/Screen.tsx', 'CAP'), { from: 'src/constants.ts', name: 'CAP' });
  assert.deepEqual(g.importedName('src/Screen.tsx', 'LOCAL_CAP'), { from: 'src/Screen.tsx', name: 'LOCAL_CAP' });
});
