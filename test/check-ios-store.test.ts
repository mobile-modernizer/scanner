import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { scan } from '../src/scan.ts';
import type { CheckId, Finding, Report } from '../src/types.ts';
import { fixture, tempDir } from './helpers.ts';

const SCENE = 'ios-scene-lifecycle-missing';
const DESIGN = 'ios-design-compat-key';
const TARGET = 'ios-deployment-target';
const PLIST = 'ios/App/Info.plist';
const PROJECT = 'ios/App.xcodeproj/project.pbxproj';

const SCENE_FIX = `Add UIApplicationSceneManifest with a scene configuration to ${PLIST} and move React Native's start from the app delegate to a scene delegate; forward URL and user-activity callbacks to RCTLinkingManager. React Native 0.88 has the entry points for this (its release notes of 19 October 2026).`;
const TARGET_FIX = `Raise IPHONEOS_DEPLOYMENT_TARGET in ${PROJECT} and the platform line of the Podfile to 15 or later, and check that every library supports it.`;

function run(check: CheckId, name: string, root = fixture(check, name)): { report: Report; findings: Finding[] } {
  const report = scan({ root, now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === check);
  for (const f of findings) {
    assert.equal(typeof f.fix, 'string', f.title);
    assert.ok(f.fix.length > 0, f.title);
    assert.equal(f.platform, 'ios', f.title);
    assert.deepEqual(f.wcag, [], f.title);
  }
  return { report, findings };
}

test('the iOS store checks are registered in the order of CheckId', () => {
  const ids = ALL_CHECKS.map((c) => c.id);
  const at = ids.indexOf(SCENE);
  assert.ok(at > ids.indexOf('size-read-once'));
  assert.deepEqual(ids.slice(at, at + 3), [SCENE, DESIGN, TARGET]);
});

// ios-scene-lifecycle-missing

test('manifest-missing: sure, high, the key is absent', () => {
  const { report, findings } = run(SCENE, 'manifest-missing');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The app does not declare the scene life cycle');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.storeDate, 'apple-scene');
  assert.equal(
    f.explanation,
    `${PLIST} has no UIApplicationSceneManifest. An app built with the iOS 27 SDK must use the UIKit scene life cycle, otherwise it does not launch (Apple TN3187). From April 2027 uploads to App Store Connect must be built with that SDK.`,
  );
  assert.equal(f.fix, SCENE_FIX);
  assert.deepEqual(f.evidence, [{ file: PLIST, setting: 'UIApplicationSceneManifest', value: 'absent' }]);
  assert.deepEqual(report.storeDates.find((d) => d.id === 'apple-scene')?.findings, [f.id]);
});

test('manifest-with-configuration: nothing', () => {
  assert.equal(run(SCENE, 'manifest-with-configuration').findings.length, 0);
});

test('manifest-empty-no-delegate: check by hand, high, at the key', () => {
  const { findings } = run(SCENE, 'manifest-empty-no-delegate');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The scene manifest names no scene configuration');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.storeDate, 'apple-scene');
  assert.equal(
    f.explanation,
    `UIApplicationSceneManifest in ${PLIST} holds no scene configuration, and no native file of the app implements application(_:configurationForConnecting:options:).`,
  );
  assert.equal(f.fix, SCENE_FIX);
  assert.deepEqual(f.evidence, [
    { file: PLIST, line: 7, setting: 'UIApplicationSceneManifest', value: 'no UISceneConfigurations' },
  ]);
});

test('a mention of configurationForConnecting in a comment does not silence the scene check', () => {
  const { findings } = run(SCENE, 'manifest-empty-delegate-in-comment');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The scene manifest names no scene configuration');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'check-by-hand');
});

test('manifest-empty-delegate-in-string: the word inside a string does not silence the scene check', () => {
  const { findings } = run(SCENE, 'manifest-empty-delegate-in-string');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The scene manifest names no scene configuration');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'check-by-hand');
});

test('manifest-empty-with-delegate: nothing', () => {
  assert.equal(run(SCENE, 'manifest-empty-with-delegate').findings.length, 0);
});

// ios-design-compat-key

test('key-true: sure, medium, at the key', () => {
  const { report, findings } = run(DESIGN, 'key-true');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The Liquid Glass opt-out key is set');
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.storeDate, 'apple-design-key');
  assert.equal(
    f.explanation,
    `UIDesignRequiresCompatibility is true in ${PLIST}. In an app built with the iOS 27 SDK the system ignores this key, and the app shows the new design.`,
  );
  assert.equal(f.fix, `Build with Xcode 27, look at every screen with the new design, then remove the key from ${PLIST}.`);
  assert.deepEqual(f.evidence, [{ file: PLIST, line: 24, setting: 'UIDesignRequiresCompatibility', value: 'true' }]);
  assert.deepEqual(report.storeDates.find((d) => d.id === 'apple-design-key')?.findings, [f.id]);
});

test('key-false and key-absent: nothing', () => {
  assert.equal(run(DESIGN, 'key-false').findings.length, 0);
  assert.equal(run(DESIGN, 'key-absent').findings.length, 0);
});

// ios-deployment-target

test('target-13: sure, high, the project file with the value', () => {
  const { report, findings } = run(TARGET, 'target-13');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'iOS deployment target 13.4 is below 15');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.storeDate, 'apple-sdk-27');
  assert.equal(f.explanation, 'From April 2027 apps uploaded to App Store Connect must target iOS 15 or later.');
  assert.equal(f.fix, TARGET_FIX);
  assert.deepEqual(f.evidence, [{ file: PROJECT, setting: 'IPHONEOS_DEPLOYMENT_TARGET', value: '13.4' }]);
  assert.deepEqual(report.storeDates.find((d) => d.id === 'apple-sdk-27')?.findings, [f.id]);
});

test('target-two-values: 13.0 and 15.0 are check by hand, the title says "differs between build configurations"', () => {
  const { report, findings } = run(TARGET, 'target-two-values');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The iOS deployment target differs between build configurations');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.storeDate, 'apple-sdk-27');
  assert.equal(
    f.explanation,
    `IPHONEOS_DEPLOYMENT_TARGET is 13.0, 15.0 in different build configurations of ${PROJECT}. From April 2027 apps uploaded to App Store Connect must target iOS 15 or later; what counts is the configuration you upload.`,
  );
  assert.equal(
    f.fix,
    `Check which configuration builds the upload. Raise IPHONEOS_DEPLOYMENT_TARGET to 15 or later in every configuration of ${PROJECT} and in the platform line of the Podfile, and check that every library supports it.`,
  );
  assert.deepEqual(f.evidence, [{ file: PROJECT, setting: 'IPHONEOS_DEPLOYMENT_TARGET', value: '13.0, 15.0' }]);
  assert.deepEqual(report.storeDates.find((d) => d.id === 'apple-sdk-27')?.findings, [f.id]);
});

test('target-two-values-both-low: sure, high', () => {
  const { findings } = run(TARGET, 'target-two-values-both-low');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'iOS deployment target 12.0, 13.0 is below 15');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.fix, TARGET_FIX);
  assert.deepEqual(f.evidence, [{ file: PROJECT, setting: 'IPHONEOS_DEPLOYMENT_TARGET', value: '12.0, 13.0' }]);
});

test('target-15 and target-16: nothing', () => {
  assert.equal(run(TARGET, 'target-15').findings.length, 0);
  assert.equal(run(TARGET, 'target-16').findings.length, 0);
});

test('target-variable: check by hand with the value as written', () => {
  const { findings } = run(TARGET, 'target-variable');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The iOS deployment target could not be read');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.storeDate, 'apple-sdk-27');
  assert.equal(f.explanation, 'IPHONEOS_DEPLOYMENT_TARGET is set to $(MIN_IOS), which the scan cannot resolve.');
  assert.equal(f.fix, TARGET_FIX);
  assert.deepEqual(f.evidence, [{ file: PROJECT, setting: 'IPHONEOS_DEPLOYMENT_TARGET', value: '$(MIN_IOS)' }]);
});

test('target-not-set: no finding, a note', () => {
  const { report, findings } = run(TARGET, 'target-not-set');
  assert.equal(findings.length, 0);
  assert.deepEqual(
    report.notChecked.filter((n) => n.what === 'ios deployment target'),
    [{ what: 'ios deployment target', reason: 'IPHONEOS_DEPLOYMENT_TARGET is not set in the project file' }],
  );
});

test('the three iOS store checks give nothing for an Expo app without native folders', () => {
  for (const check of [SCENE, DESIGN, TARGET] as CheckId[]) {
    const { report, findings } = run(check, '', fixture('_expo-no-native'));
    assert.equal(findings.length, 0, check);
    assert.equal(report.notChecked.some((n) => n.what === 'ios deployment target'), false, check);
    assert.equal(report.notChecked.filter((n) => n.what === 'native settings').length, 1, check);
  }
});

test('the scene check reads a delegate that ignore names', () => {
  const base = tempDir('mm-scanner-scene-');
  const app = join(base, 'app');
  try {
    cpSync(fixture(SCENE, 'manifest-empty-with-delegate'), app, { recursive: true });
    assert.equal(run(SCENE, 'manifest-empty-with-delegate', app).findings.length, 0);
    writeFileSync(join(app, '.mobile-modernizer.yml'), 'ignore:\n  - "ios/**"\n');
    const { report, findings } = run(SCENE, 'manifest-empty-with-delegate', app);
    assert.equal(findings.length, 0);
    assert.ok(report.summary.excluded.some((x) => x.what === 'ios/**'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
