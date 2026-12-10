import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { renderOwnerSummary } from '../src/report/markdown.ts';
import { scan } from '../src/scan.ts';
import { compareVersions, parseVersion } from '../src/version.ts';
import type { Finding } from '../src/types.ts';
import { fixture } from './helpers.ts';

const CHECK = 'new-architecture-off';
const TITLE = 'The New Architecture is switched off';
const LEGACY =
  'The app runs on the legacy architecture. React Native 0.82 and later run only on the New Architecture, so any upgrade past 0.81 includes moving to it; every native library the app uses must support it.';
const FIX =
  "Upgrade to React Native 0.81 first, switch the New Architecture on there and test, then go on to 0.82 or later (the advice of React Native's 0.82 release notes).";
const GRADLE_PLACE = { file: 'android/gradle.properties', line: 4, setting: 'newArchEnabled', value: 'false' };

function run(name: string): Finding[] {
  const report = scan({ root: fixture(CHECK, name), now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === CHECK);
  for (const f of findings) {
    assert.equal(typeof f.fix, 'string', f.title);
    assert.ok(f.fix.length > 0, f.title);
    assert.deepEqual(f.wcag, [], f.title);
    assert.equal('storeDate' in f, false, f.title);
  }
  return findings;
}

test('versions are compared by their numbers; a pre-release cannot be judged', () => {
  assert.deepEqual(parseVersion('0.81.4'), [0, 81, 4]);
  assert.equal(parseVersion('0.77.0-rc.1'), null);
  assert.equal(parseVersion('^0.80.0'), null);
  assert.equal(parseVersion('0.81'), null);
  assert.ok(compareVersions([0, 9, 0], [0, 10, 0]) < 0);
  assert.ok(compareVersions([0, 82, 0], [0, 81, 9]) > 0);
  assert.equal(compareVersions([0, 82, 0], [0, 82, 0]), 0);
});

test('the check is registered after the Android store checks', () => {
  const ids = ALL_CHECKS.map((c) => c.id);
  assert.equal(ids[ids.indexOf(CHECK) - 1], 'android-restarts-on-resize');
});

test('gradle-off-081: sure, medium, android', () => {
  const findings = run('gradle-off-081');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'android');
  assert.equal(f.explanation, LEGACY);
  assert.equal(f.fix, FIX);
  assert.deepEqual(f.evidence, [GRADLE_PLACE]);
});

test('gradle-off-085: sure, low, the setting is ignored', () => {
  const findings = run('gradle-off-085');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'A setting that switches the New Architecture off is ignored');
  assert.equal(f.rank, 'low');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'android');
  assert.equal(
    f.explanation,
    'React Native 0.85.0 ignores this setting: 0.82 and later run only on the New Architecture.',
  );
  assert.equal(f.fix, 'Remove the setting.');
  assert.deepEqual(f.evidence, [GRADLE_PLACE]);
});

test('gradle-on and gradle-commented: nothing', () => {
  assert.equal(run('gradle-on').length, 0);
  assert.equal(run('gradle-commented').length, 0);
});

test('podfile-env-off-079: sure, medium, ios, at the Podfile line', () => {
  const findings = run('podfile-env-off-079');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'ios');
  assert.equal(f.explanation, LEGACY);
  assert.deepEqual(f.evidence, [{ file: 'ios/Podfile', line: 3, setting: 'RCT_NEW_ARCH_ENABLED', value: '0' }]);
});

test('podfile-commented: a commented Podfile line is not a finding', () => {
  assert.equal(run('podfile-commented').length, 0);
});

test('expo-off-081: sure, medium, both, from the static Expo config', () => {
  const findings = run('expo-off-081');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'both');
  assert.deepEqual(f.evidence, [{ file: 'app.json', line: 5, setting: 'expo.newArchEnabled', value: 'false' }]);
});

test('off-range-only: check by hand, medium', () => {
  const findings = run('off-range-only');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.platform, 'android');
  assert.equal(
    f.explanation,
    'A setting switches the New Architecture off, and the scan cannot read the React Native version. React Native 0.82 and later ignore the setting; earlier versions run on the legacy architecture with it. Any upgrade past React Native 0.81 includes moving to the New Architecture; every native library the app uses must support it.',
  );
  assert.equal(f.fix, FIX);
  assert.deepEqual(f.evidence, [GRADLE_PLACE]);
});

const MAY_TITLE = 'The New Architecture may be switched off';
const MAY_EXPLANATION =
  'ios/Podfile switches the New Architecture off under a condition the scan cannot read. If the condition holds, the app runs on the legacy architecture; React Native 0.82 and later run only on the New Architecture.';
const MAY_FIX =
  'Check whether the condition holds for your builds. If it does, upgrade to React Native 0.81 first, switch the New Architecture on there and test, then go on to 0.82 or later.';
const CONDITIONAL_LINE = "ENV['RCT_NEW_ARCH_ENABLED'] = '0' if ENV['LEGACY'] == '1'";

test('both-places-081: one finding, both, with the gradle and the Podfile place', () => {
  const findings = run('both-places-081');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'both');
  assert.deepEqual(f.evidence, [
    GRADLE_PLACE,
    { file: 'ios/Podfile', line: 3, setting: 'RCT_NEW_ARCH_ENABLED', value: '0' },
  ]);
});

test('podfile-conditional-079: a conditional Podfile line is check by hand, medium', () => {
  const findings = run('podfile-conditional-079');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, MAY_TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.platform, 'ios');
  assert.equal(f.explanation, MAY_EXPLANATION);
  assert.equal(f.fix, MAY_FIX);
  assert.deepEqual(f.evidence, [
    { file: 'ios/Podfile', line: 3, setting: 'RCT_NEW_ARCH_ENABLED', value: CONDITIONAL_LINE },
  ]);
});

test('podfile-indented-079: an indented assignment is check by hand', () => {
  const findings = run('podfile-indented-079');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, MAY_TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [
    { file: 'ios/Podfile', line: 4, setting: 'RCT_NEW_ARCH_ENABLED', value: "ENV['RCT_NEW_ARCH_ENABLED'] = '0'" },
  ]);
});

test('podfile-conditional-085: from 0.82 on a conditional line gives the sure, low finding', () => {
  const findings = run('podfile-conditional-085');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'A setting that switches the New Architecture off is ignored');
  assert.equal(f.rank, 'low');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'ios');
  assert.deepEqual(f.evidence, [
    { file: 'ios/Podfile', line: 3, setting: 'RCT_NEW_ARCH_ENABLED', value: CONDITIONAL_LINE },
  ]);
});

test('podfile-expression-079: an expression assigned to the variable is not a place', () => {
  assert.equal(run('podfile-expression-079').length, 0);
});

test('podfile-properties-off-079: Podfile.properties.json switches it off: sure, medium, at the key', () => {
  const findings = run('podfile-properties-off-079');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'ios');
  assert.equal(f.explanation, LEGACY);
  assert.deepEqual(f.evidence, [
    { file: 'ios/Podfile.properties.json', line: 3, setting: 'newArchEnabled', value: 'false' },
  ]);
});

test('podfile-env-off-079 still gives sure, medium: its line is a plain place', () => {
  const f = run('podfile-env-off-079')[0]!;
  assert.equal(f.confidence, 'sure');
  assert.equal(f.rank, 'medium');
  assert.equal(f.evidence.length, 1);
});

const UNJUDGED_TITLE = 'newArchEnabled has a value the scan cannot judge';
const UNJUDGED_FIX =
  'Write newArchEnabled=true or newArchEnabled=false. If the New Architecture is off, upgrade to React Native 0.81 first, switch it on there and test, then go on to 0.82 or later.';

function unjudgedExplanation(value: string): string {
  return `android/gradle.properties sets newArchEnabled to ${value}. React Native's Gradle plugin (read in 0.81) takes only the word true, in any letter case, as on, and libraries often compare with the exact text true; so the New Architecture may be off in part or in whole. React Native 0.82 and later run only on the New Architecture.`;
}

test('gradle-capital-false-079: False is a plain place, sure, medium', () => {
  const findings = run('gradle-capital-false-079');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.platform, 'android');
  assert.equal(f.explanation, LEGACY);
  assert.deepEqual(f.evidence, [{ ...GRADLE_PLACE, value: 'False' }]);
});

for (const [name, value] of [
  ['gradle-zero-079', '0'],
  ['gradle-capital-true-079', 'True'],
] as const) {
  test(`${name}: check by hand, medium, the title names newArchEnabled`, () => {
    const findings = run(name);
    assert.equal(findings.length, 1);
    const f = findings[0]!;
    assert.equal(f.title, UNJUDGED_TITLE);
    assert.equal(f.rank, 'medium');
    assert.equal(f.confidence, 'check-by-hand');
    assert.equal(f.platform, 'android');
    assert.equal(f.explanation, unjudgedExplanation(value));
    assert.equal(f.fix, UNJUDGED_FIX);
    assert.deepEqual(f.evidence, [{ ...GRADLE_PLACE, value }]);
  });
}

test('gradle-zero-085: nothing', () => {
  assert.deepEqual(run('gradle-zero-085'), []);
});

test('a sure finding carries upgrade: true; a check-by-hand finding and the low New Architecture finding do not', () => {
  const medium = run('gradle-off-081')[0]!;
  assert.equal(medium.title, TITLE);
  assert.equal(medium.confidence, 'sure');
  assert.equal(medium.rank, 'medium');
  assert.equal(medium.upgrade, true);
  const low = run('gradle-off-085')[0]!;
  assert.equal(low.confidence, 'sure');
  assert.equal(low.rank, 'low');
  assert.equal('upgrade' in low, false);
  for (const name of ['off-range-only', 'podfile-conditional-079', 'gradle-zero-079']) {
    const f = run(name)[0]!;
    assert.equal(f.confidence, 'check-by-hand', name);
    assert.equal('upgrade' in f, false, name);
  }
});

test('conditional-and-uncertain-079: one check-by-hand finding "The New Architecture may be switched off" whose evidence holds the Podfile line and the gradle.properties line', () => {
  const findings = run('conditional-and-uncertain-079');
  assert.equal(findings.length, 1, JSON.stringify(findings.map((f) => f.title)));
  const f = findings[0]!;
  assert.equal(f.title, MAY_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [
    { file: 'ios/Podfile', line: 3, setting: 'RCT_NEW_ARCH_ENABLED', value: CONDITIONAL_LINE },
    { file: 'android/gradle.properties', line: 4, setting: 'newArchEnabled', value: '0' },
  ]);
});

test('gradle-empty-079: check by hand, "newArchEnabled has a value the scan cannot judge", the explanation says "an empty value"', () => {
  const findings = run('gradle-empty-079');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, UNJUDGED_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.ok(f.explanation.includes('an empty value'), f.explanation);
  assert.equal(f.explanation, unjudgedExplanation('an empty value'));
});

// New Architecture off is medium and names the upgrade it blocks

const UPGRADE_SENTENCE =
  'Any upgrade past React Native 0.81 includes moving to the New Architecture; every native library the app uses must support it.';

test('gradle-off-0745: newArchEnabled=false with React Native 0.74.5 gives one finding, sure, medium, whose explanation says the 0.81 limit once', () => {
  const findings = run('gradle-off-0745');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, TITLE);
  assert.equal(f.confidence, 'sure');
  assert.equal(f.rank, 'medium');
  assert.equal(f.upgrade, true);
  assert.deepEqual(f.evidence, [GRADLE_PLACE]);
  assert.equal(
    f.explanation,
    'The app runs on the legacy architecture. React Native 0.82 and later run only on the New Architecture, so any upgrade past 0.81 includes moving to it; every native library the app uses must support it.',
  );
  assert.equal(f.explanation.split('0.81').length - 1, 1, f.explanation);
});

test('off-range-only: with no version readable the explanation ends with the upgrade sentence', () => {
  const f = run('off-range-only')[0]!;
  assert.equal(f.rank, 'medium');
  assert.ok(f.explanation.endsWith(` ${UPGRADE_SENTENCE}`), f.explanation);
});

test('gradle-off-0810: with React Native 0.81.0 the explanation says the 0.81 limit once', () => {
  const f = run('gradle-off-0810')[0]!;
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.explanation, LEGACY);
  assert.equal(f.explanation.split('0.81').length - 1, 1, f.explanation);
  assert.equal(f.explanation.includes(UPGRADE_SENTENCE), false, f.explanation);
});

test('off-range-only: the check-by-hand finding without a readable version keeps its text', () => {
  const f = run('off-range-only')[0]!;
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(
    f.explanation,
    `A setting switches the New Architecture off, and the scan cannot read the React Native version. React Native 0.82 and later ignore the setting; earlier versions run on the legacy architecture with it. ${UPGRADE_SENTENCE}`,
  );
});

test('gradle-off-085: from 0.82 on the finding stays low and has no upgrade sentence', () => {
  const f = run('gradle-off-085')[0]!;
  assert.equal(f.rank, 'low');
  assert.equal(f.explanation.includes(UPGRADE_SENTENCE), false);
});

test('gradle-off-0745: the first screen no longer lists the finding under "High, without a store date"', () => {
  const report = scan({ root: fixture(CHECK, 'gradle-off-0745'), now: new Date(0) });
  assert.ok(report.findings.some((f) => f.title === TITLE && f.rank === 'medium'));
  const summary = renderOwnerSummary(report);
  const high = summary.split('\n').filter((l) => l.startsWith('High, without a store date: '));
  assert.equal(high.length, 1, summary);
  assert.equal(high[0]!.includes(TITLE), false, high[0]);
  assert.equal(summary.includes(TITLE), false, summary);
});
