import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { RULE_NAMES, renderSarif } from '../src/report/sarif.ts';
import { scan } from '../src/scan.ts';
import { STORE_DATES } from '../src/store-dates.ts';
import type { CheckId, Finding, Report } from '../src/types.ts';
import { fixture } from './helpers.ts';

/** An empty, valid report; `parts` replaces what a test sets. */
function makeReport(parts: Partial<Report> = {}): Report {
  return {
    formatVersion: 1,
    scanner: { name: 'mm-scanner', version: '0.1.0', checks: ALL_CHECKS.map((c) => c.id) },
    scannedAt: '2026-12-09T10:00:00.000Z',
    app: { root: '.', kind: 'bare', platforms: ['ios', 'android'], reactNative: '0.88.1' },
    summary: {
      counts: {
        high: { sure: 0, 'check-by-hand': 0 },
        medium: { sure: 0, 'check-by-hand': 0 },
        low: { sure: 0, 'check-by-hand': 0 },
      },
      filesRead: 3,
      excluded: [],
    },
    storeDates: STORE_DATES.map((d) => ({ ...d, app: null, findings: [], accepted: [] })),
    findings: [],
    accepted: [],
    notChecked: [],
    inventory: [],
    staleConfig: [],
    config: { file: null, textComponents: [], ignore: [] },
    ...parts,
  };
}

function finding(parts: Partial<Finding> & { id: string }): Finding {
  return {
    check: 'font-size-capped',
    title: `Finding ${parts.id}`,
    rank: 'high',
    confidence: 'sure',
    platform: 'both',
    wcag: [],
    evidence: [{ file: 'src/App.tsx', line: 1 }],
    explanation: 'An explanation.',
    fix: 'A fix.',
    ...parts,
  };
}

interface SarifResult {
  ruleId: string;
  level: string;
  message: { text: string };
  locations: { physicalLocation: { artifactLocation: { uri: string }; region?: { startLine: number } } }[];
  properties: Record<string, unknown>;
  partialFingerprints?: unknown;
}

interface SarifLog {
  version: string;
  $schema?: string;
  runs: {
    tool: { driver: { name: string; version: string; informationUri: string; rules: { id: string; shortDescription: { text: string } }[] } };
    results: SarifResult[];
  }[];
}

function sarif(report: Report, base = ''): SarifLog {
  return JSON.parse(renderSarif(report, { base })) as SarifLog;
}

test('the file parses; version is 2.1.0; there is one run; the driver names the scanner, its version and the information address', () => {
  const log = sarif(makeReport());
  assert.equal(log.version, '2.1.0');
  assert.equal('$schema' in log, false);
  assert.equal(log.runs.length, 1);
  const driver = log.runs[0]!.tool.driver;
  assert.equal(driver.name, 'mm-scanner');
  assert.equal(driver.version, '0.1.0');
  assert.equal(driver.informationUri, 'https://mobilemodernizer.ch/');
  assert.deepEqual(driver.rules, []);
  assert.deepEqual(log.runs[0]!.results, []);
});

test('a finding with three places gives three results with the same ruleId and findingId and three locations', () => {
  const f = finding({
    id: 'abc',
    evidence: [
      { file: 'src/a.tsx', line: 3 },
      { file: 'src/b.tsx', line: 4 },
      { file: 'src/c.tsx', line: 5 },
    ],
  });
  const results = sarif(makeReport({ findings: [f] })).runs[0]!.results;
  assert.equal(results.length, 3);
  assert.deepEqual(new Set(results.map((r) => r.ruleId)), new Set(['font-size-capped']));
  assert.deepEqual(new Set(results.map((r) => r.properties['findingId'])), new Set(['abc']));
  assert.deepEqual(
    results.map((r) => [r.locations.length, r.locations[0]!.physicalLocation.artifactLocation.uri, r.locations[0]!.physicalLocation.region?.startLine]),
    [
      [1, 'src/a.tsx', 3],
      [1, 'src/b.tsx', 4],
      [1, 'src/c.tsx', 5],
    ],
  );
  assert.deepEqual(results[0]!.properties, { findingId: 'abc', confidence: 'sure', rank: 'high' });
  assert.equal(results[0]!.message.text, 'Finding abc. An explanation. Fix: A fix.');
});

test('levels: high sure is error, medium sure is warning, low sure is note, a high check-by-hand finding is note and its message begins "Check by hand: "', () => {
  const report = makeReport({
    findings: [
      finding({ id: 'h', rank: 'high' }),
      finding({ id: 'm', rank: 'medium' }),
      finding({ id: 'l', rank: 'low' }),
      finding({ id: 'b', rank: 'high', confidence: 'check-by-hand' }),
    ],
  });
  const results = sarif(report).runs[0]!.results;
  assert.deepEqual(
    results.map((r) => [r.properties['findingId'], r.level]),
    [
      ['h', 'error'],
      ['m', 'warning'],
      ['l', 'note'],
      ['b', 'note'],
    ],
  );
  assert.equal(results[3]!.message.text, 'Check by hand: Finding b. An explanation. Fix: A fix.');
  assert.equal(results[0]!.message.text.startsWith('Check by hand'), false);
});

test('a place without a line has a location without a region; a place with a value ends "At this place: <value>."', () => {
  const f = finding({
    id: 'v',
    title: 'Two\nlines',
    evidence: [{ file: 'ios/App/Info.plist', setting: 'UIApplicationSceneManifest', value: 'absent' }],
    storeDate: 'apple-scene',
  });
  const [r] = sarif(makeReport({ findings: [f] })).runs[0]!.results;
  assert.equal('region' in r!.locations[0]!.physicalLocation, false);
  assert.equal(r!.message.text, 'Two lines. An explanation. Fix: A fix. At this place: absent.');
  assert.deepEqual(r!.properties, { findingId: 'v', confidence: 'sure', rank: 'high', storeDate: 'apple-scene' });
});

test('rules holds only the checks that have a result, each with its name', () => {
  const report = makeReport({
    findings: [
      finding({ id: 'a', check: 'android-target-sdk' }),
      finding({ id: 'b', check: 'ios-orientation-locked' }),
      finding({ id: 'c', check: 'android-target-sdk' }),
      finding({ id: 'd', check: 'react-native-version', evidence: [] }),
    ],
  });
  assert.deepEqual(sarif(report).runs[0]!.tool.driver.rules, [
    { id: 'ios-orientation-locked', shortDescription: { text: 'iOS orientations limited to one' } },
    { id: 'android-target-sdk', shortDescription: { text: 'Android target SDK below 36' } },
  ]);
});

test('RULE_NAMES has a name for every CheckId', () => {
  const ids: CheckId[] = [
    'ios-orientation-locked',
    'large-screen-locked',
    'orientation-code-outdated',
    'size-read-once',
    'font-scaling-off',
    'font-size-capped',
    'tappable-unlabelled',
    'react-native-version',
    'ios-scene-lifecycle-missing',
    'ios-design-compat-key',
    'ios-deployment-target',
    'android-target-sdk',
    'android-edge-to-edge-opt-out',
    'android-restarts-on-resize',
    'new-architecture-off',
    'android-16kb-react-native',
    'android-16kb-library',
    'android-16kb-packaging',
  ];
  assert.deepEqual(Object.keys(RULE_NAMES).sort(), [...ids].sort());
  for (const id of ids) assert.ok(RULE_NAMES[id].length > 0, id);
  assert.equal(RULE_NAMES['font-size-capped'], 'Text size limits below 2×');
  assert.equal(RULE_NAMES['android-16kb-react-native'], "React Native's Android libraries and 16 KB pages");
});

test('an accepted place gives no result; an accepted finding gives none', () => {
  const partly = finding({
    id: 'p',
    evidence: [
      { file: 'src/a/One.tsx', line: 5, accepted: { reason: 'Fixed height.' } },
      { file: 'src/b/Three.tsx', line: 5 },
    ],
  });
  const whole = finding({
    id: 'w',
    check: 'ios-orientation-locked',
    evidence: [{ file: 'ios/App/Info.plist', line: 7, accepted: { reason: 'Camera.' } }],
    intended: { reason: 'Camera.' },
  });
  const log = sarif(makeReport({ findings: [partly], accepted: [whole] }));
  assert.deepEqual(
    log.runs[0]!.results.map((r) => r.locations[0]!.physicalLocation.artifactLocation.uri),
    ['src/b/Three.tsx'],
  );
  assert.deepEqual(log.runs[0]!.tool.driver.rules.map((r) => r.id), ['font-size-capped']);
});

test('no result has partialFingerprints', () => {
  const results = sarif(makeReport({ findings: [finding({ id: 'a' }), finding({ id: 'b', rank: 'low' })] })).runs[0]!.results;
  assert.equal(results.length, 2);
  for (const r of results) assert.equal('partialFingerprints' in r, false);
});

test('a file name with a space, a # and a backtick is percent-encoded in the uri', () => {
  const f = finding({ id: 'e', evidence: [{ file: 'src/my screens/a#b`c.tsx', line: 2 }] });
  const [r] = sarif(makeReport({ findings: [f] })).runs[0]!.results;
  assert.equal(r!.locations[0]!.physicalLocation.artifactLocation.uri, 'src/my%20screens/a%23b%60c.tsx');
});

test('base "apps/mobile/" stands before every uri', () => {
  const report = makeReport({
    findings: [
      finding({ id: 'a', evidence: [{ file: 'src/a.tsx', line: 1 }, { file: 'ios/App/Info.plist' }] }),
      finding({ id: 'b', evidence: [{ file: 'package.json', line: 3 }] }),
    ],
  });
  assert.deepEqual(
    sarif(report, 'apps/mobile/').runs[0]!.results.map((r) => r.locations[0]!.physicalLocation.artifactLocation.uri),
    ['apps/mobile/src/a.tsx', 'apps/mobile/ios/App/Info.plist', 'apps/mobile/package.json'],
  );
});

test('a SARIF message with U+202E holds the escape', () => {
  const f = finding({
    id: 'u',
    title: 'Look \u202Eereh',
    evidence: [{ file: 'src/App.tsx', line: 3, value: 'x\u2028y\u200Bz' }],
  });
  const [r] = sarif(makeReport({ findings: [f] })).runs[0]!.results;
  assert.equal(r!.message.text, 'Look \\u202Eereh. An explanation. Fix: A fix. At this place: x\\u2028y\\u200Bz.');
  assert.equal(/[\p{Cf}\u2028\u2029\u0085]/u.test(JSON.stringify(sarif(makeReport({ findings: [f] })))), false);
});

test('sarif: no uri holds a .. part, also for a plist named through ..', () => {
  const report = scan({ root: fixture('_ios-plist-dotdot') });
  const uris = sarif(report).runs[0]!.results.map((r) => r.locations[0]!.physicalLocation.artifactLocation.uri);
  assert.ok(uris.length > 0);
  for (const u of uris) assert.equal(u.split('/').some((part) => part === '..' || part === '.'), false, u);
});
