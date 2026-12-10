import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scan } from '../src/scan.ts';
import { renderMarkdown } from '../src/report/markdown.ts';
import type { CheckId, Finding, Report } from '../src/types.ts';
import { fixture, tempDir } from './helpers.ts';

// An Expo app with its own ios and android folders: the fix of a finding whose
// places are all native files ends with the prebuild sentence, and the Expo
// config's own setting is a second place where it is the same setting.

const PLIST = 'ios/App/Info.plist';
const MANIFEST = 'android/app/src/main/AndroidManifest.xml';
const IPHONE_FIX = `Add the other orientations to UISupportedInterfaceOrientations in ${PLIST} and make the screens work in them, or record in .mobile-modernizer.yml why one orientation is essential.`;

function prebuild(file: string): string {
  return ` If your team regenerates ios and android with expo prebuild, make the same change in ${file} too.`;
}

function run(check: CheckId, name: string): { report: Report; findings: Finding[] } {
  const report = scan({ root: fixture(check, name), now: new Date(0) });
  return { report, findings: report.findings.filter((f) => f.check === check) };
}

test('expo-with-native-expo-portrait: the iPhone finding has the Info.plist and app.json as places, and its fix ends with the prebuild sentence naming app.json', () => {
  const { report, findings } = run('ios-orientation-locked', 'expo-with-native-expo-portrait');
  assert.equal(report.app.kind, 'expo-with-native');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'iPhone is limited to portrait');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.rank, 'high');
  assert.deepEqual(f.evidence, [
    { file: PLIST, line: 7, setting: 'UISupportedInterfaceOrientations', value: 'UIInterfaceOrientationPortrait' },
    { file: 'app.json', line: 5, setting: 'expo.orientation', value: 'portrait' },
  ]);
  assert.equal(f.fix, IPHONE_FIX + prebuild('app.json'));
});

test('bare-same-plist: a bare app with the same Info.plist has one place and no prebuild sentence', () => {
  const { report, findings } = run('ios-orientation-locked', 'bare-same-plist');
  assert.equal(report.app.kind, 'bare');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.evidence.length, 1);
  assert.equal(findings[0]!.fix, IPHONE_FIX);
  assert.ok(!report.findings.some((x) => x.fix.includes('expo prebuild')));
});

test('expo-static-portrait: an Expo app without native folders keeps its one Expo place and gets no prebuild sentence', () => {
  const { report, findings } = run('ios-orientation-locked', 'expo-static-portrait');
  assert.equal(report.app.kind, 'expo');
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0]!.evidence, [{ file: 'app.json', line: 5, setting: 'expo.orientation', value: 'portrait' }]);
  assert.equal(
    findings[0]!.fix,
    'Set orientation to "default" in app.json and make the screens work in both orientations, or record in .mobile-modernizer.yml why one orientation is essential.',
  );
});

test('expo-with-native-function: a config the scan cannot read gives the prebuild sentence naming app.config.js and no Expo place', () => {
  const { report, findings } = run('ios-orientation-locked', 'expo-with-native-function');
  assert.equal(report.app.kind, 'expo-with-native');
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0]!.evidence, [
    { file: PLIST, line: 7, setting: 'UISupportedInterfaceOrientations', value: 'UIInterfaceOrientationPortrait' },
  ]);
  assert.equal(findings[0]!.fix, IPHONE_FIX + prebuild('app.config.js'));
});

test('an Expo orientation that differs from the lock is not a place; the prebuild sentence stays', () => {
  const dir = tempDir();
  try {
    cpSync(fixture('ios-orientation-locked', 'expo-with-native-expo-portrait'), dir, { recursive: true });
    writeFileSync(join(dir, 'app.json'), '{\n  "expo": {\n    "name": "Example",\n    "orientation": "landscape"\n  }\n}\n');
    const report = scan({ root: dir, now: new Date(0) });
    const f = report.findings.find((x) => x.check === 'ios-orientation-locked')!;
    assert.equal(f.evidence.length, 1);
    assert.equal(f.fix, IPHONE_FIX + prebuild('app.json'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('expo-with-native-android-portrait: the Android lock has the manifest and app.json as places; rank and confidence as without the Expo place', () => {
  const { report, findings } = run('large-screen-locked', 'expo-with-native-android-portrait');
  assert.equal(report.app.kind, 'expo-with-native');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'Android activity locked to portrait');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'android');
  assert.deepEqual(f.evidence, [
    { file: MANIFEST, line: 12, setting: 'android:screenOrientation', value: 'portrait' },
    { file: 'app.json', line: 5, setting: 'expo.orientation', value: 'portrait' },
  ]);
  assert.equal(
    f.fix,
    `Remove android:screenOrientation from .MainActivity in ${MANIFEST} and make the screens work in both orientations, or record in .mobile-modernizer.yml why one orientation is essential.` +
      prebuild('app.json'),
  );
});

test('expo-with-native-off-0745: New Architecture off has gradle.properties and app.config.ts as places; sure, medium, Android only; the fix ends with the prebuild sentence', () => {
  const { report, findings } = run('new-architecture-off', 'expo-with-native-off-0745');
  assert.equal(report.app.kind, 'expo-with-native');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'The New Architecture is switched off');
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'android');
  assert.deepEqual(f.evidence, [
    { file: 'android/gradle.properties', line: 4, setting: 'newArchEnabled', value: 'false' },
    { file: 'app.config.ts', line: 4, setting: 'newArchEnabled', value: 'false' },
  ]);
  assert.ok(f.fix.endsWith(prebuild('app.config.ts')), f.fix);
});

test('in an expo-with-native app the prebuild sentence goes on every finding whose places are all native files, and on no other', () => {
  const { report } = run('new-architecture-off', 'expo-with-native-off-0745');
  const all = [...report.findings, ...report.accepted];
  assert.ok(all.length > 0);
  for (const f of all) {
    const native = f.evidence.filter((e) => e.file !== 'app.config.ts');
    const allNative = native.length > 0 && native.every((e) => e.file.startsWith('ios/') || e.file.startsWith('android/'));
    assert.equal(f.fix.endsWith(prebuild('app.config.ts')), allNative, f.title);
  }
});

test('report.md writes ios, android, expo prebuild and the config file of the prebuild sentence as code', () => {
  const { report } = run('ios-orientation-locked', 'expo-with-native-expo-portrait');
  const md = renderMarkdown(report);
  const fixLine = md.split('\n').find((l) => l.startsWith('**Fix.** Add the other orientations'));
  assert.equal(
    fixLine,
    '**Fix.** Add the other orientations to UISupportedInterfaceOrientations in ios/App/Info.plist and make the screens work in them, or record in .mobile-modernizer.yml why one orientation is essential. If your team regenerates `ios` and `android` with `expo prebuild`, make the same change in `app.json` too.',
  );
});

// The deployment target: an Expo config has no key of its own for it; the
// expo-build-properties plugin sets it when the native folders are generated.

const TARGET_FIX =
  'Raise IPHONEOS_DEPLOYMENT_TARGET in ios/App.xcodeproj/project.pbxproj and the platform line of the Podfile to 15 or later, and check that every library supports it.';
const BUILD_PROPERTIES_SENTENCE =
  ' If your team regenerates ios and android with expo prebuild, set ios.deploymentTarget of the expo-build-properties plugin in app.json too.';

test('expo-with-native-target-13: the deployment-target fix ends with the expo-build-properties sentence naming app.json', () => {
  const { report, findings } = run('ios-deployment-target', 'expo-with-native-target-13');
  assert.equal(report.app.kind, 'expo-with-native');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'iOS deployment target 13.4 is below 15');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.rank, 'high');
  assert.equal(f.fix, TARGET_FIX + BUILD_PROPERTIES_SENTENCE);
  assert.ok(!f.fix.includes('make the same change'), f.fix);
});

test('expo-with-native-target-13: another check of the same app keeps the prebuild sentence', () => {
  const report = scan({ root: fixture('ios-deployment-target', 'expo-with-native-target-13'), now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === 'ios-orientation-locked');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.fix, IPHONE_FIX + prebuild('app.json'));
  assert.ok(!findings[0]!.fix.includes('expo-build-properties'), findings[0]!.fix);
});

test('target-13: a bare app gets no prebuild sentence on the deployment target', () => {
  const { report, findings } = run('ios-deployment-target', 'target-13');
  assert.equal(report.app.kind, 'bare');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.fix, TARGET_FIX);
});

test('report.md writes ios, android, expo prebuild, ios.deploymentTarget, expo-build-properties and the config file of the deployment-target sentence as code', () => {
  const { report } = run('ios-deployment-target', 'expo-with-native-target-13');
  const md = renderMarkdown(report);
  const fixLine = md.split('\n').find((l) => l.startsWith('**Fix.** Raise IPHONEOS\\_DEPLOYMENT\\_TARGET'));
  assert.equal(
    fixLine,
    '**Fix.** Raise IPHONEOS\\_DEPLOYMENT\\_TARGET in ios/App.xcodeproj/project.pbxproj and the platform line of the Podfile to 15 or later, and check that every library supports it. If your team regenerates `ios` and `android` with `expo prebuild`, set `ios.deploymentTarget` of the `expo-build-properties` plugin in `app.json` too.',
  );
});
