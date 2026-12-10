import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scan } from '../src/scan.ts';
import type { CheckId, Finding, Report } from '../src/types.ts';
import { fixture, tempDir } from './helpers.ts';

const IOS = 'ios-orientation-locked';
const LARGE = 'large-screen-locked';
const WCAG_ONLY =
  'WCAG 1.3.4 allows restricting orientation only where one orientation is essential; only your team can judge that.';
const WCAG_SENTENCE =
  WCAG_ONLY +
  ' On iPhone Duo this lock holds on the outer display only: on the inner display an app built with the iOS 27 SDK gets a wide window and turns with the device, so the screens have to work in the other orientations.';
const AT_36 =
  'On large screens (tablets, unfolded foldables) Android 16 ignores this for apps targeting API 36; the layout must work without it.';
const AT_36_OPT_OUT =
  "The app opts out of Android 16's large-screen behaviour. Android 17 removes this opt-out for apps that target API 37.";
const BELOW_36 = 'Apps that target API 36 or later lose this lock on large screens (tablets, unfolded foldables).';
const LOCK_IGNORED_36 =
  'Your app targets API level 36, so on tablets and unfolded foldables with Android 16 or later this lock is already ignored.';
const LOCK_OPT_OUT =
  'Your app opts out of this with PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY; at target API level 37 the opt-out is gone.';
const MANIFEST = 'android/app/src/main/AndroidManifest.xml';
const PLIST = 'ios/App/Info.plist';
const ORIENTATION_FIX = `Remove android:screenOrientation from .MainActivity in ${MANIFEST} and make the screens work in both orientations, or record in .mobile-modernizer.yml why one orientation is essential.`;

function run(check: CheckId, name: string): { report: Report; findings: Finding[] } {
  const report = scan({ root: fixture(check, name), now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === check);
  for (const f of findings) {
    assert.equal(typeof f.fix, 'string', f.title);
    assert.ok(f.fix.length > 0, f.title);
    if (f.platform === 'android') assert.equal(f.storeDate, 'play-target-37', f.title);
    else assert.equal(f.storeDate, undefined, f.title);
  }
  return { report, findings };
}

function iosFix(key: string): string {
  return `Add the other orientations to ${key} in ${PLIST} and make the screens work in them, or record in .mobile-modernizer.yml why one orientation is essential.`;
}

// Check 1: ios-orientation-locked

test('portrait-only: one sure high iPhone finding at the key', () => {
  const { findings } = run(IOS, 'portrait-only');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'iPhone is limited to portrait');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'ios');
  assert.deepEqual(f.wcag, ['1.3.4']);
  assert.equal(f.explanation, WCAG_SENTENCE);
  assert.equal(f.fix, iosFix('UISupportedInterfaceOrientations'));
  assert.deepEqual(f.evidence, [
    { file: PLIST, line: 7, setting: 'UISupportedInterfaceOrientations', value: 'UIInterfaceOrientationPortrait' },
  ]);
});

test('the iPhone explanation names the outer and the inner display of iPhone Duo', () => {
  const { findings } = run(IOS, 'portrait-only');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.explanation, WCAG_SENTENCE);
  assert.ok(findings[0]!.explanation.includes('outer display'));
  assert.ok(findings[0]!.explanation.includes('inner display'));
});

test('the iPad explanation is the WCAG sentence alone', () => {
  const { findings } = run(IOS, 'ipad-differs');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.explanation, WCAG_ONLY);
});

test('no explanation says "show the app in the locked orientation"', () => {
  const cases = [
    'portrait-only',
    'ipad-differs',
    'ipad-inherits',
    'iphone-only-family',
    'expo-static-portrait',
    'expo-with-native-portrait',
  ];
  let seen = 0;
  for (const name of cases) {
    for (const f of run(IOS, name).findings) {
      seen++;
      assert.equal(f.explanation.includes('show the app in the locked orientation'), false, name);
    }
  }
  assert.ok(seen >= cases.length);
});

test('all-four, key-missing and extension-locked-app-free: no finding', () => {
  for (const name of ['all-four', 'key-missing', 'extension-locked-app-free']) {
    const { findings } = run(IOS, name);
    assert.equal(findings.length, 0, name);
  }
});

test('ipad-differs: one iPad finding limited to landscape', () => {
  const { findings } = run(IOS, 'ipad-differs');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'iPad is limited to landscape');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.wcag, ['1.3.4']);
  assert.equal(f.fix, iosFix('UISupportedInterfaceOrientations~ipad'));
  assert.deepEqual(f.evidence, [
    {
      file: PLIST,
      line: 14,
      setting: 'UISupportedInterfaceOrientations~ipad',
      value: 'UIInterfaceOrientationLandscapeLeft, UIInterfaceOrientationLandscapeRight',
    },
  ]);
});

test('iphone-only-family: the iPad list is not reported for an iPhone-only app', () => {
  const { findings } = run(IOS, 'iphone-only-family');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.title, 'iPhone is limited to portrait');
  assert.equal(findings[0]!.evidence[0]!.line, 7);
});

test('ipad-inherits: without a ~ipad list the base list applies to iPad', () => {
  const { findings } = run(IOS, 'ipad-inherits');
  assert.equal(findings.length, 2);
  const iphone = findings.find((f) => f.title.startsWith('iPhone'));
  const ipad = findings.find((f) => f.title.startsWith('iPad'));
  assert.ok(iphone && ipad);
  assert.equal(ipad.title, 'iPad is limited to portrait');
  assert.equal(ipad.confidence, 'sure');
  assert.equal(ipad.explanation, WCAG_ONLY);
  assert.equal(iphone.explanation, WCAG_SENTENCE);
  assert.equal(ipad.fix, iosFix('UISupportedInterfaceOrientations'));
  assert.deepEqual(ipad.evidence, [
    {
      file: PLIST,
      line: 7,
      setting: 'UISupportedInterfaceOrientations',
      value:
        'UIInterfaceOrientationPortrait, UIInterfaceOrientationPortraitUpsideDown (applies to iPad: no ~ipad list)',
    },
  ]);
  assert.notEqual(iphone.id, ipad.id);
});

test('expo-static-portrait: one finding for both platforms with Expo evidence', () => {
  const { findings } = run(IOS, 'expo-static-portrait');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.platform, 'both');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.wcag, ['1.3.4']);
  assert.equal(f.explanation, WCAG_SENTENCE);
  assert.equal(
    f.fix,
    'Set orientation to "default" in app.json and make the screens work in both orientations, or record in .mobile-modernizer.yml why one orientation is essential.',
  );
  assert.deepEqual(f.evidence, [{ file: 'app.json', line: 5, setting: 'expo.orientation', value: 'portrait' }]);
});

test('expo-dynamic: no finding, not checked with the plugins named', () => {
  const { report, findings } = run(IOS, 'expo-dynamic');
  assert.equal(findings.length, 0);
  assert.deepEqual(
    report.notChecked.filter((n) => n.what === 'app.config.js'),
    [{ what: 'app.config.js', reason: 'dynamic Expo config: orientation not read; plugins: expo-screen-orientation' }],
  );
});

test('expo-orientation-from-code: no finding, one not checked with the expression', () => {
  const { report, findings } = run(IOS, 'expo-orientation-from-code');
  assert.equal(findings.length, 0);
  assert.deepEqual(
    report.notChecked.filter((n) => n.what === 'app.config.js'),
    [{ what: 'app.config.js', reason: 'orientation is set in code: ORIENTATION' }],
  );
});

// Check 2: large-screen-locked

function orientationFinding(name: string): Finding {
  const { findings } = run(LARGE, name);
  assert.equal(findings.length, 1, name);
  const f = findings[0]!;
  assert.equal(f.rank, 'high', name);
  assert.equal(f.platform, 'android', name);
  assert.deepEqual(f.wcag, ['1.3.4'], name);
  assert.equal(f.fix, ORIENTATION_FIX, name);
  return f;
}

test('android-portrait-target35: sure, explanation for a target below 36', () => {
  const f = orientationFinding('android-portrait-target35');
  assert.equal(f.confidence, 'sure');
  assert.ok(f.explanation.endsWith(BELOW_36), f.explanation);
  assert.deepEqual(f.evidence, [
    { file: MANIFEST, line: 12, setting: 'android:screenOrientation', value: 'portrait' },
  ]);
});

test('android-portrait-target36: sure, explanation for target 36', () => {
  const f = orientationFinding('android-portrait-target36');
  assert.equal(f.confidence, 'sure');
  assert.ok(f.explanation.endsWith(LOCK_IGNORED_36), f.explanation);
  assert.equal(f.evidence[0]!.line, 12);
});

test('android-portrait-target36-optout: the opt-out sentence', () => {
  const f = orientationFinding('android-portrait-target36-optout');
  assert.equal(f.confidence, 'sure');
  assert.ok(f.explanation.endsWith(LOCK_OPT_OUT), f.explanation);
  assert.equal(f.evidence[0]!.line, 15);
});

test('gradle-unresolved: check by hand with the expression', () => {
  const f = orientationFinding('gradle-unresolved');
  assert.equal(f.confidence, 'check-by-hand');
  assert.ok(
    f.explanation.endsWith('Target SDK could not be read: rootProject.ext.targetSdkVersion'),
    f.explanation,
  );
});

test('resizeable-false: medium, no WCAG', () => {
  const { findings } = run(LARGE, 'resizeable-false');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'android');
  assert.deepEqual(f.wcag, []);
  assert.ok(f.explanation.endsWith(AT_36), f.explanation);
  assert.equal(
    f.fix,
    `Remove android:resizeableActivity from .MainActivity in ${MANIFEST} and check the screens in split screen and on a tablet.`,
  );
  assert.deepEqual(f.evidence, [
    { file: MANIFEST, line: 12, setting: 'android:resizeableActivity', value: 'false' },
  ]);
});

test('android-orientation-placeholder: check by hand with the value as written', () => {
  const f = orientationFinding('android-orientation-placeholder');
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [
    { file: MANIFEST, line: 12, setting: 'android:screenOrientation', value: '${orientation}' },
  ]);
});

test('android-portrait-game: sure, none of the large-screen sentences', () => {
  const f = orientationFinding('android-portrait-game');
  assert.equal(f.confidence, 'sure');
  for (const s of [AT_36, AT_36_OPT_OUT, BELOW_36]) assert.equal(f.explanation.includes(s), false);
  assert.equal(f.explanation.includes('Target SDK'), false);
  assert.equal(f.evidence[0]!.line, 13);
});

test('android-orientation-unspecified: fullSensor is not a finding', () => {
  const { findings } = run(LARGE, 'android-orientation-unspecified');
  assert.equal(findings.length, 0);
});

test('uirequiresfullscreen: medium, sure, iOS', () => {
  const { findings } = run(LARGE, 'uirequiresfullscreen');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'ios');
  assert.deepEqual(f.wcag, []);
  assert.equal(f.explanation, 'Deprecated since iPadOS 26; from iPadOS 27 it no longer prevents resizing (Apple TN3192).');
  assert.equal(
    f.fix,
    `Remove UIRequiresFullScreen from ${PLIST} and check the app in Split View and Stage Manager on iPad.`,
  );
  assert.deepEqual(f.evidence, [{ file: PLIST, line: 14, setting: 'UIRequiresFullScreen', value: 'true' }]);
});

test('the orientation explanation says "asks Android to keep"', () => {
  const f = orientationFinding('android-portrait-target36');
  assert.ok(
    f.explanation.startsWith(
      'android:screenOrientation="portrait" asks Android to keep the activity in one orientation. WCAG 1.3.4 allows restricting orientation only where one orientation is essential; only your team can judge that. ',
    ),
    f.explanation,
  );
});

test('the aspect-ratio explanations say "asks Android to limit"', () => {
  const cases = [
    {
      name: 'max-aspect-ratio',
      setting: 'android:maxAspectRatio',
      value: '2.1',
      sentence:
        'android:maxAspectRatio="2.1" asks Android to limit how wide the activity is drawn and to letterbox it on wider screens.',
    },
    {
      name: 'min-aspect-ratio',
      setting: 'android:minAspectRatio',
      value: '1.33',
      sentence:
        'android:minAspectRatio="1.33" asks Android to limit how close to square the activity is drawn and to letterbox it on squarer screens, such as unfolded foldables.',
    },
  ];
  for (const c of cases) {
    const { findings } = run(LARGE, c.name);
    assert.equal(findings.length, 1, c.name);
    const f = findings[0]!;
    assert.equal(f.rank, 'medium', c.name);
    assert.equal(f.confidence, 'sure', c.name);
    assert.equal(f.explanation, `${c.sentence} ${AT_36}`, c.name);
    assert.deepEqual(f.evidence, [{ file: MANIFEST, line: 12, setting: c.setting, value: c.value }], c.name);
  }
});

const EXPO_SENTENCE =
  ' If your team regenerates ios and android with expo prebuild, make the same change in app.json too.';

test('an app with native folders and an Expo config gets the Expo sentence in the fix', () => {
  const orientation = run(IOS, 'expo-with-native-portrait');
  assert.equal(orientation.report.app.kind, 'expo-with-native');
  assert.equal(orientation.findings.length, 1);
  assert.equal(orientation.findings[0]!.title, 'iPhone is limited to portrait');
  assert.equal(orientation.findings[0]!.fix, iosFix('UISupportedInterfaceOrientations') + EXPO_SENTENCE);

  const fullScreen = run(LARGE, 'expo-with-native-fullscreen');
  assert.equal(fullScreen.report.app.kind, 'expo-with-native');
  assert.equal(fullScreen.findings.length, 1);
  assert.equal(
    fullScreen.findings[0]!.fix,
    `Remove UIRequiresFullScreen from ${PLIST} and check the app in Split View and Stage Manager on iPad.` +
      EXPO_SENTENCE,
  );
});

test("a bare app's fix has no Expo sentence", () => {
  const { report, findings } = run(IOS, 'portrait-only');
  assert.equal(report.app.kind, 'bare');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.fix.includes('Expo'), false);
});

test('Android findings are listed under play-target-37 in the store dates', () => {
  const { report, findings } = run(LARGE, 'android-portrait-target36');
  const row = report.storeDates.find((d) => d.id === 'play-target-37');
  assert.deepEqual(row?.findings, [findings[0]!.id]);
  assert.equal(row?.app, 'targets API 36');
});

// ios-orientation-locked next to the app delegate's orientations method

const DELEGATE_FIX =
  'Read what the method returns. If it limits the app to one orientation and that is not essential, support both orientations; if it is essential, record the reason in .mobile-modernizer.yml.';

function delegateExplanation(device: string, nativeFile: string): string {
  return `${PLIST} lists only portrait orientations for ${device}, and ${nativeFile} implements application(_:supportedInterfaceOrientationsFor:). While the app runs, UIKit takes the app's orientations from that method, not from the list. WCAG 1.3.4 allows restricting orientation only where one orientation is essential; only your team can judge that.`;
}

for (const [name, nativeFile, line] of [
  ['plist-locked-delegate-swift', 'ios/App/AppDelegate.swift', 9],
  ['plist-locked-delegate-objc', 'ios/App/AppDelegate.m', 6],
] as const) {
  test(`${name}: a portrait-only plist next to the delegate's orientations method is check by hand, the title says "may be limited", the evidence names the plist and the native file`, () => {
    const { findings } = run(IOS, name);
    assert.equal(findings.length, 2);
    const iphone = findings.find((f) => f.title.startsWith('iPhone'));
    const ipad = findings.find((f) => f.title.startsWith('iPad'));
    assert.ok(iphone && ipad);
    assert.equal(iphone.title, 'iPhone may be limited to portrait');
    assert.equal(ipad.title, 'iPad may be limited to portrait');
    const method = { file: nativeFile, line, setting: 'application(_:supportedInterfaceOrientationsFor:)' };
    for (const [f, device] of [[iphone, 'iPhone'], [ipad, 'iPad']] as const) {
      assert.equal(f.confidence, 'check-by-hand', device);
      assert.equal(f.rank, 'high', device);
      assert.equal(f.platform, 'ios', device);
      assert.deepEqual(f.wcag, ['1.3.4'], device);
      assert.equal(f.explanation, delegateExplanation(device, nativeFile), device);
      assert.equal(f.fix, DELEGATE_FIX, device);
    }
    assert.deepEqual(iphone.evidence, [
      { file: PLIST, line: 7, setting: 'UISupportedInterfaceOrientations', value: 'UIInterfaceOrientationPortrait' },
      method,
    ]);
    assert.deepEqual(ipad.evidence, [
      {
        file: PLIST,
        line: 7,
        setting: 'UISupportedInterfaceOrientations',
        value: 'UIInterfaceOrientationPortrait (applies to iPad: no ~ipad list)',
      },
      method,
    ]);
  });
}

test('plist-locked-delegate-in-comment: the method\'s name in a comment and in a string leaves the finding sure', () => {
  const { findings } = run(IOS, 'plist-locked-delegate-in-comment');
  assert.equal(findings.length, 2);
  for (const f of findings) {
    assert.equal(f.confidence, 'sure', f.title);
    assert.ok(f.title.endsWith('is limited to portrait'), f.title);
    assert.equal(f.evidence.length, 1, f.title);
  }
});

// The app delegate is searched whatever the config file's ignore says

for (const [name, pattern] of [
  ['delegate-ignored-folder', 'ios/**'],
  ['delegate-ignored-name', 'AppDelegate.swift'],
] as const) {
  test(`${name}: the plist finding is check by hand, "iPhone may be limited to portrait", the evidence names AppDelegate.swift; summary.excluded still names the pattern`, () => {
    const { report, findings } = run(IOS, name);
    assert.equal(findings.length, 2);
    const iphone = findings.find((f) => f.title.startsWith('iPhone'));
    assert.ok(iphone);
    assert.equal(iphone.title, 'iPhone may be limited to portrait');
    assert.equal(iphone.confidence, 'check-by-hand');
    assert.equal(iphone.explanation, delegateExplanation('iPhone', 'ios/App/AppDelegate.swift'));
    assert.deepEqual(iphone.evidence[1], {
      file: 'ios/App/AppDelegate.swift',
      line: 9,
      setting: 'application(_:supportedInterfaceOrientationsFor:)',
    });
    for (const f of findings) assert.equal(f.confidence, 'check-by-hand', f.title);
    assert.ok(report.summary.excluded.some((x) => x.what === pattern), JSON.stringify(report.summary.excluded));
  });
}

const SKIP_UNREADABLE = 'this process can read a file of mode 000 (an administrator can); the test needs one it cannot read';

/** A copy of a fixture in a temporary folder; `body` gets the copy's path. The copy is removed after. */
function withCopy(check: string, name: string, body: (app: string) => void): void {
  const base = tempDir('mm-scanner-orientation-');
  const app = join(base, 'app');
  try {
    cpSync(fixture(check, name), app, { recursive: true });
    body(app);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

/** True when this process cannot read a file of mode 000 in `dir`. */
function unreadableFilesExist(dir: string): boolean {
  const probe = join(dir, 'probe.txt');
  writeFileSync(probe, 'probe');
  chmodSync(probe, 0o000);
  let readable = true;
  try {
    readFileSync(probe);
  } catch {
    readable = false;
  }
  chmodSync(probe, 0o644);
  rmSync(probe);
  return !readable;
}

const DELEGATE_SWIFT = `import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
    return .all
  }
}
`;

test('delegate-unreadable: the plist finding is check by hand with the explanation of an unreadable file; the evidence has the item with setting "not read"; the note "could not read: EACCES" stands as before', (t) => {
  withCopy(IOS, 'delegate-unreadable', (app) => {
    if (!unreadableFilesExist(app)) {
      t.skip(SKIP_UNREADABLE);
      return;
    }
    const delegate = join(app, 'ios/App/AppDelegate.swift');
    writeFileSync(delegate, DELEGATE_SWIFT);
    chmodSync(delegate, 0o000);
    try {
      const report = scan({ root: app, now: new Date(0) });
      const findings = report.findings.filter((f) => f.check === IOS);
      assert.equal(findings.length, 2);
      const iphone = findings.find((f) => f.title.startsWith('iPhone'));
      assert.ok(iphone);
      assert.equal(iphone.title, 'iPhone may be limited to portrait');
      assert.equal(iphone.confidence, 'check-by-hand');
      assert.equal(iphone.rank, 'high');
      assert.deepEqual(iphone.wcag, ['1.3.4']);
      assert.equal(
        iphone.explanation,
        "ios/App/Info.plist lists only portrait orientations for iPhone, and the scan could not read ios/App/AppDelegate.swift, which may implement application(_:supportedInterfaceOrientationsFor:). While the app runs, UIKit takes the app's orientations from that method when the app implements it. WCAG 1.3.4 allows restricting orientation only where one orientation is essential; only your team can judge that.",
      );
      assert.equal(
        iphone.fix,
        'Check whether ios/App/AppDelegate.swift implements the method and what it returns. If the app is limited to one orientation and that is not essential, support both orientations; if it is essential, record the reason in .mobile-modernizer.yml.',
      );
      assert.deepEqual(iphone.evidence, [
        { file: PLIST, line: 7, setting: 'UISupportedInterfaceOrientations', value: 'UIInterfaceOrientationPortrait' },
        { file: 'ios/App/AppDelegate.swift', setting: 'not read' },
      ]);
      for (const f of findings) assert.equal(f.confidence, 'check-by-hand', f.title);
      assert.deepEqual(
        report.notChecked.filter((n) => n.what === 'ios/App/AppDelegate.swift'),
        [{ what: 'ios/App/AppDelegate.swift', reason: 'could not read: EACCES' }],
      );
    } finally {
      chmodSync(delegate, 0o644);
    }
  });
});

test('orientation-code-outdated still follows ignore', () => {
  withCopy('orientation-code-outdated', 'native-uidevice-swift', (app) => {
    const before = scan({ root: app, now: new Date(0) }).findings.filter((f) => f.check === 'orientation-code-outdated');
    assert.equal(before.length, 1);
    writeFileSync(join(app, '.mobile-modernizer.yml'), 'ignore:\n  - AppDelegate.swift\n');
    const report = scan({ root: app, now: new Date(0) });
    assert.deepEqual(report.findings.filter((f) => f.check === 'orientation-code-outdated'), []);
    assert.ok(report.summary.excluded.some((x) => x.what === 'AppDelegate.swift'));
  });
});
