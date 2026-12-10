import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { fingerprint } from '../src/finding.ts';
import { scan } from '../src/scan.ts';
import type { Finding } from '../src/types.ts';
import { fixture, tempDir } from './helpers.ts';

const CHECK = 'orientation-code-outdated';
const UIDEVICE_TITLE = 'Orientation code that iOS 27 ignores';
const UIDEVICE_EXPLANATION =
  'This code sets the orientation through UIDevice. UIKit reports that as unsupported and names UIWindowScene.requestGeometryUpdate(_:) in its place; on iOS 27 the call has no effect.';
const UIDEVICE_FIX = 'Replace this with UIWindowScene.requestGeometryUpdate(_:), available from iOS 16.';
const LOCK_TITLE = 'Code that locks the orientation';
const LOCK_FIX =
  'Decide whether this lock is essential. If it is not, remove the call and make the screens work in both orientations; if it is, record the reason in .mobile-modernizer.yml.';
const MAY_LOCK_TITLE = 'The app may lock orientation in code';
const MAY_LOCK_FIX =
  'Check whether this code locks the orientation. If it does and the lock is not essential, remove it and make the screens work in both orientations; if it is essential, record the reason in .mobile-modernizer.yml.';

function run(name: string): Finding[] {
  const report = scan({ root: fixture(CHECK, name), now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === CHECK);
  for (const f of findings) {
    assert.equal(typeof f.fix, 'string', f.title);
    assert.ok(f.fix.length > 0, f.title);
    assert.equal(f.storeDate, undefined, f.title);
    assert.equal('storeDate' in f, false, f.title);
  }
  return findings;
}

function lockExplanation(library: string): string {
  return `The code calls ${library} to lock the orientation. WCAG 1.3.4 allows restricting orientation only where one orientation is essential; only your team can judge that.`;
}

function unreadExplanation(library: string): string {
  return `The app uses ${library} in a way the scan cannot read: a lock is called with a value it cannot see, or the lock method is handed to another function. It may lock the orientation.`;
}

/** Asserts the library finding (Finding B) and returns it; `version` null when no version is read. */
function libraryFinding(findings: Finding[], library: string, version: string | null): Finding {
  const f = findings.find((x) => x.title === `Check how ${library} sets the orientation on iOS`);
  assert.ok(f, `no library finding for ${library}`);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.platform, 'ios');
  assert.deepEqual(f.wcag, []);
  assert.deepEqual(f.evidence, [{ file: 'package.json', setting: library, value: version ?? 'not read' }]);
  assert.equal(
    f.explanation,
    `Check whether ${version === null ? `${library} (version not read)` : `${library}@${version}`} still sets the orientation in a way iOS 27 ignores (on Android, setRequestedOrientation is ignored on large screens for apps targeting API 36).`,
  );
  assert.equal(
    f.fix,
    version === null
      ? `Open the iOS source of ${library} at the version the app installs and look for setValue:forKey: with "orientation"; if it is there, update or replace the library.`
      : `Open the iOS source of ${library} at version ${version} and look for setValue:forKey: with "orientation"; if it is there, update or replace the library.`,
  );
  assert.equal(JSON.stringify(f).includes('unknown'), false);
  return f;
}

test('check 3 is registered third', () => {
  assert.deepEqual(
    ALL_CHECKS.slice(0, 3).map((c) => c.id),
    ['ios-orientation-locked', 'large-screen-locked', 'orientation-code-outdated'],
  );
});

test('js-lock-conditional: a sure lock finding with its condition, and a library finding', () => {
  const findings = run('js-lock-conditional');
  assert.equal(findings.length, 2);
  const a = findings.find((f) => f.title === LOCK_TITLE);
  assert.ok(a);
  assert.equal(a.rank, 'high');
  assert.equal(a.confidence, 'sure');
  assert.equal(a.platform, 'both');
  assert.deepEqual(a.wcag, ['1.3.4']);
  assert.equal(a.explanation, lockExplanation('react-native-orientation-locker'));
  assert.equal(a.fix, LOCK_FIX);
  assert.deepEqual(a.evidence, [
    { file: 'src/App.tsx', line: 9, column: 6, setting: 'lockToPortrait', value: 'when: !isTablet' },
  ]);
  libraryFinding(findings, 'react-native-orientation-locker', '1.7.0');
});

test('js-listen-only: listening and reading are not findings', () => {
  assert.equal(run('js-listen-only').length, 0);
});

test('two calls of one library give one Finding A with two evidence items and one Finding B', () => {
  const findings = run('js-lock-two-calls');
  assert.equal(findings.length, 2);
  const a = findings.find((f) => f.title === LOCK_TITLE);
  assert.ok(a);
  assert.equal(a.confidence, 'sure');
  assert.deepEqual(a.evidence, [
    { file: 'src/Home.tsx', line: 7, column: 4, setting: 'lockToPortrait' },
    { file: 'src/Player.js', line: 7, column: 22, setting: 'lockToLandscape', value: 'when: !(isTablet)' },
  ]);
  // No lock file: the exact version declared in package.json.
  libraryFinding(findings, 'react-native-orientation-locker', '1.7.0');
});

test('unlock calls give nothing', () => {
  assert.equal(run('js-unlock-only').length, 0);
  assert.equal(run('expo-unlock').length, 0);
});

test('a lock with a variable argument is check by hand', () => {
  const findings = run('expo-lock-variable');
  assert.equal(findings.length, 2);
  assert.equal(
    findings.some((f) => f.confidence === 'sure'),
    false,
  );
  const a = findings.find((f) => f.title === MAY_LOCK_TITLE);
  assert.ok(a);
  assert.equal(a.rank, 'high');
  assert.equal(a.confidence, 'check-by-hand');
  assert.equal(a.platform, 'both');
  assert.equal(a.explanation, unreadExplanation('expo-screen-orientation'));
  assert.equal(a.fix, MAY_LOCK_FIX);
  assert.deepEqual(a.evidence, [{ file: 'src/App.tsx', line: 7, column: 4, setting: 'lockAsync' }]);
  libraryFinding(findings, 'expo-screen-orientation', null);
});

test('a lock method handed to another function is check by hand', () => {
  const cases = [
    {
      name: 'expo-lock-by-reference',
      library: 'expo-screen-orientation',
      evidence: {
        file: 'src/App.tsx',
        line: 8,
        column: 8,
        setting: 'lockAsync',
        value: 'used as a value: run(ScreenOrientation.lockAsync, ScreenOrientation.OrientationLock.PORTRAIT_UP)',
      },
    },
    {
      name: 'js-lock-by-reference',
      library: 'react-native-orientation-locker',
      evidence: {
        file: 'src/App.tsx',
        line: 6,
        column: 43,
        setting: 'lockToPortrait',
        value: 'used as a value: onPress={Orientation.lockToPortrait}',
      },
    },
  ];
  for (const c of cases) {
    const findings = run(c.name);
    assert.equal(findings.length, 2, c.name);
    assert.equal(
      findings.some((f) => f.confidence === 'sure'),
      false,
      c.name,
    );
    const a = findings.find((f) => f.title === MAY_LOCK_TITLE);
    assert.ok(a, c.name);
    assert.equal(a.rank, 'high', c.name);
    assert.equal(a.confidence, 'check-by-hand', c.name);
    assert.equal(a.platform, 'both', c.name);
    assert.deepEqual(a.wcag, ['1.3.4'], c.name);
    assert.equal(a.explanation, unreadExplanation(c.library), c.name);
    assert.equal(a.fix, MAY_LOCK_FIX, c.name);
    assert.deepEqual(a.evidence, [c.evidence], c.name);
    assert.equal(a.id, fingerprint(CHECK, c.evidence.file, `lock-unread:${c.library}`), c.name);
    libraryFinding(findings, c.library, null);
  }
});

test('a check-by-hand lock finding says "may lock" in its title and "Check whether" in its fix', () => {
  for (const name of ['expo-lock-by-reference', 'expo-lock-variable', 'expo-lock-named-by-reference']) {
    const findings = run(name);
    const byHand = findings.filter((f) => f.wcag.includes('1.3.4') && f.confidence === 'check-by-hand');
    assert.equal(byHand.length, 1, name);
    assert.equal(byHand[0]!.title, MAY_LOCK_TITLE, name);
    assert.ok(byHand[0]!.fix.startsWith('Check whether'), name);
    assert.equal(byHand[0]!.fix, MAY_LOCK_FIX, name);
    assert.equal(findings.some((f) => f.title === LOCK_TITLE), false, name);
  }
  // The named-import case: one check-by-hand Finding A at the reference, one Finding B.
  const findings = run('expo-lock-named-by-reference');
  assert.equal(findings.length, 2);
  const a = findings.find((f) => f.title === MAY_LOCK_TITLE)!;
  assert.deepEqual(a.evidence, [
    {
      file: 'src/App.tsx',
      line: 8,
      column: 8,
      setting: 'lockAsync',
      value: 'used as a value: run(lockAsync, OrientationLock.PORTRAIT_UP)',
    },
  ]);
  libraryFinding(findings, 'expo-screen-orientation', null);
});

test('a local function with a lock method\'s name is not a finding', () => {
  assert.equal(run('local-name-not-a-lock').length, 0);
});

test('a library with a readable and an unreadable call gives two Finding A and one Finding B', () => {
  const findings = run('js-lock-mixed');
  assert.equal(findings.length, 3);
  const sure = findings.filter((f) => f.title === LOCK_TITLE && f.confidence === 'sure');
  const byHand = findings.filter((f) => f.title === MAY_LOCK_TITLE && f.confidence === 'check-by-hand');
  assert.equal(sure.length, 1);
  assert.equal(byHand.length, 1);
  assert.equal(sure[0]!.explanation, lockExplanation('expo-screen-orientation'));
  assert.deepEqual(sure[0]!.evidence, [{ file: 'src/App.tsx', line: 7, column: 4, setting: 'lockAsync' }]);
  assert.equal(byHand[0]!.explanation, unreadExplanation('expo-screen-orientation'));
  assert.deepEqual(byHand[0]!.evidence, [{ file: 'src/App.tsx', line: 8, column: 4, setting: 'lockAsync' }]);
  assert.notEqual(sure[0]!.id, byHand[0]!.id);
  libraryFinding(findings, 'expo-screen-orientation', null);
});

test('a namespace import is recognised', () => {
  const findings = run('expo-screen-orientation');
  assert.equal(findings.length, 2);
  const a = findings.find((f) => f.title === LOCK_TITLE);
  assert.ok(a);
  assert.equal(a.confidence, 'sure');
  assert.equal(a.explanation, lockExplanation('expo-screen-orientation'));
  assert.deepEqual(a.evidence, [{ file: 'src/App.tsx', line: 7, column: 4, setting: 'lockAsync' }]);
  libraryFinding(findings, 'expo-screen-orientation', null);
});

test('a named import is recognised', () => {
  const findings = run('expo-named-import');
  assert.equal(findings.length, 2);
  const a = findings.find((f) => f.title === LOCK_TITLE);
  assert.ok(a);
  assert.equal(a.confidence, 'sure');
  assert.deepEqual(a.evidence, [{ file: 'src/App.tsx', line: 7, column: 4, setting: 'lockAsync' }]);
});

function uideviceFinding(name: string, file: string, line: number, column: number): Finding {
  const findings = run(name);
  assert.equal(findings.length, 1, name);
  const f = findings[0]!;
  assert.equal(f.title, UIDEVICE_TITLE, name);
  assert.equal(f.rank, 'high', name);
  assert.equal(f.platform, 'ios', name);
  assert.deepEqual(f.wcag, ['1.3.4'], name);
  assert.equal(f.explanation, UIDEVICE_EXPLANATION, name);
  assert.equal(f.fix, UIDEVICE_FIX, name);
  assert.deepEqual(f.evidence, [{ file, line, column, setting: 'setValue:forKey: "orientation"' }], name);
  return f;
}

test('native-uidevice-objc: one sure high finding', () => {
  const f = uideviceFinding('native-uidevice-objc', 'ios/App/AppDelegate.m', 7, 28);
  assert.equal(f.confidence, 'sure');
});

test('native-uidevice-swift: one sure high finding', () => {
  const f = uideviceFinding('native-uidevice-swift', 'ios/App/AppDelegate.swift', 6, 21);
  assert.equal(f.confidence, 'sure');
});

const UIDEVICE_MAY_TITLE = 'Orientation code that iOS 27 may ignore';
const UIDEVICE_MAY_EXPLANATION =
  'This code may set the orientation through UIDevice. Each place names why the scan is not sure: the call stands in a branch for some iOS versions, or the scan did not read what it is called on. UIKit reports setting the orientation this way as unsupported and names UIWindowScene.requestGeometryUpdate(_:) in its place; on iOS 27 such a call has no effect.';

/** The one check-by-hand UIDevice finding of a fixture. */
function mayIgnoreFinding(name: string): Finding {
  const findings = run(name);
  assert.equal(findings.length, 1, name);
  const f = findings[0]!;
  assert.equal(f.title, UIDEVICE_MAY_TITLE, name);
  assert.equal(f.confidence, 'check-by-hand', name);
  assert.equal(f.rank, 'high', name);
  assert.equal(f.platform, 'ios', name);
  assert.deepEqual(f.wcag, ['1.3.4'], name);
  assert.equal(f.explanation, UIDEVICE_MAY_EXPLANATION, name);
  assert.equal(f.fix, UIDEVICE_FIX, name);
  return f;
}

test('native-if-available: check by hand, "in a version branch", the title says "may ignore"', () => {
  const f = mayIgnoreFinding('native-if-available');
  assert.deepEqual(f.evidence, [
    { file: 'ios/App/AppDelegate.swift', line: 7, column: 21, setting: 'setValue:forKey: "orientation"', value: 'in a version branch' },
  ]);
});

test('native-setvalue-other-object: setValue forKey "orientation" on a dictionary and on UserDefaults is no finding', () => {
  assert.deepEqual(run('native-setvalue-other-object'), []);
});

test('native-uidevice-two-lines: UIDevice on the line above is sure', () => {
  const f = uideviceFinding('native-uidevice-two-lines', 'ios/App/AppDelegate.m', 8, 6);
  assert.equal(f.confidence, 'sure');
});

test('native-uidevice-variable: a variable as receiver in a file that names UIDevice is check by hand, "receiver not read", the title says "may ignore"', () => {
  const f = mayIgnoreFinding('native-uidevice-variable');
  assert.deepEqual(f.evidence, [
    { file: 'ios/App/AppDelegate.swift', line: 6, column: 9, setting: 'setValue:forKey: "orientation"', value: 'receiver not read' },
  ]);
});

test('native-statusbar-local: a local constant named statusBarOrientation is no finding', () => {
  assert.deepEqual(run('native-statusbar-local'), []);
});

test('native-statusbar-other-receiver: a member access without UIApplication on the line is check by hand', () => {
  const findings = run('native-statusbar-other-receiver');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'Possibly deprecated statusBarOrientation in native code');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.rank, 'medium');
  assert.equal(f.platform, 'ios');
  assert.deepEqual(f.wcag, []);
  assert.equal(
    f.explanation,
    "These lines read or set a statusBarOrientation, and the scan did not read on what. UIApplication.statusBarOrientation is deprecated since iOS 13; Apple names the window scene's orientation in its place.",
  );
  assert.equal(f.fix, 'Read the orientation from the window scene in place of statusBarOrientation.');
  assert.equal(f.evidence.length, 1);
  assert.equal(f.evidence[0]!.file, 'ios/App/AppDelegate.swift');
  assert.equal(f.evidence[0]!.line, 7);
});

test('native-statusbar: one sure medium finding with its own title', () => {
  const findings = run('native-statusbar');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'Deprecated statusBarOrientation in native code');
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'ios');
  assert.deepEqual(f.wcag, []);
  assert.equal(
    f.explanation,
    "UIApplication.statusBarOrientation is deprecated since iOS 13; Apple names the window scene's orientation in its place.",
  );
  assert.equal(f.fix, 'Read the orientation from the window scene in place of statusBarOrientation.');
  assert.deepEqual(f.evidence, [
    { file: 'ios/App/AppDelegate.m', line: 7, column: 69, setting: 'statusBarOrientation' },
  ]);
});

test('orientation text in comments and strings of a native file is not a finding', () => {
  assert.equal(run('native-in-comment').length, 0);
});

test('a sure lock finding is titled "Code that locks the orientation" and its explanation begins "The code calls"', () => {
  const a = run('js-lock-conditional').find((f) => f.confidence === 'sure' && f.evidence[0]?.setting === 'lockToPortrait');
  assert.ok(a);
  assert.equal(a.title, 'Code that locks the orientation');
  assert.ok(a.explanation.startsWith('The code calls '));
  // The check-by-hand Finding A keeps its title.
  assert.ok(run('expo-lock-variable').some((f) => f.title === MAY_LOCK_TITLE));
});

test('js-lock-no-lock-file: Finding B names 1.7.0', () => {
  libraryFinding(run('js-lock-no-lock-file'), 'react-native-orientation-locker', '1.7.0');
});

test('js-lock-range-no-lock-file: Finding B says "(version not read)" and nowhere "unknown"', () => {
  const findings = run('js-lock-range-no-lock-file');
  const b = libraryFinding(findings, 'react-native-orientation-locker', null);
  assert.ok(b.explanation.includes('react-native-orientation-locker (version not read)'));
  for (const f of findings) assert.equal(JSON.stringify(f).includes('unknown'), false, f.title);
});

test('native-statusbar-in-branch: statusBarOrientation with UIApplication on the line inside a version branch is in the sure finding "Deprecated statusBarOrientation in native code"', () => {
  const findings = run('native-statusbar-in-branch');
  const f = findings.find((x) => x.title === 'Deprecated statusBarOrientation in native code');
  assert.ok(f, JSON.stringify(findings.map((x) => x.title)));
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(
    f.evidence.map((e) => `${e.file}:${e.line}`),
    ['ios/App/AppDelegate.swift:7'],
  );
});

// A sure UIDevice place needs UIDevice as the call's own receiver

const SET_VALUE = 'setValue:forKey: "orientation"';

test('native-uidevice-neighbour: no sure place; the Swift and Objective-C places on a dictionary and on UserDefaults are check by hand with "receiver not read"', () => {
  const f = mayIgnoreFinding('native-uidevice-neighbour');
  assert.deepEqual(f.evidence, [
    { file: 'ios/App/Params.m', line: 9, column: 10, setting: SET_VALUE, value: 'receiver not read' },
    { file: 'ios/App/Params.swift', line: 6, column: 9, setting: SET_VALUE, value: 'receiver not read' },
    { file: 'ios/App/Params.swift', line: 7, column: 60, setting: SET_VALUE, value: 'receiver not read' },
  ]);
});

/** The findings of this check for a copy of `name` whose native file `rel` holds `text`. */
function runWithNative(name: string, rel: string, text: string): Finding[] {
  const base = tempDir('mm-scanner-uidevice-');
  const app = join(base, 'app');
  try {
    cpSync(fixture(CHECK, name), app, { recursive: true });
    writeFileSync(join(app, rel), text);
    return scan({ root: app, now: new Date(0) }).findings.filter((f) => f.check === CHECK);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test('UIDevice.current.setValue over two lines is sure', () => {
  const findings = runWithNative(
    'native-uidevice-swift',
    'ios/App/AppDelegate.swift',
    'import UIKit\n\nfunc showPortrait() {\n  UIDevice.current\n    .setValue(UIInterfaceOrientation.portrait.rawValue, forKey: "orientation")\n}\n',
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.title, UIDEVICE_TITLE);
  assert.equal(findings[0]!.confidence, 'sure');
  assert.deepEqual(findings[0]!.evidence, [{ file: 'ios/App/AppDelegate.swift', line: 5, column: 5, setting: SET_VALUE }]);
});

test('[[UIDevice currentDevice] setValue:… forKey:@"orientation"] is sure; [device setValue:… forKey:@"orientation"] in a file that names UIDevice is check by hand', () => {
  const sure = runWithNative(
    'native-uidevice-objc',
    'ios/App/AppDelegate.m',
    '#import "AppDelegate.h"\n\n@implementation AppDelegate\n\n- (void)showPortrait\n{\n  [ [UIDevice   currentDevice]\n    setValue:@(UIInterfaceOrientationPortrait) forKey:@"orientation"];\n}\n\n@end\n',
  );
  assert.equal(sure.length, 1);
  assert.equal(sure[0]!.confidence, 'sure');
  assert.deepEqual(sure[0]!.evidence, [{ file: 'ios/App/AppDelegate.m', line: 8, column: 4, setting: SET_VALUE }]);

  const byHand = runWithNative(
    'native-uidevice-objc',
    'ios/App/AppDelegate.m',
    '#import "AppDelegate.h"\n\n@implementation AppDelegate\n\n- (void)showPortrait\n{\n  UIDevice *device = [UIDevice currentDevice];\n  [device setValue:@(UIInterfaceOrientationPortrait) forKey:@"orientation"];\n}\n\n@end\n',
  );
  assert.equal(byHand.length, 1);
  assert.equal(byHand[0]!.title, UIDEVICE_MAY_TITLE);
  assert.equal(byHand[0]!.confidence, 'check-by-hand');
  assert.deepEqual(byHand[0]!.evidence, [
    { file: 'ios/App/AppDelegate.m', line: 8, column: 10, setting: SET_VALUE, value: 'receiver not read' },
  ]);
});

// No iOS library finding when the app has no iOS platform

const IOS_NOTE = { what: 'ios', reason: 'the app has no ios folder; the iOS checks were not run' };

test('js-lock-android-only: a bare app without an ios folder gets no library finding from package.json; the ios note stands; the lock call stays', () => {
  const report = scan({ root: fixture(CHECK, 'js-lock-android-only'), now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === CHECK);
  assert.equal(
    findings.some((f) => f.title.startsWith('Check how ')),
    false,
  );
  assert.equal(
    findings.some((f) => f.evidence.some((e) => e.file === 'package.json')),
    false,
  );
  assert.deepEqual(
    report.notChecked.filter((n) => n.what === 'ios'),
    [IOS_NOTE],
  );
  assert.deepEqual(
    findings.map((f) => f.title),
    [LOCK_TITLE],
  );
  assert.equal(findings[0]!.explanation, lockExplanation('react-native-orientation-locker'));
});

test('js-lock-with-ios: the same app with an ios folder gets the library finding as before', () => {
  const findings = run('js-lock-with-ios');
  assert.deepEqual(
    findings.map((f) => f.title).sort(),
    [LOCK_TITLE, 'Check how react-native-orientation-locker sets the orientation on iOS'].sort(),
  );
  libraryFinding(findings, 'react-native-orientation-locker', '1.7.0');
});

test('js-lock-expo-no-native: an Expo app without native folders gets the library finding as before', () => {
  const findings = run('js-lock-expo-no-native');
  assert.deepEqual(
    findings.map((f) => f.title).sort(),
    [LOCK_TITLE, 'Check how react-native-orientation-locker sets the orientation on iOS'].sort(),
  );
  libraryFinding(findings, 'react-native-orientation-locker', '1.7.0');
});
