import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { scan } from '../src/scan.ts';
import { compareVersions, parseVersion } from '../src/version.ts';
import type { Finding, Report } from '../src/types.ts';
import { fixture, repoRoot } from './helpers.ts';

const CHECK = 'android-16kb-react-native';
const FIX = 'Upgrade React Native to 0.77.0 or later, rebuild the release, and check the built file.';
const ALIGNED_FROM =
  "React Native's published Android libraries are aligned for 16 KB memory pages from 0.77.0 on.";

function run(name: string): { report: Report; findings: Finding[] } {
  const report = scan({ root: fixture(CHECK, name), now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === CHECK);
  for (const f of findings) {
    assert.equal(typeof f.fix, 'string', f.title);
    assert.ok(f.fix.length > 0, f.title);
    assert.equal(f.rank, 'high', f.title);
    assert.equal(f.platform, 'android', f.title);
    assert.deepEqual(f.wcag, [], f.title);
    assert.equal(f.storeDate, 'play-16kb', f.title);
  }
  return { report, findings };
}

function sure(name: string, version: string, file: string): Finding {
  const { findings } = run(name);
  assert.equal(findings.length, 1, name);
  const f = findings[0]!;
  assert.equal(f.title, `React Native ${version}: its Android libraries are not aligned for 16 KB pages`, name);
  assert.equal(f.confidence, 'sure', name);
  assert.equal(
    f.explanation,
    `${ALIGNED_FROM} The newest release of every earlier series (0.71 to 0.76) has 4 KB load segments in all of its 64-bit .so files (read from the files on Maven Central on 8 December 2026).`,
    name,
  );
  assert.equal(f.fix, FIX, name);
  assert.deepEqual(f.evidence, [{ file, setting: 'react-native', value: version }], name);
  return f;
}

function unread(name: string, evidence: { file: string; setting: string; value: string }): void {
  const { findings } = run(name);
  assert.equal(findings.length, 1, name);
  const f = findings[0]!;
  assert.equal(f.title, 'The React Native version could not be read for the 16 KB check', name);
  assert.equal(f.confidence, 'check-by-hand', name);
  assert.equal(f.explanation, `${ALIGNED_FROM} The scan could not read which version this app uses.`, name);
  assert.equal(
    f.fix,
    'Find the installed React Native version; below 0.77.0, upgrade, rebuild the release, and check the built file.',
    name,
  );
  assert.deepEqual(f.evidence, [evidence], name);
}

test('the 16 KB check is registered last, after the New Architecture check', () => {
  const ids = ALL_CHECKS.map((c) => c.id);
  assert.deepEqual(ids.slice(-2), ['new-architecture-off', CHECK]);
});

test('rn-0.74.3 and rn-0.76.9: sure', () => {
  sure('rn-0.74.3', '0.74.3', 'package-lock.json');
  sure('rn-0.76.9', '0.76.9', 'package-lock.json');
});

test('rn-0.71.19: sure, the oldest series read', () => {
  sure('rn-0.71.19', '0.71.19', 'package-lock.json');
});

test('rn-0.70.15: check by hand, older than every version read', () => {
  const { findings } = run('rn-0.70.15');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'React Native 0.70.15 is older than the first release aligned for 16 KB pages');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(
    f.explanation,
    `${ALIGNED_FROM} Versions before 0.71 were not read; they are older than the first aligned release.`,
  );
  assert.equal(f.fix, FIX);
  assert.deepEqual(f.evidence, [{ file: 'package-lock.json', setting: 'react-native', value: '0.70.15' }]);
});

test('rn-0.77.0 and rn-0.88.1: nothing', () => {
  assert.equal(run('rn-0.77.0').findings.length, 0);
  assert.equal(run('rn-0.88.1').findings.length, 0);
});

test('rn-0.77.0-rc.1 and range-only: check by hand with the second title', () => {
  unread('rn-0.77.0-rc.1', { file: 'package-lock.json', setting: 'react-native', value: '0.77.0-rc.1' });
  unread('range-only', { file: 'package.json', setting: 'react-native', value: '^0.76.0' });
});

test('expo-rn-0.76: sure, an Expo app builds for Android too', () => {
  const f = sure('expo-rn-0.76', '0.76.9', 'package-lock.json');
  assert.equal(f.confidence, 'sure');
});

test('ios-only: nothing', () => {
  const { report, findings } = run('ios-only');
  assert.deepEqual(report.app.platforms, ['ios']);
  assert.equal(findings.length, 0);
});

test('the data file names 0.77.0 as the first aligned version and every version below it as not aligned', () => {
  const data = JSON.parse(readFileSync(join(repoRoot, 'data', 'react-native-16kb.json'), 'utf8'));
  assert.equal(data.firstAligned, '0.77.0');
  assert.equal(data.oldestRead, '0.71.19');
  const first = parseVersion(data.firstAligned)!;
  assert.ok(data.versions.length > 0);
  for (const v of data.versions as { version: string; aligned: boolean }[]) {
    const numbers = parseVersion(v.version);
    assert.ok(numbers, v.version);
    assert.equal(v.aligned, compareVersions(numbers, first) >= 0, v.version);
  }
});

test('a 16 KB finding is listed under the store date play-16kb', () => {
  const { report, findings } = run('rn-0.74.3');
  const row = report.storeDates.find((d) => d.id === 'play-16kb');
  assert.ok(row);
  assert.deepEqual(row.findings, [findings[0]!.id]);
  assert.equal(row.app, 'React Native 0.74.3');
});

test('a sure finding carries upgrade: true; a check-by-hand finding and the low New Architecture finding do not', () => {
  const s = run('rn-0.74.3').findings[0]!;
  assert.equal(s.confidence, 'sure');
  assert.equal(s.upgrade, true);
  for (const name of ['rn-0.70.15', 'range-only']) {
    const f = run(name).findings[0]!;
    assert.equal(f.confidence, 'check-by-hand', name);
    assert.equal('upgrade' in f, false, name);
  }
});
