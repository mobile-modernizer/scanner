import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { buildModel, emptyConfig } from '../src/model/model.ts';
import { cleanFinding, scan } from '../src/scan.ts';
import type { NotChecked, Report } from '../src/types.ts';
import { fixture, repoRoot, runCli, tempDir } from './helpers.ts';

const PACKAGE_JSON = JSON.stringify({ name: 'example', private: true, dependencies: { 'react-native': '0.85.0' } });

/** A temporary folder holding an app at `app/`, made from `files` (paths relative to the app). */
function makeApp(files: Record<string, string> = {}): { base: string; app: string } {
  const base = tempDir('mm-scanner-hygiene-');
  const app = join(base, 'app');
  mkdirSync(app);
  writeFile(app, 'package.json', PACKAGE_JSON);
  writeFile(app, 'src/App.tsx', 'export const App = () => null;\n');
  for (const [rel, text] of Object.entries(files)) writeFile(app, rel, text);
  return { base, app };
}

function writeFile(root: string, rel: string, text: string): void {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
}

/**
 * Sets the given paths to mode 000, runs `body`, and sets the modes back.
 * Gives false without running `body` when this process can still read such a
 * file (an administrator can), so that the caller can skip.
 */
function withUnreadable(base: string, paths: string[], body: () => void): boolean {
  const probe = join(base, 'probe.txt');
  writeFileSync(probe, 'probe');
  chmodSync(probe, 0o000);
  let readable = true;
  try {
    readFileSync(probe);
  } catch {
    readable = false;
  }
  chmodSync(probe, 0o644);
  if (readable) return false;
  for (const p of paths) chmodSync(p, 0o000);
  try {
    body();
  } finally {
    for (const p of paths) chmodSync(p, 0o755);
  }
  return true;
}

function remove(base: string): void {
  rmSync(base, { recursive: true, force: true });
}

function scanApp(app: string): Report {
  return scan({ root: app, now: new Date(0) });
}

/** Every absolute form of `base`, as given and as its real path. */
function pathsOf(base: string): string[] {
  return [...new Set([base, realpathSync(base)])];
}

function assertNoMachinePath(report: Report | string, base: string): void {
  const text = typeof report === 'string' ? report : JSON.stringify(report);
  for (const p of pathsOf(base)) assert.equal(text.includes(p), false, `the report holds ${p}`);
  assert.equal(text.includes(repoRoot), false);
}

function notesAbout(report: Report, what: string): NotChecked[] {
  return report.notChecked.filter((n) => n.what === what);
}

const SKIP_UNREADABLE = 'this process can read a file of mode 000 (an administrator can); the test needs one it cannot read';

test('an unreadable file gives a note with the error\'s code and no absolute path', (t) => {
  const { base, app } = makeApp({
    'src/Secret.tsx': 'export const Secret = () => null;\n',
    'ios/Podfile': "platform :ios, '15.1'\n",
    'babel.config.js': "module.exports = { presets: ['module:@react-native/babel-preset'] };\n",
  });
  try {
    const ran = withUnreadable(base, ['src/Secret.tsx', 'ios/Podfile', 'babel.config.js'].map((r) => join(app, r)), () => {
      const report = scanApp(app);
      for (const what of ['src/Secret.tsx', 'ios/Podfile', 'babel.config.js']) {
        assert.deepEqual(notesAbout(report, what), [{ what, reason: 'could not read: EACCES' }], what);
      }
      assertNoMachinePath(report, base);
    });
    if (!ran) t.skip(SKIP_UNREADABLE);
  } finally {
    remove(base);
  }
});

test('the same note is not given twice', (t) => {
  const { base, app } = makeApp({ 'ios/Native.swift': 'import UIKit\n', 'ios/Podfile': '\n' });
  try {
    const ran = withUnreadable(base, [join(app, 'ios/Native.swift')], () => {
      const report = scanApp(app);
      const keys = report.notChecked.map((n) => `${n.what}\n${n.reason}`);
      assert.deepEqual(keys, [...new Set(keys)]);
      assert.deepEqual(notesAbout(report, 'ios/Native.swift'), [{ what: 'ios/Native.swift', reason: 'could not read: EACCES' }]);
    });
    if (!ran) t.skip(SKIP_UNREADABLE);
  } finally {
    remove(base);
  }
});

test('a folder that cannot be listed gives a note', (t) => {
  const { base, app } = makeApp({ 'src/private/Hidden.tsx': 'export const Hidden = () => null;\n' });
  try {
    const ran = withUnreadable(base, [join(app, 'src/private')], () => {
      const report = scanApp(app);
      assert.deepEqual(notesAbout(report, 'src/private'), [{ what: 'src/private', reason: 'could not list: EACCES' }]);
      assertNoMachinePath(report, base);
    });
    if (!ran) t.skip(SKIP_UNREADABLE);
  } finally {
    remove(base);
  }
});

test('a settings file that is a symbolic link to a file outside the app is not read, and nothing of that file is in the report', () => {
  const { base, app } = makeApp();
  try {
    writeFile(base, 'outside/secret.json', 'SECRET-CONTENT-123 and more text\n');
    symlinkSync(join(base, 'outside/secret.json'), join(app, 'tsconfig.json'));
    const report = scanApp(app);
    assert.deepEqual(notesAbout(report, 'tsconfig.json'), [
      { what: 'tsconfig.json', reason: 'a symbolic link that leaves the app, not followed' },
    ]);
    const text = JSON.stringify(report);
    assert.equal(text.includes('SECRET'), false);
    assertNoMachinePath(text, base);
    const model = buildModel({ root: app }, emptyConfig());
    assert.deepEqual(model.aliases.files, []);
  } finally {
    remove(base);
  }
});

test('a symbolic link that stays inside the app is read', () => {
  const { base, app } = makeApp({
    'config/ts.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '#/*': ['src/*'] } } }),
  });
  try {
    symlinkSync(join(app, 'config/ts.json'), join(app, 'tsconfig.json'));
    const model = buildModel({ root: app }, emptyConfig());
    assert.deepEqual(model.aliases.files, ['tsconfig.json']);
    assert.equal(model.aliases.rules.length, 1);
    assert.deepEqual(notesAbout(scanApp(app), 'tsconfig.json'), []);
  } finally {
    remove(base);
  }
});

test('an Info.plist path that leaves the app is refused with a note and gives no finding', () => {
  const base = tempDir('mm-scanner-hygiene-');
  const app = join(base, 'app');
  try {
    const source = fixture('ios-orientation-locked', 'portrait-only');
    cpSync(source, app, { recursive: true });
    // The fixture as it is gives the portrait finding; the plist moved out of the app must give none.
    assert.ok(scanApp(app).findings.some((f) => f.check === 'ios-orientation-locked'));
    const project = join(app, 'ios/App.xcodeproj/project.pbxproj');
    const text = readFileSync(project, 'utf8');
    assert.ok(text.includes('INFOPLIST_FILE = App/Info.plist;'));
    writeFileSync(project, text.replaceAll('INFOPLIST_FILE = App/Info.plist;', 'INFOPLIST_FILE = "$(SRCROOT)/../../outside/Info.plist";'));
    writeFile(base, 'outside/Info.plist', readFileSync(join(source, 'ios/App/Info.plist'), 'utf8'));

    const report = scanApp(app);
    assert.deepEqual(report.findings.filter((f) => f.check === 'ios-orientation-locked'), []);
    assert.equal(report.findings.some((f) => f.evidence.some((e) => e.file.includes('..'))), false);
    assert.deepEqual(notesAbout(report, 'ios/../../outside/Info.plist'), [
      { what: 'ios/../../outside/Info.plist', reason: 'the path leaves the app, not read' },
    ]);
    assertNoMachinePath(report, base);
  } finally {
    remove(base);
  }
});

test('a JSON file that cannot be parsed gives "could not parse: not valid JSON"', () => {
  const { base, app } = makeApp({
    'tsconfig.json': '{ "compilerOptions": SECRET',
    'package-lock.json': '{ "packages": SECRET',
    'ios/Podfile.properties.json': '{ "newArchEnabled": SECRET',
  });
  try {
    const report = scanApp(app);
    for (const what of ['tsconfig.json', 'package-lock.json', 'ios/Podfile.properties.json']) {
      assert.deepEqual(notesAbout(report, what), [{ what, reason: 'could not parse: not valid JSON' }], what);
    }
    assert.equal(JSON.stringify(report).includes('SECRET'), false);
  } finally {
    remove(base);
  }
});

test('very deep nesting gives "too deeply nested"', () => {
  const depth = 50000;
  const { base, app } = makeApp({
    '.babelrc': '{"a":'.repeat(depth) + '1' + '}'.repeat(depth),
    'src/Deep.js': 'x = ' + '['.repeat(depth) + ']'.repeat(depth) + ';\n',
  });
  try {
    const report = scanApp(app);
    assert.deepEqual(notesAbout(report, '.babelrc'), [{ what: '.babelrc', reason: 'could not parse: too deeply nested' }]);
    assert.deepEqual(notesAbout(report, 'src/Deep.js'), [{ what: 'src/Deep.js', reason: 'could not parse: too deeply nested' }]);
  } finally {
    remove(base);
  }
});

test('no report of these apps holds the temporary folder\'s path', () => {
  const { base, app } = makeApp({
    'tsconfig.json': '{ broken',
    'src/Broken.tsx': 'export const = ;\n',
    'ios/Podfile': '\n',
    'ios/Podfile.properties.json': '{ broken',
    'android/app/build.gradle': 'android {\n  defaultConfig {\n    targetSdkVersion 36\n  }\n}\n',
    'android/app/src/main/AndroidManifest.xml': '<manifest><application><activity',
  });
  const out = tempDir('mm-scanner-hygiene-out-');
  try {
    writeFile(base, 'outside/secret.json', 'SECRET-CONTENT-123\n');
    symlinkSync(join(base, 'outside/secret.json'), join(app, 'jsconfig.json'));
    symlinkSync(join(base, 'outside'), join(app, 'src/linked'));
    const r = runCli(['scan', app, '--out', out, '--format', 'json']);
    assert.equal(r.status, 0, r.stderr);
    const text = readFileSync(join(out, 'report.json'), 'utf8');
    assertNoMachinePath(text, base);
    assert.equal(text.includes('SECRET'), false);
    assert.ok(JSON.parse(text).notChecked.length >= 4);
  } finally {
    remove(base);
    remove(out);
  }
});

/** The files of `src/`, relative to the repository, that import `fs`. */
function importersOfFs(): string[] {
  const out: string[] = [];
  const visit = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) visit(p);
      else if (/\.[cm]?[jt]sx?$/.test(e.name)) {
        const text = readFileSync(p, 'utf8');
        if (/(?:from\s*|require\(\s*|import\(\s*)['"](?:node:)?fs(?:\/promises)?['"]/.test(text)) {
          out.push(relative(repoRoot, p).split('\\').join('/'));
        }
      }
    }
  };
  visit(join(repoRoot, 'src'));
  return out.sort();
}

test('only the reader, the file walk and the command line import fs', () => {
  assert.deepEqual(importersOfFs(), ['src/cli.ts', 'src/model/files.ts', 'src/model/reader.ts']);
});

/**
 * Sets the folder to mode 000, runs `body`, and sets the mode back. Gives
 * false without running `body` when this process can still list such a
 * folder (an administrator can), so that the caller can skip.
 */
function withUnlistable(base: string, folder: string, body: () => void): boolean {
  const probe = join(base, 'probe-folder');
  mkdirSync(probe);
  chmodSync(probe, 0o000);
  let listable = true;
  try {
    readdirSync(probe);
  } catch {
    listable = false;
  }
  chmodSync(probe, 0o755);
  if (listable) return false;
  chmodSync(folder, 0o000);
  try {
    body();
  } finally {
    chmodSync(folder, 0o755);
  }
  return true;
}

const SKIP_UNLISTABLE = 'this process can list a folder of mode 000 (an administrator can); the test needs one it cannot list';

test('a start folder that holds a folder the scan cannot list gives a note in the report', (t) => {
  const { base, app } = makeApp();
  try {
    mkdirSync(join(base, 'locked'));
    const ran = withUnlistable(base, join(base, 'locked'), () => {
      const report = scan({ root: base, now: new Date(0) });
      assert.equal(report.app.root, 'app');
      assert.deepEqual(notesAbout(report, 'locked'), [{ what: 'locked', reason: 'could not list: EACCES' }]);
      assertNoMachinePath(report, base);
    });
    if (!ran) t.skip(SKIP_UNLISTABLE);
    assert.ok(app);
  } finally {
    remove(base);
  }
});

test('android/app as a link to a folder outside the app gives a note for android/app, once, and nothing of the outside folder is in the report', () => {
  const { base, app } = makeApp({ 'android/settings.gradle': "rootProject.name = 'Example'\n" });
  try {
    writeFile(base, 'outside/src/main/AndroidManifest.xml', '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><!-- SECRET-CONTENT-123 --><application><activity android:name=".MainActivity" android:screenOrientation="portrait" /></application></manifest>\n');
    writeFile(base, 'outside/build.gradle', 'android { defaultConfig { targetSdkVersion 36 } } // SECRET-CONTENT-123\n');
    symlinkSync(join(base, 'outside'), join(app, 'android/app'));
    const report = scanApp(app);
    assert.deepEqual(notesAbout(report, 'android/app'), [
      { what: 'android/app', reason: 'a symbolic link that leaves the app, not followed' },
    ]);
    const linked = report.notChecked.filter((n) => n.reason === 'a symbolic link that leaves the app, not followed');
    assert.deepEqual(linked.map((n) => n.what), ['android/app']);
    const text = JSON.stringify(report);
    assert.equal(text.includes('SECRET-CONTENT-123'), false);
    assert.equal(text.includes('outside'), false);
    assertNoMachinePath(report, base);
  } finally {
    remove(base);
  }
});

test('a settings file that is not there because a folder on its path links out of the app gives the folder\'s note', () => {
  const { base, app } = makeApp({ 'android/settings.gradle': "rootProject.name = 'Example'\n" });
  try {
    mkdirSync(join(base, 'outside'));
    symlinkSync(join(base, 'outside'), join(app, 'android/app'));
    const report = scanApp(app);
    assert.deepEqual(notesAbout(report, 'android/app'), [
      { what: 'android/app', reason: 'a symbolic link that leaves the app, not followed' },
    ]);
    assertNoMachinePath(report, base);
  } finally {
    remove(base);
  }
});

test('a code line that holds the app\'s absolute path is written with "." in evidence.text', () => {
  const { base, app } = makeApp();
  try {
    writeFile(
      app,
      'src/App.tsx',
      `import { Dimensions } from 'react-native';\nconst { width } = Dimensions.get('window'); const icons = '${app}/assets'; const real = '${realpathSync(app)}/assets';\nexport const App = () => width + icons.length + real.length;\n`,
    );
    const report = scanApp(app);
    assert.ok(report.findings.some((f) => f.check === 'size-read-once'), JSON.stringify(report.findings.map((f) => f.check)));
    for (const f of report.findings) {
      for (const e of f.evidence) if (e.text !== undefined) assert.ok(e.text.includes("'./assets'"), e.text);
    }
    assertNoMachinePath(report, base);
    // The last pass itself, on a place with a code line: both forms of the root become ".".
    const finding = report.findings.find((f) => f.check === 'size-read-once')!;
    const withText = { ...finding, evidence: [{ ...finding.evidence[0]!, text: `const icons = '${app}/assets'; const real = '${realpathSync(app)}/assets';` }] };
    assert.equal(
      cleanFinding(withText, [app, realpathSync(app)]).evidence[0]!.text,
      "const icons = './assets'; const real = './assets';",
    );
    assert.equal('text' in cleanFinding(withText, [app], true).evidence[0]!, false);
  } finally {
    remove(base);
  }
});
