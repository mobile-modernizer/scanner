import { test } from 'node:test';
import assert from 'node:assert/strict';
import releases from '../data/react-native-releases.json' with { type: 'json' };
import { ALL_CHECKS } from '../src/checks/index.ts';
import { reactNativeVersionBehind, reactNativeVersionCheck, type ReleaseTable } from '../src/checks/react-native-version.ts';
import { buildModel, emptyConfig } from '../src/model/model.ts';
import { parseVersion } from '../src/version.ts';
import type { CheckResult } from '../src/types.ts';
import { fixture } from './helpers.ts';

const CHECK = 'react-native-version';

/** A test table whose newest series is 0.88, read on 1 December 2026. */
const TABLE: ReleaseTable = {
  generatedAt: '2026-12-01T09:00:00.000Z',
  releases: [
    { version: '0.84.0', date: '2026-02-11' },
    { version: '0.85.0', date: '2026-04-07' },
    { version: '0.86.0', date: '2026-06-09' },
    { version: '0.87.0', date: '2026-08-11' },
    { version: '0.88.0-rc.1', date: '2026-09-20' },
    { version: '0.88.0', date: '2026-10-15' },
  ],
};
const MAINTAINED = 'React Native maintains its latest three minor series: 0.88, 0.87 and 0.86 as of 2026-12-01.';

function run(name: string, table: ReleaseTable = TABLE): CheckResult {
  const result = reactNativeVersionCheck(table).run(buildModel({ root: fixture(CHECK, name) }, emptyConfig()));
  for (const f of result.findings) {
    assert.equal(f.check, CHECK);
    assert.ok(f.fix.length > 0, f.title);
    assert.equal(f.platform, 'both', f.title);
    assert.deepEqual(f.wcag, [], f.title);
    assert.equal('storeDate' in f, false, f.title);
  }
  assert.deepEqual(result.inventory, []);
  return result;
}

test('current: nothing', () => {
  const r = run('current');
  assert.deepEqual(r.findings, []);
  assert.deepEqual(r.notChecked, []);
});

test('one-behind and two-behind: sure, medium, the title says "1 minor release behind" and "2 minor releases behind"', () => {
  for (const [name, version, n, behind] of [
    ['one-behind', '0.87.2', '1 minor release behind', '1'],
    ['two-behind', '0.86.0', '2 minor releases behind', '2'],
  ] as const) {
    const { findings } = run(name);
    assert.equal(findings.length, 1, name);
    const f = findings[0]!;
    assert.equal(f.title, `React Native ${version}: ${n} (as of 2026-12-01)`);
    assert.equal(f.rank, 'medium', name);
    assert.equal(f.confidence, 'sure', name);
    const series = version.split('.').slice(0, 2).join('.');
    assert.equal(f.explanation, `${MAINTAINED} ${series} is one of them, ${behind} behind the newest.`);
    assert.equal(f.fix, `Plan the upgrade to 0.88 before ${series} leaves the maintained series.`);
    assert.deepEqual(f.evidence, [{ file: 'package.json', setting: 'react-native', value: version }]);
  }
});

test('three-behind: sure, high, the explanation names the three maintained series', () => {
  const { findings } = run('three-behind');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'React Native 0.85.3: 3 minor releases behind (as of 2026-12-01)');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.equal(
    f.explanation,
    `${MAINTAINED} 0.85 is not among them. For an unsupported version no new releases are to be expected, except for very important regressions (reactnative.dev, Releases Overview).`,
  );
  assert.equal(f.fix, 'Upgrade to a maintained series (0.88, 0.87 or 0.86).');
  assert.deepEqual(f.evidence, [{ file: 'package-lock.json', setting: 'react-native', value: '0.85.3' }]);
});

test('newer-than-table: nothing and the note', () => {
  const r = run('newer-than-table');
  assert.deepEqual(r.findings, []);
  assert.deepEqual(r.notChecked, [
    { what: 'react native version', reason: 'React Native 0.89.0 is newer than the release table of 2026-12-01' },
  ]);
});

test('range-only and pre-release: check by hand, medium', () => {
  for (const [name, value] of [
    ['range-only', '^0.88.0'],
    ['pre-release', '0.89.0-rc.1'],
  ] as const) {
    const { findings } = run(name);
    assert.equal(findings.length, 1, name);
    const f = findings[0]!;
    assert.equal(f.title, 'The React Native version could not be read', name);
    assert.equal(f.rank, 'medium', name);
    assert.equal(f.confidence, 'check-by-hand', name);
    assert.equal(f.explanation, `The scan could not read which React Native version this app uses. ${MAINTAINED}`);
    assert.equal(f.fix, 'Find the installed version; if its series is older than 0.86, upgrade to a maintained series.');
    assert.deepEqual(f.evidence, [{ file: 'package.json', setting: 'react-native', value }], name);
  }
});

test('expo-three-behind: sure, high', () => {
  const { findings } = run('expo-three-behind');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'React Native 0.85.0: 3 minor releases behind (as of 2026-12-01)');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [{ file: 'package-lock.json', setting: 'react-native', value: '0.85.0' }]);
});

test('a table with two series gives the note', () => {
  const r = run('three-behind', {
    generatedAt: '2026-12-01T09:00:00.000Z',
    releases: [{ version: '0.87.0' }, { version: '0.88.0' }, { version: '0.88.1' }, { version: '0.89.0-rc.1' }],
  });
  assert.deepEqual(r.findings, []);
  assert.deepEqual(r.notChecked, [
    { what: 'react native version', reason: 'the release table holds fewer than three minor series' },
  ]);
});

test('the real data file gives at least three series and a date', () => {
  const table: ReleaseTable = releases;
  assert.match(table.generatedAt.slice(0, 10), /^\d{4}-\d{2}-\d{2}$/);
  const series = new Set(
    table.releases.map((r) => parseVersion(r.version)).filter((v) => v !== null).map((v) => `${v[0]}.${v[1]}`),
  );
  assert.ok(series.size >= 3);
  // The registered check runs on that file.
  assert.equal(reactNativeVersionBehind.id, CHECK);
  const result = reactNativeVersionBehind.run(buildModel({ root: fixture(CHECK, 'three-behind') }, emptyConfig()));
  assert.equal(result.findings.length, 1);
  assert.match(result.findings[0]!.title, new RegExp(`\\(as of ${table.generatedAt.slice(0, 10)}\\)$`));
});

test('the check is registered after font-size-capped', () => {
  const ids = ALL_CHECKS.map((c) => c.id);
  assert.equal(ids[ids.indexOf(CHECK) - 1], 'font-size-capped');
  assert.equal(ids[ids.indexOf(CHECK) + 1], 'ios-scene-lifecycle-missing');
  assert.ok(ALL_CHECKS.includes(reactNativeVersionBehind));
});

test('a sure finding carries upgrade: true; a check-by-hand finding and the low New Architecture finding do not', () => {
  const medium = run('one-behind').findings[0]!;
  assert.equal(medium.confidence, 'sure');
  assert.equal(medium.rank, 'medium');
  assert.equal(medium.upgrade, true);
  const high = run('three-behind').findings[0]!;
  assert.equal(high.confidence, 'sure');
  assert.equal(high.rank, 'high');
  assert.equal(high.upgrade, true);
  const byHand = run('range-only').findings[0]!;
  assert.equal(byHand.confidence, 'check-by-hand');
  assert.equal('upgrade' in byHand, false);
});
