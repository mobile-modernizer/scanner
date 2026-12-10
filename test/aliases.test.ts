import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aliasCandidates, stripJsonComments } from '../src/model/aliases.ts';
import { buildModel, emptyConfig } from '../src/model/model.ts';
import { scan } from '../src/scan.ts';
import type { ProjectModel } from '../src/types.ts';
import { fixture } from './helpers.ts';

function model(name: string): ProjectModel {
  return buildModel({ root: fixture('_aliases', name) }, emptyConfig());
}

/** The notes about the alias config files. */
function configNotes(m: ProjectModel): { what: string; reason: string }[] {
  return m.notChecked.filter((n) => /tsconfig|jsconfig|babel/.test(n.what));
}

test('tsconfig-hash: "#/*" leads to src; comments and a trailing comma in the file are no obstacle', () => {
  const m = model('tsconfig-hash');
  assert.deepEqual(m.aliases, {
    rules: [{ from: '#/*', to: ['src/*'], source: 'tsconfig' }],
    roots: ['.'],
    files: ['tsconfig.json'],
  });
  assert.deepEqual(configNotes(m), []);
  assert.equal(m.imports.resolveImport('src/App.tsx', '#/lib/format'), 'src/lib/format.ts');
  assert.deepEqual(m.imports.importedName('src/App.tsx', 'format'), { from: 'src/lib/format.ts', name: 'format' });
});

test('tsconfig-star: "*" leads to src when the file is there; react stays a package; an exact key leads to an index file', () => {
  const m = model('tsconfig-star');
  assert.equal(m.imports.resolveImport('src/App.tsx', 'utils/math'), 'src/utils/math.ts');
  assert.equal(m.imports.resolveImport('src/App.tsx', 'react'), null);
  assert.deepEqual(m.imports.importedName('src/App.tsx', 'React'), { from: null, name: 'default', pkg: 'react' });
  assert.equal(m.imports.resolveImport('src/App.tsx', 'components'), 'src/components/index.ts');
  assert.deepEqual(m.imports.importedName('src/App.tsx', 'Button'), { from: 'src/components/index.ts', name: 'Button' });
  // The exact key first, then the key with "*" (the same path, given once), then the root folder.
  assert.deepEqual(aliasCandidates(m.aliases, 'components'), ['src/components', 'components']);
  assert.deepEqual(aliasCandidates(m.aliases, 'utils/math'), ['src/utils/math', 'utils/math']);
});

test("tsconfig-no-baseurl: targets are relative to the app's root", () => {
  const m = model('tsconfig-no-baseurl');
  assert.deepEqual(m.aliases.rules, [{ from: '@app/*', to: ['src/*'], source: 'tsconfig' }]);
  assert.deepEqual(m.aliases.roots, []);
  assert.equal(m.imports.resolveImport('src/App.tsx', '@app/util'), 'src/util.ts');
  // Without baseUrl a bare name is not looked up in the app.
  assert.equal(m.imports.resolveImport('src/App.tsx', 'src/util'), null);
});

test('babel-alias: a name, a name with a rest, and an alias to one file', () => {
  const m = model('babel-alias');
  assert.deepEqual(m.aliases, {
    rules: [
      { from: 'components', to: ['src/components'], source: 'babel' },
      { from: '#', to: ['src'], source: 'babel' },
      { from: 'single', to: ['src/lib/single.ts'], source: 'babel' },
    ],
    roots: [],
    files: ['babel.config.js'],
  });
  assert.equal(m.imports.resolveImport('src/App.tsx', 'components'), 'src/components/index.ts');
  assert.equal(m.imports.resolveImport('src/App.tsx', 'components/Button'), 'src/components/Button.tsx');
  assert.equal(m.imports.resolveImport('src/App.tsx', '#/lib/x'), 'src/lib/x.ts');
  assert.equal(m.imports.resolveImport('src/App.tsx', 'single'), 'src/lib/single.ts');
  // A name that only starts like an alias is not one.
  assert.equal(m.imports.resolveImport('src/App.tsx', 'componentsKit'), null);
  // A regular-expression alias is not read.
  assert.equal(m.imports.resolveImport('src/App.tsx', '~lib/x'), null);
});

test('babel-root: a bare name is resolved from the root folder', () => {
  const m = model('babel-root');
  assert.deepEqual(m.aliases, { rules: [], roots: ['src'], files: ['.babelrc'] });
  assert.equal(m.imports.resolveImport('src/App.js', 'helpers/date'), 'src/helpers/date.js');
  assert.equal(m.imports.resolveImport('src/App.js', 'react'), null);
});

test('babel-in-code: a plugin list with a spread and a function call gives the plain alias and does not throw', () => {
  const m = model('babel-in-code');
  assert.deepEqual(m.aliases, {
    rules: [{ from: '#', to: ['src'], source: 'babel' }],
    roots: [],
    files: ['babel.config.js'],
  });
  assert.deepEqual(configNotes(m), []);
  assert.equal(m.imports.resolveImport('src/App.ts', '#/lib/x'), 'src/lib/x.ts');
});

test('platform-file: #/x leads to src/x.native.ts', () => {
  const m = model('platform-file');
  assert.equal(m.imports.resolveImport('src/App.ts', '#/x'), 'src/x.native.ts');
});

test('tsconfig-broken: a note, no rules, the scan goes on', () => {
  const m = model('tsconfig-broken');
  assert.deepEqual(m.aliases, { rules: [], roots: [], files: [] });
  const notes = configNotes(m);
  assert.equal(notes.length, 1);
  assert.equal(notes[0]!.what, 'tsconfig.json');
  assert.match(notes[0]!.reason, /^could not parse: \S/);
  assert.equal(m.imports.resolveImport('src/App.ts', '#/x'), null);
  const report = scan({ root: fixture('_aliases', 'tsconfig-broken'), now: new Date(0) });
  assert.ok(report.notChecked.some((n) => n.what === 'tsconfig.json' && n.reason.startsWith('could not parse: ')));
});

test('no-config: no rules and no note', () => {
  const m = model('no-config');
  assert.deepEqual(m.aliases, { rules: [], roots: [], files: [] });
  assert.deepEqual(configNotes(m), []);
  assert.equal(m.imports.resolveImport('src/App.ts', 'lib/x'), null);
});

test('stripJsonComments keeps "//" and "/*" inside strings', () => {
  const text = [
    '{',
    '  // a comment',
    '  "url": "https://example.com/*/x", /* another',
    '  comment */ "quote": "a \\"//\\" b",',
    '  "list": [1, 2,],',
    '}',
  ].join('\n');
  assert.deepEqual(JSON.parse(stripJsonComments(text)), {
    url: 'https://example.com/*/x',
    quote: 'a "//" b',
    list: [1, 2],
  });
  // Line breaks are kept, so that lines still count.
  assert.equal(stripJsonComments(text).split('\n').length, 6);
});
