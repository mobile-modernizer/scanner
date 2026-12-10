import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readAndroid } from '../src/model/android.ts';
import { scan } from '../src/scan.ts';
import type { CheckId, Finding, Report } from '../src/types.ts';
import { fixture, tempDir } from './helpers.ts';

const SDK = 'android-target-sdk';
const EDGE = 'android-edge-to-edge-opt-out';
const RESIZE = 'android-restarts-on-resize';
const GRADLE = 'android/app/build.gradle';
const MANIFEST = 'android/app/src/main/AndroidManifest.xml';
const STYLES = 'android/app/src/main/res/values/styles.xml';
const OPT_OUT = 'android:windowOptOutEdgeToEdgeEnforcement';

const SDK_EXPLANATION =
  'Since 31 August 2026 new apps and app updates on Google Play must target API level 36 or higher (Wear OS, TV, Automotive and XR apps have other levels).';
const EDGE_EXPLANATION =
  'android:windowOptOutEdgeToEdgeEnforcement lets an app that targets API 35 opt out of edge-to-edge. For apps that target API 36 it is deprecated and disabled on Android 16.';
const EDGE_FIX = `Handle the window insets on every screen (safe-area insets), then remove the attribute from ${STYLES}.`;

function run(check: CheckId, name: string, root = fixture(check, name)): { report: Report; findings: Finding[] } {
  const report = scan({ root, now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === check);
  for (const f of findings) {
    assert.equal(typeof f.fix, 'string', f.title);
    assert.ok(f.fix.length > 0, f.title);
    assert.equal(f.platform, 'android', f.title);
    assert.deepEqual(f.wcag, [], f.title);
  }
  return { report, findings };
}

test('the Android store checks are registered in the order of CheckId', () => {
  const ids = ALL_CHECKS.map((c) => c.id);
  const at = ids.indexOf(SDK);
  assert.equal(ids[at - 1], 'ios-deployment-target');
  assert.deepEqual(ids.slice(at, at + 3), [SDK, EDGE, RESIZE]);
});

// android-target-sdk

test('target-34: sure, high, at the target SDK line', () => {
  const { report, findings } = run(SDK, 'target-34');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'Target SDK 34 is below 36');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.storeDate, 'play-target-36');
  assert.equal(f.explanation, SDK_EXPLANATION);
  assert.equal(
    f.fix,
    `Raise the target SDK in ${GRADLE} to 36 or higher and test the behaviour changes of each Android version in between.`,
  );
  assert.deepEqual(f.evidence, [{ file: GRADLE, line: 10, setting: 'targetSdkVersion', value: '34' }]);
  assert.deepEqual(report.storeDates.find((d) => d.id === 'play-target-36')?.findings, [f.id]);
});

test('no-target-line gives the note and no finding', () => {
  const { report, findings } = run(SDK, 'no-target-line');
  assert.equal(findings.length, 0);
  assert.deepEqual(
    report.notChecked.filter((n) => n.what === 'android target sdk'),
    [{ what: 'android target sdk', reason: `the target SDK was not found in ${GRADLE}` }],
  );
});

test('target-36: nothing', () => {
  assert.equal(run(SDK, 'target-36').findings.length, 0);
});

test('target-unresolved: check by hand with the expression as written', () => {
  const { findings } = run(SDK, 'target-unresolved');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The target SDK could not be read');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.storeDate, 'play-target-36');
  assert.equal(
    f.explanation,
    'The target SDK is set to libs.versions.targetSdk.get().toInteger(), which the scan cannot resolve.',
  );
  assert.equal(
    f.fix,
    'Raise the target SDK in android/app/build.gradle.kts to 36 or higher and test the behaviour changes of each Android version in between.',
  );
  assert.deepEqual(f.evidence, [
    {
      file: 'android/app/build.gradle.kts',
      line: 12,
      setting: 'targetSdk',
      value: 'libs.versions.targetSdk.get().toInteger()',
    },
  ]);
});

const DIFFERS_TITLE = 'The target SDK differs inside the build file';

function differsExplanation(values: string): string {
  return `${GRADLE} sets the target SDK in 2 places with different values (${values}); which one holds depends on the build variant. Since 31 August 2026 new apps and app updates on Google Play must target API level 36 or higher (Wear OS, TV, Automotive and XR apps have other levels).`;
}

for (const [name, lines] of [
  ['flavour-first', [11, 18]],
  ['flavour-last', [10, 18]],
] as const) {
  test(`${name}: 34 in a flavour and 36 in defaultConfig are check by hand, the title says "differs", two evidence items`, () => {
    const { findings } = run(SDK, name);
    assert.equal(findings.length, 1);
    const f = findings[0]!;
    assert.equal(f.title, DIFFERS_TITLE);
    assert.equal(f.rank, 'high');
    assert.equal(f.confidence, 'check-by-hand');
    assert.equal(f.storeDate, 'play-target-36');
    const values = name === 'flavour-first' ? '34, 36' : '36, 34';
    assert.equal(f.explanation, differsExplanation(values));
    assert.equal(
      f.fix,
      `Raise the target SDK in ${GRADLE} to 36 or higher and test the behaviour changes of each Android version in between.`,
    );
    const written = name === 'flavour-first' ? ['34', '36'] : ['36', '34'];
    assert.deepEqual(f.evidence, [
      { file: GRADLE, line: lines[0], setting: 'targetSdkVersion', value: written[0] },
      { file: GRADLE, line: lines[1], setting: 'targetSdkVersion', value: written[1] },
    ]);
  });
}

test('two-lines-same: one sure finding as before', () => {
  const { findings } = run(SDK, 'two-lines-same');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'Target SDK 34 is below 36');
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [{ file: GRADLE, line: 11, setting: 'targetSdkVersion', value: '34' }]);
});

test('two-lines-both-36-37: nothing, and the target SDK is not resolved for the other checks', () => {
  const { report, findings } = run(SDK, 'two-lines-both-36-37');
  assert.equal(findings.length, 0);
  const sdk = readAndroid(fixture(SDK, 'two-lines-both-36-37')).info?.targetSdk;
  assert.equal(sdk?.resolved, false);
  assert.equal(sdk?.value, null);
  assert.equal(sdk?.evidence.value, '37, 36');
  assert.deepEqual(sdk?.lines, [
    { value: 37, evidence: { file: GRADLE, line: 11, setting: 'targetSdkVersion', value: '37' } },
    { value: 36, evidence: { file: GRADLE, line: 18, setting: 'targetSdkVersion', value: '36' } },
  ]);
  assert.equal(report.storeDates.find((d) => d.id === 'play-target-36')?.app, null);
});

test('long-line: a line with 200,000 spaces is read in under two seconds and no evidence value is longer than 80 characters', () => {
  const spaces = ' '.repeat(200_000);
  const apps: Record<string, Record<string, string>> = {
    // Spaces inside an expression, after a value, and a line of spaces alone.
    differ: {
      'android/app/build.gradle': [
        'android {',
        '    defaultConfig {',
        `        targetSdkVersion libs.versions.target${spaces}.get()`,
        `        targetSdkVersion 34${spaces}`,
        spaces,
        '    }',
        '}',
        '',
      ].join('\n'),
    },
    // A value taken from the root build file, whose lines end in spaces too.
    'root-ext': {
      'android/app/build.gradle': `android {\n    defaultConfig {\n        targetSdkVersion rootProject.ext.targetSdkVersion${spaces}\n    }\n}\n`,
      'android/build.gradle': [
        'buildscript {',
        '    ext {',
        `        targetSdkVersion = 34${spaces}`,
        '    }',
        `    ext.compileSdkVersion = 36${spaces}`,
        `    set("minSdkVersion",${spaces}24${spaces})${spaces}`,
        `    extra["ndkVersion"] = "27"${spaces}`,
        '}',
        '',
      ].join('\n'),
    },
  };
  for (const [name, files] of Object.entries(apps)) {
    const root = tempDir();
    writeFileSync(join(root, 'package.json'), '{ "name": "example", "private": true, "dependencies": { "react-native": "0.81.4" } }\n');
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(join(root, rel, '..'), { recursive: true });
      writeFileSync(join(root, rel), text);
    }
    const started = Date.now();
    const { report } = run(SDK, name, root);
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 2000, `${name}: ${elapsed} ms`);
    for (const f of report.findings) {
      for (const e of f.evidence) assert.ok((e.value ?? '').length <= 80, `${name}: ${f.title}: ${(e.value ?? '').length}`);
      assert.ok(f.explanation.length < 1000, `${name}: ${f.title}`);
    }
    assert.ok(report.findings.some((f) => f.check === SDK), name);
  }
});

// android-edge-to-edge-opt-out

test('opt-out-target-35: sure, medium, with the target sentence', () => {
  const { findings } = run(EDGE, 'opt-out-target-35');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The app opts out of edge-to-edge');
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.storeDate, undefined);
  assert.equal(f.explanation, `${EDGE_EXPLANATION} This app targets API 35.`);
  assert.equal(f.fix, EDGE_FIX);
  assert.deepEqual(f.evidence, [{ file: STYLES, line: 5, setting: OPT_OUT, value: 'true' }]);
});

test('opt-out-target-36: sure, medium, with the target sentence', () => {
  const { findings } = run(EDGE, 'opt-out-target-36');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.confidence, 'sure');
  assert.equal(findings[0]!.explanation, `${EDGE_EXPLANATION} This app targets API 36.`);
});

test('opt-out-false: nothing', () => {
  assert.equal(run(EDGE, 'opt-out-false').findings.length, 0);
});

test('opt-out-resource: check by hand with the value as written', () => {
  const { findings } = run(EDGE, 'opt-out-resource');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The app opts out of edge-to-edge');
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.storeDate, undefined);
  assert.ok(f.explanation.startsWith(EDGE_EXPLANATION), f.explanation);
  assert.ok(f.explanation.includes('@bool/optOut'), f.explanation);
  assert.equal(f.fix, EDGE_FIX);
  assert.deepEqual(f.evidence, [{ file: STYLES, line: 5, setting: OPT_OUT, value: '@bool/optOut' }]);
});

// android-restarts-on-resize

test('template-values: nothing', () => {
  assert.equal(run(RESIZE, 'template-values').findings.length, 0);
});

test('two-missing: sure, medium, names smallestScreenSize and screenLayout in order', () => {
  const { report, findings } = run(RESIZE, 'two-missing');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'Android restarts the activity when the window changes');
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.storeDate, 'play-adaptive');
  assert.equal(
    f.explanation,
    '.MainActivity does not declare smallestScreenSize, screenLayout in android:configChanges. Android can then destroy and recreate the activity when the device folds or unfolds, or when the window is resized; what the user had open can be lost unless the app restores it.',
  );
  assert.equal(
    f.fix,
    `Add smallestScreenSize, screenLayout to android:configChanges of .MainActivity in ${MANIFEST} (React Native's template declares keyboard|keyboardHidden|orientation|screenLayout|screenSize|smallestScreenSize|uiMode), then check the screens after a fold.`,
  );
  assert.deepEqual(f.evidence, [
    {
      file: MANIFEST,
      line: 11,
      setting: 'android:configChanges',
      value: 'keyboard|keyboardHidden|orientation|screenSize|uiMode',
    },
  ]);
  assert.deepEqual(report.storeDates.find((d) => d.id === 'play-adaptive')?.findings, [f.id]);
});

test('attribute-absent: all four missing, at the activity', () => {
  const { findings } = run(RESIZE, 'attribute-absent');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.confidence, 'sure');
  assert.ok(
    f.explanation.startsWith(
      '.MainActivity does not declare orientation, screenSize, smallestScreenSize, screenLayout in android:configChanges.',
    ),
    f.explanation,
  );
  assert.deepEqual(f.evidence, [{ file: MANIFEST, line: 8, setting: 'android:configChanges', value: 'absent' }]);
});

const RESTART_WITH_ROTATION =
  'Android can then destroy and recreate the activity when the device rotates, folds or unfolds, or when the window is resized; what the user had open can be lost unless the app restores it.';
const RESTART_WITHOUT_ROTATION =
  'Android can then destroy and recreate the activity when the device folds or unfolds, or when the window is resized; what the user had open can be lost unless the app restores it.';

test('rotation-handled: with orientation and screenSize declared, the explanation does not name rotation', () => {
  const { findings } = run(RESIZE, 'rotation-handled');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(
    f.explanation,
    `.MainActivity does not declare smallestScreenSize, screenLayout in android:configChanges. ${RESTART_WITHOUT_ROTATION}`,
  );
  assert.ok(!f.explanation.includes('rotat'), f.explanation);
  assert.equal(f.title, 'Android restarts the activity when the window changes');
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.storeDate, 'play-adaptive');
  assert.equal(
    f.fix,
    `Add smallestScreenSize, screenLayout to android:configChanges of .MainActivity in ${MANIFEST} (React Native's template declares keyboard|keyboardHidden|orientation|screenLayout|screenSize|smallestScreenSize|uiMode), then check the screens after a fold.`,
  );
});

test('keyboard-only: with orientation and screenSize missing, the explanation names rotation', () => {
  const f = run(RESIZE, 'keyboard-only').findings[0]!;
  assert.equal(
    f.explanation,
    `.MainActivity does not declare orientation, screenSize, smallestScreenSize, screenLayout in android:configChanges. ${RESTART_WITH_ROTATION}`,
  );
});

test('attribute-absent: the explanation names rotation', () => {
  const f = run(RESIZE, 'attribute-absent').findings[0]!;
  assert.equal(
    f.explanation,
    `.MainActivity does not declare orientation, screenSize, smallestScreenSize, screenLayout in android:configChanges. ${RESTART_WITH_ROTATION}`,
  );
});

test('placeholder: check by hand with the value as written', () => {
  const { findings } = run(RESIZE, 'placeholder');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'Android restarts the activity when the window changes');
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.storeDate, 'play-adaptive');
  assert.ok(f.explanation.includes('${configChanges}'), f.explanation);
  assert.deepEqual(f.evidence, [
    { file: MANIFEST, line: 11, setting: 'android:configChanges', value: '${configChanges}' },
  ]);
});

test('the check-by-hand explanation of restarts on resize says "Android destroys"', () => {
  const f = run(RESIZE, 'placeholder').findings[0]!;
  assert.equal(
    f.explanation,
    '.MainActivity sets android:configChanges to ${configChanges}, which the scan cannot resolve. Without orientation, screenSize, smallestScreenSize and screenLayout in android:configChanges, Android destroys and recreates the activity on rotation, folding, unfolding or resizing; what the user had open can be lost unless the app restores it.',
  );
});

test('no-launcher: nothing', () => {
  assert.equal(run(RESIZE, 'no-launcher').findings.length, 0);
});

test('the three Android store checks give nothing for an Expo app without native folders', () => {
  for (const check of [SDK, EDGE, RESIZE] as CheckId[]) {
    const { report, findings } = run(check, '', fixture('_expo-no-native'));
    assert.equal(findings.length, 0, check);
    assert.equal(report.notChecked.filter((n) => n.what === 'native settings').length, 1, check);
  }
});
