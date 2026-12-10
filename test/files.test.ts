import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { listSourceFiles } from '../src/model/files.ts';
import { buildModel, emptyConfig } from '../src/model/model.ts';
import { scan } from '../src/scan.ts';
import { tempDir } from './helpers.ts';

function write(root: string, rel: string, content: string | Buffer): void {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
}

/**
 * The `_excludes` case, built at run time: one source file in each folder that
 * is excluded by default, files matching the excluded name patterns, one app
 * file, a 2 MB JavaScript file and a binary library. It is not committed:
 * git cannot hold a `.git` folder inside a fixture, and the 2 MB file stays
 * out of the repository.
 */
function makeExcludesApp(): string {
  const root = tempDir('mm-scanner-excludes-');
  write(root, 'package.json', JSON.stringify({ name: 'example', dependencies: { 'react-native': '0.88.1' } }));
  write(root, 'src/App.tsx', 'export default function App() { return null; }\n');
  write(root, 'src/big.js', `// generated\nmodule.exports = "${'x'.repeat(2 * 1024 * 1024)}";\n`);
  write(root, 'android/app/libs/fake.so', Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]));
  for (const rel of [
    'node_modules/some-package/index.js',
    'ios/Pods/SomePod/index.js',
    'ios/build/generated.js',
    'android/build/generated.js',
    'android/app/build/generated.js',
    'vendor/bundle.js',
    '.git/hooks/hook.js',
    'src/__tests__/App.js',
    'src/screens/home/__tests__/Home.js',
    '.yarn/releases/yarn.cjs',
    'e2e/start.js',
    'storybook/index.js',
    '.storybook/main.js',
    'src/__mocks__/api.js',
    'src/App.test.tsx',
    'src/App.spec.ts',
    'src/Button.stories.tsx',
    'src/env.d.ts',
  ]) {
    write(root, rel, 'export {};\n');
  }
  return root;
}

test('default excludes are skipped and listed', () => {
  const root = makeExcludesApp();
  const model = buildModel({ root }, emptyConfig());
  assert.deepEqual(model.sourceFiles, ['src/App.tsx']);
  assert.deepEqual(model.excluded, [
    { what: '*.d.ts', count: 1 },
    { what: '*.spec.*', count: 1 },
    { what: '*.stories.*', count: 1 },
    { what: '*.test.*', count: 1 },
    { what: '.git/', count: 1 },
    { what: '.storybook/', count: 1 },
    { what: '.yarn/', count: 1 },
    { what: '__mocks__/', count: 1 },
    { what: '__tests__/', count: 2 },
    { what: 'android/app/build/', count: 1 },
    { what: 'android/build/', count: 1 },
    { what: 'e2e/', count: 1 },
    { what: 'ios/Pods/', count: 1 },
    { what: 'ios/build/', count: 1 },
    { what: 'node_modules/', count: 1 },
    { what: 'storybook/', count: 1 },
    { what: 'vendor/', count: 1 },
  ]);
  const big = model.notChecked.find((n) => n.what === 'src/big.js');
  assert.ok(big, JSON.stringify(model.notChecked));
  assert.match(big.reason, /larger than 1 MB/);

  const report = scan({ root, now: new Date(0) });
  assert.deepEqual(report.summary.excluded, model.excluded);
  assert.ok(report.notChecked.some((n) => n.what === 'src/big.js'));
  assert.equal(JSON.stringify(report).includes('fake.so'), false);
  assert.equal(JSON.stringify(model).includes('fake.so'), false);
});

test('default excludes include .yarn; excluded entries are grouped', () => {
  const root = makeExcludesApp();
  const { excluded } = buildModel({ root }, emptyConfig());
  assert.deepEqual(
    excluded.find((e) => e.what === '__tests__/'),
    { what: '__tests__/', count: 2 },
  );
  assert.deepEqual(
    excluded.find((e) => e.what === '.yarn/'),
    { what: '.yarn/', count: 1 },
  );
  const whats = excluded.map((e) => e.what);
  assert.equal(new Set(whats).size, whats.length);
  assert.deepEqual(whats, [...whats].sort());
  assert.deepEqual(scan({ root, now: new Date(0) }).summary.excluded, excluded);
});

test('listSourceFiles: extra ignores, sorted output, symlinks not followed', () => {
  const root = tempDir('mm-scanner-files-');
  write(root, 'src/b.ts', 'export {};\n');
  write(root, 'src/a.js', 'export {};\n');
  write(root, 'src/generated/api.ts', 'export {};\n');
  write(root, 'outside/c.ts', 'export {};\n');
  symlinkSync(join(root, 'outside'), join(root, 'src', 'linked'));
  const r = listSourceFiles(root, ['src/generated/**', 'outside/']);
  assert.deepEqual(r.files, ['src/a.js', 'src/b.ts']);
  assert.deepEqual(r.tooLarge, []);
  assert.deepEqual(r.excluded, [
    { what: 'outside/', count: 1, config: true },
    { what: 'src/generated/**', count: 1, config: true },
  ]);
});

test('model shell: platforms from native folders, later fields empty', () => {
  const root = tempDir('mm-scanner-shell-');
  write(root, 'package.json', JSON.stringify({ dependencies: { 'react-native': '0.88.1' } }));
  write(root, 'ios/Podfile', '# Podfile\n');
  write(root, 'android/settings.gradle', '// settings\n');
  const model = buildModel({ root }, emptyConfig());
  assert.deepEqual(model.platforms, ['ios', 'android']);
  assert.equal(model.kind, 'bare');
  assert.equal(model.pressables.size, 0);
  assert.equal(model.textComponents.size, 0);
  assert.deepEqual(model.config, emptyConfig());
  assert.equal(model.readText('package.json').includes('react-native'), true);
});
