import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scan } from '../src/scan.ts';
import { renderMarkdown } from '../src/report/markdown.ts';
import type { Finding, Report } from '../src/types.ts';
import { fixture } from './helpers.ts';

// The Android orientation lock of large-screen-locked: from target API level
// 36, the explanation says whether Android 16 already ignores the lock on
// large screens, or that the app opts out of that.

const SETTING_SENTENCE =
  'android:screenOrientation="portrait" asks Android to keep the activity in one orientation. WCAG 1.3.4 allows restricting orientation only where one orientation is essential; only your team can judge that.';
const OPT_OUT =
  'Your app opts out of this with PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY; at target API level 37 the opt-out is gone.';
const BELOW_36 = 'Apps that target API 36 or later lose this lock on large screens (tablets, unfolded foldables).';

function ignored(n: number): string {
  return `Your app targets API level ${n}, so on tablets and unfolded foldables with Android 16 or later this lock is already ignored.`;
}

function lock(name: string): { report: Report; f: Finding } {
  const report = scan({ root: fixture('large-screen-locked', name), now: new Date(0) });
  const findings = report.findings.filter((x) => x.check === 'large-screen-locked');
  assert.equal(findings.length, 1, name);
  const f = findings[0]!;
  assert.equal(f.title, 'Android activity locked to portrait', name);
  assert.equal(f.storeDate, 'play-target-37', name);
  return { report, f };
}

test('target 36 without the property: the explanation ends with "Your app targets API level 36, …"', () => {
  const { f } = lock('android-portrait-target36');
  assert.equal(f.explanation, `${SETTING_SENTENCE} ${ignored(36)}`);
});

test('target 37 without the property: the same sentence with 37', () => {
  const { f } = lock('android-portrait-target37');
  assert.equal(f.explanation, `${SETTING_SENTENCE} ${ignored(37)}`);
});

test('the property true on the activity: the opt-out sentence', () => {
  const { f } = lock('android-portrait-target36-optout-activity');
  assert.equal(f.explanation, `${SETTING_SENTENCE} ${OPT_OUT}`);
});

test('the property true on the application: the opt-out sentence', () => {
  const { f } = lock('android-portrait-target36-optout');
  assert.equal(f.explanation, `${SETTING_SENTENCE} ${OPT_OUT}`);
});

test('the property false: the sentence that the lock is already ignored', () => {
  const { f } = lock('android-portrait-target36-optout-false');
  assert.equal(f.explanation, `${SETTING_SENTENCE} ${ignored(36)}`);
});

test('the property ${x}: neither sentence', () => {
  const { f } = lock('android-portrait-target36-optout-placeholder');
  assert.equal(f.explanation, SETTING_SENTENCE);
  assert.equal(f.confidence, 'sure');
});

test('target 35: neither sentence; the sentence for a target below 36 stays', () => {
  const { f } = lock('android-portrait-target35');
  assert.equal(f.explanation.includes('Your app targets API level'), false);
  assert.equal(f.explanation.includes('Your app opts out'), false);
  assert.ok(f.explanation.endsWith(BELOW_36), f.explanation);
});

test('a target read from rootProject.ext as 36: the sentence with 36, the value android-target-sdk reads', () => {
  const { report, f } = lock('android-portrait-root-ext36');
  assert.equal(f.explanation, `${SETTING_SENTENCE} ${ignored(36)}`);
  assert.equal(report.findings.some((x) => x.check === 'android-target-sdk'), false);
  assert.equal(report.storeDates.find((d) => d.id === 'play-target-36')?.app, 'targets API 36');
});

test('a game gets neither sentence', () => {
  const report = scan({ root: fixture('large-screen-locked', 'android-portrait-game'), now: new Date(0) });
  const f = report.findings.find((x) => x.check === 'large-screen-locked')!;
  assert.equal(f.explanation.includes('Your app targets API level'), false);
  assert.equal(f.explanation.includes('Your app opts out'), false);
});

test('report.md writes PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY of the opt-out sentence as code', () => {
  const { report } = lock('android-portrait-target36-optout-activity');
  const md = renderMarkdown(report);
  assert.ok(
    md.includes(
      'Your app opts out of this with `PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY`; at target API level 37 the opt-out is gone.',
    ),
  );
  assert.ok(
    md.includes(
      'android:screenOrientation="portrait" asks Android to keep the activity in one orientation. WCAG 1.3.4 allows restricting orientation only where one orientation is essential; only your team can judge that. Your app opts out',
    ),
  );
});

// At target 37 or higher the opt-out of Android 16 is removed.

function optOutIgnored(n: number): string {
  return `Your app sets PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY, but it targets API level ${n}: on Android 17 and later the opt-out is ignored, so on tablets and unfolded foldables this lock is ignored too.`;
}

test('target 37 with the property true on the application: the sentence that the opt-out is ignored, with 37', () => {
  const { f } = lock('android-portrait-target37-optout');
  assert.equal(f.explanation, `${SETTING_SENTENCE} ${optOutIgnored(37)}`);
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
});

test('target 38 with the property true on the activity: the sentence that the opt-out is ignored, with 38', () => {
  const { f } = lock('android-portrait-target38-optout-activity');
  assert.equal(f.explanation, `${SETTING_SENTENCE} ${optOutIgnored(38)}`);
  assert.equal(f.explanation.includes('Your app opts out'), false);
});

test('target 36 with the property true: the opt-out sentence stays', () => {
  const { f } = lock('android-portrait-target36-optout');
  assert.equal(f.explanation, `${SETTING_SENTENCE} ${OPT_OUT}`);
});

test('report.md writes PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY of the target-37 sentence as code', () => {
  const { report } = lock('android-portrait-target37-optout');
  const md = renderMarkdown(report);
  assert.ok(
    md.includes(
      'only your team can judge that. Your app sets `PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY`, but it targets API level 37: on Android 17 and later the opt-out is ignored, so on tablets and unfolded foldables this lock is ignored too.',
    ),
    md,
  );
});
