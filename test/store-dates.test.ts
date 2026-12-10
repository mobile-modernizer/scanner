import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STORE_DATES } from '../src/store-dates.ts';
import { scan } from '../src/scan.ts';
import { renderMarkdown } from '../src/report/markdown.ts';
import { fixture, repoRoot } from './helpers.ts';
import { join } from 'node:path';

const IDS = [
  'play-target-36',
  'play-16kb',
  'apple-sdk-27',
  'apple-scene',
  'apple-design-key',
  'play-adaptive',
  'play-target-37',
];

test('the store dates are the rows of data/store-dates.json, in order', () => {
  const data = JSON.parse(readFileSync(join(repoRoot, 'data', 'store-dates.json'), 'utf8'));
  assert.equal(data.readOn, '2026-12-08');
  assert.deepEqual(
    STORE_DATES,
    data.dates.map((d: object) => ({ ...d, readOn: data.readOn })),
  );
});

test('every report holds the seven store dates in order; play-16kb is second and names the React Native version', () => {
  const report = scan({ root: fixture('_empty-app'), now: new Date(0) });
  assert.deepEqual(
    report.storeDates.map((d) => d.id),
    IDS,
  );
  for (const d of report.storeDates) {
    assert.match(d.source, /^https:\/\//, d.id);
    assert.equal(d.readOn, '2026-12-08', d.id);
    assert.ok(d.rule.length > 0, d.id);
    assert.ok(d.when.length > 0, d.id);
    assert.ok(d.store === 'App Store' || d.store === 'Google Play', d.id);
    // _empty-app declares react-native 0.89.0 exactly, with no lock file: only play-16kb names it.
    assert.equal(d.app, d.id === 'play-16kb' ? 'React Native 0.89.0' : null, d.id);
    assert.deepEqual(d.findings, [], d.id);
  }
  const row = report.storeDates[1]!;
  assert.equal(row.id, 'play-16kb');
  assert.equal(row.store, 'Google Play');
  assert.equal(row.when, 'from 1 February 2027');
  assert.equal(
    row.rule,
    'App updates that do not support 16 KB memory page sizes can no longer be released. Applies to apps that target Android 15 (API level 35) or higher, on 64-bit devices.',
  );
  assert.equal(row.source, 'https://developer.android.com/guide/practices/page-sizes');
  // The version from the lock file names the app.
  const locked = scan({ root: fixture('_locks', 'npm-lock'), now: new Date(0) });
  assert.equal(locked.storeDates.length, 7);
  assert.equal(locked.storeDates[1]!.app, 'React Native 0.84.1');
  // An app that cannot be located still gets the rows.
  const none = scan({ root: fixture('_monorepo-two-apps'), now: new Date(0) });
  assert.deepEqual(
    none.storeDates.map((d) => d.id),
    IDS,
  );
});

test('the Android literal fixture says "targets API 36" on both Play rows', () => {
  const report = scan({ root: fixture('_android', 'literal'), now: new Date(0) });
  const app = Object.fromEntries(report.storeDates.map((d) => [d.id, d.app]));
  assert.equal(app['play-target-36'], 'targets API 36');
  assert.equal(app['play-target-37'], 'targets API 36');
  assert.equal(app['apple-sdk-27'], null);
  assert.equal(app['play-adaptive'], null);
  // An unresolved target SDK gives nothing.
  const variable = scan({ root: fixture('_android', 'variable'), now: new Date(0) });
  assert.equal(variable.storeDates.find((d) => d.id === 'play-target-36')?.app, null);
});

test('the project-level iOS fixture says "deployment target iOS 13.4"', () => {
  const report = scan({ root: fixture('_ios-project-level-settings'), now: new Date(0) });
  const row = report.storeDates.find((d) => d.id === 'apple-sdk-27');
  assert.equal(row?.app, 'deployment target iOS 13.4');
  assert.equal(report.storeDates.find((d) => d.id === 'play-target-36')?.app, null);
  // A deployment target that holds a variable gives nothing.
  const target = scan({ root: fixture('_ios-target-level-settings'), now: new Date(0) });
  assert.equal(target.storeDates.find((d) => d.id === 'apple-sdk-27')?.app, 'deployment target iOS 15.1');
});

const APPLE_SDK_WHEN = 'with the iOS 27 SDK (required for uploads from April 2027)';

test('the two Apple rows name April 2027: the when text is "with the iOS 27 SDK (required for uploads from April 2027)" in the data', () => {
  const data = JSON.parse(readFileSync(join(repoRoot, 'data', 'store-dates.json'), 'utf8'));
  const when = Object.fromEntries(data.dates.map((d: { id: string; when: string }) => [d.id, d.when]));
  assert.equal(when['apple-scene'], APPLE_SDK_WHEN);
  assert.equal(when['apple-design-key'], APPLE_SDK_WHEN);
  assert.equal(STORE_DATES.find((d) => d.id === 'apple-scene')?.when, APPLE_SDK_WHEN);
  assert.equal(STORE_DATES.find((d) => d.id === 'apple-design-key')?.when, APPLE_SDK_WHEN);
});

test('no other row of the store dates changed', () => {
  const data = JSON.parse(readFileSync(join(repoRoot, 'data', 'store-dates.json'), 'utf8'));
  assert.equal(data.readOn, '2026-12-08');
  assert.deepEqual(data.dates, [
    {
      id: 'play-target-36',
      store: 'Google Play',
      when: 'since 31 August 2026',
      rule: 'New apps and app updates must target API level 36 or higher. Existing apps must target API level 35 or higher to stay available to new users.',
      source: 'https://support.google.com/googleplay/android-developer/answer/11926878',
    },
    {
      id: 'play-16kb',
      store: 'Google Play',
      when: 'from 1 February 2027',
      rule: 'App updates that do not support 16 KB memory page sizes can no longer be released. Applies to apps that target Android 15 (API level 35) or higher, on 64-bit devices.',
      source: 'https://developer.android.com/guide/practices/page-sizes',
    },
    {
      id: 'apple-sdk-27',
      store: 'App Store',
      when: 'from April 2027',
      rule: 'Apps uploaded to App Store Connect must be built with the iOS 27 SDK or later and target iOS 15 or later.',
      source: 'https://developer.apple.com/app-store/submitting/',
    },
    {
      id: 'apple-scene',
      store: 'App Store',
      when: APPLE_SDK_WHEN,
      rule: 'An app built with the iOS 27 SDK must use the UIKit scene life cycle; otherwise it does not launch.',
      source: 'https://developer.apple.com/documentation/technotes/tn3187-migrating-to-the-uikit-scene-based-life-cycle',
    },
    {
      id: 'apple-design-key',
      store: 'App Store',
      when: APPLE_SDK_WHEN,
      rule: 'The system ignores UIDesignRequiresCompatibility in an app built with the iOS 27 SDK.',
      source: 'https://developer.apple.com/documentation/BundleResources/Information-Property-List/UIDesignRequiresCompatibility',
    },
    {
      id: 'play-adaptive',
      store: 'Google Play',
      when: 'from April 2027',
      rule: 'Apps must meet Tier 3 of the adaptive app quality guidelines for foldables: fill the display without letterboxing or compatibility modes, keep state during rotation, folding and resizing, and support multi-window. Apps that do not can no longer publish or update.',
      source: 'https://developer.android.com/blog/posts/google-play-adaptive-quality-standards',
    },
    {
      id: 'play-target-37',
      store: 'Google Play',
      when: 'August 2027',
      rule: 'New apps and app updates must target API level 37. At that target, orientation, resizability and aspect-ratio restrictions are ignored on displays wider than 600dp, and the opt-out of Android 16 is gone.',
      source: 'https://developer.android.com/blog/posts/google-play-adaptive-quality-standards',
    },
  ]);
});

test('play-16kb names the React Native version from package.json when there is no lock file', () => {
  // _empty-app: react-native 0.89.0 in package.json, no lock file.
  const report = scan({ root: fixture('_empty-app'), now: new Date(0) });
  assert.equal(report.storeDates.find((d) => d.id === 'play-16kb')?.app, 'React Native 0.89.0');
  // A range only: no version, null.
  const range = scan({ root: fixture('_locks', 'no-lock'), now: new Date(0) });
  assert.equal(range.storeDates.find((d) => d.id === 'play-16kb')?.app, null);
});

/** The "In this app" value of a row of a scan of a fixture. */
function appOf(root: string, id: string): string | null | undefined {
  return scan({ root, now: new Date(0) }).storeDates.find((d) => d.id === id)?.app;
}

test('the scene row says whether the app\'s Info.plist declares a scene configuration', () => {
  const dir = (name: string): string => fixture('ios-scene-lifecycle-missing', name);
  assert.equal(appOf(dir('manifest-with-configuration'), 'apple-scene'), 'scene configuration declared');
  assert.equal(appOf(dir('manifest-missing'), 'apple-scene'), 'no scene configuration');
  assert.equal(appOf(dir('manifest-empty-no-delegate'), 'apple-scene'), 'no scene configuration');
  // The manifest names no configuration, but the app delegate gives one in code: the texts do not fit, so nothing is said.
  assert.equal(appOf(dir('manifest-empty-with-delegate'), 'apple-scene'), null);
});

test('the Liquid Glass row says whether UIDesignRequiresCompatibility is set, and to what', () => {
  const dir = (name: string): string => fixture('ios-design-compat-key', name);
  assert.equal(appOf(dir('key-true'), 'apple-design-key'), 'opt-out key set');
  assert.equal(appOf(dir('key-false'), 'apple-design-key'), 'opt-out key set to false');
  assert.equal(appOf(dir('key-absent'), 'apple-design-key'), 'opt-out key not set');
});

test('the two Apple rows say nothing when the scan read no Info.plist', () => {
  for (const root of [fixture('_bare-android-only'), fixture('_empty-app'), fixture('_ios-binary-plist'), fixture('_ios-two-apps')]) {
    assert.equal(appOf(root, 'apple-scene'), null, root);
    assert.equal(appOf(root, 'apple-design-key'), null, root);
  }
});

/** The cells of the row of report.md's store table whose rule names `rule`. */
function mdRow(md: string, rule: string): string[] {
  const row = md.split('\n').find((l) => l.startsWith('| ') && l.includes(rule));
  assert.ok(row, rule);
  return row.slice(2, -2).split(' | ');
}

test('report.md: the header says "In this app"; the Apple rows say what was read, and None where nothing was found', () => {
  const md = renderMarkdown(scan({ root: fixture('ios-design-compat-key', 'key-false'), now: new Date(0) }));
  assert.ok(md.includes('\n| When | Store | Rule | In this app | Findings |\n'));
  assert.deepEqual(mdRow(md, 'UIDesignRequiresCompatibility in an app').slice(3), ['opt-out key set to false', 'None']);
  assert.deepEqual(mdRow(md, 'scene life cycle').slice(3), ['scene configuration declared', 'None']);
});

test('report.md: a scan without an ios folder keeps — in both Apple rows', () => {
  const md = renderMarkdown(scan({ root: fixture('_bare-android-only'), now: new Date(0) }));
  assert.deepEqual(mdRow(md, 'UIDesignRequiresCompatibility in an app').slice(3), ['—', 'None']);
  assert.deepEqual(mdRow(md, 'scene life cycle').slice(3), ['—', 'None']);
});
