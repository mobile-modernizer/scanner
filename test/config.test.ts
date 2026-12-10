import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CONFIG_FILE, emptyConfig, globMatch, loadConfig } from '../src/config.ts';
import { createReader, readConfigFile } from '../src/model/reader.ts';
import { countLine, renderMarkdown, renderOwnerSummary } from '../src/report/markdown.ts';
import { scan } from '../src/scan.ts';
import type { Finding, Report } from '../src/types.ts';
import { fixture, runCli, tempDir } from './helpers.ts';

const CAPS = 'font-size-capped';
const HIGH_TITLE = 'Text size capped below 1.5×';
const BY_HAND_TITLE = 'Text size limits the scan cannot judge';
const PORTRAIT_REASON = 'Portrait is essential for the camera screen.';
const NO_COUNTS = {
  high: { sure: 0, 'check-by-hand': 0 },
  medium: { sure: 0, 'check-by-hand': 0 },
  low: { sure: 0, 'check-by-hand': 0 },
};

function scanConfig(name: string): Report {
  return scan({ root: fixture('_config', name), now: new Date(0) });
}

function capFindings(report: Report): Finding[] {
  return report.findings.filter((f) => f.check === CAPS);
}

function writeFile(root: string, rel: string, text: string): void {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
}

/** A temporary folder with an app at `app/` (package.json and one source file) and the config text given. */
function makeApp(config: string | null): { base: string; app: string } {
  const base = tempDir('mm-scanner-config-');
  const app = join(base, 'app');
  writeFile(app, 'package.json', JSON.stringify({ name: 'example', private: true, dependencies: { 'react-native': '0.89.0' } }));
  writeFile(app, 'src/App.tsx', 'export const App = () => null;\n');
  if (config !== null) writeFile(app, CONFIG_FILE, config);
  return { base, app };
}

// Reading the file

test('none: no config gives the empty config, file null, no note and no stale line', () => {
  const loaded = loadConfig(createReader(fixture('_config', 'none')));
  assert.deepEqual(loaded, { config: emptyConfig(), notChecked: [], stale: [] });
  assert.equal(loaded.config.file, null);
  const report = scanConfig('none');
  assert.deepEqual(report.config, { file: null, textComponents: [], ignore: [] });
  assert.deepEqual(report.staleConfig, []);
  assert.deepEqual(report.notChecked.filter((n) => n.what === CONFIG_FILE), []);
});

test('broken: a file that is not YAML gives one note "could not parse: …" and the scan runs', () => {
  const report = scanConfig('broken');
  const notes = report.notChecked.filter((n) => n.what === CONFIG_FILE);
  assert.equal(notes.length, 1, JSON.stringify(report.notChecked));
  assert.match(notes[0]!.reason, /^could not parse: /);
  assert.deepEqual(report.config, { file: null, textComponents: [], ignore: [] });
  assert.ok(report.summary.filesRead > 0);
});

test('not-keys: a file that holds a list gives "could not parse: the file does not hold keys"', () => {
  const report = scanConfig('not-keys');
  assert.deepEqual(
    report.notChecked.filter((n) => n.what === CONFIG_FILE),
    [{ what: CONFIG_FILE, reason: 'could not parse: the file does not hold keys' }],
  );
  assert.deepEqual(report.staleConfig, []);
});

test('unknown-key: "unknown key: colour"', () => {
  assert.ok(scanConfig('unknown-key').staleConfig.includes('unknown key: colour'));
});

test('a key that is not a list gives "<key>: not a list"', () => {
  const report = scanConfig('unknown-key');
  assert.deepEqual(report.staleConfig, ['unknown key: colour', 'ignore: not a list']);
  assert.deepEqual(report.config.ignore, []);
});

// ignore

test("ignore-folder: a limit of 1.2 under src/legacy is in no finding and not in the inventory; summary.excluded holds { what: 'src/legacy/**', count: 1 }", () => {
  const report = scanConfig('ignore-folder');
  assert.deepEqual(capFindings(report), []);
  assert.deepEqual(report.inventory.filter((i) => i.file.startsWith('src/legacy/')), []);
  assert.deepEqual(report.summary.excluded, [{ what: 'src/legacy/**', count: 1, config: true }]);
  assert.deepEqual(report.config.ignore, ['src/legacy/**']);
  assert.deepEqual(report.staleConfig, []);
});

test('ignore-nothing: "ignore, entry 1 (src/gone/**): skipped nothing"', () => {
  const report = scanConfig('ignore-nothing');
  assert.deepEqual(report.staleConfig, ['ignore, entry 1 (src/gone/**): skipped nothing']);
  assert.deepEqual(report.config.ignore, []);
});

test('ignore-leaves: "../other/**" and "/tmp/**" give "leaves the app" and are not applied', () => {
  const report = scanConfig('ignore-leaves');
  assert.deepEqual(report.staleConfig, [
    'ignore, entry 1 (../other/**): leaves the app',
    'ignore, entry 2 (/tmp/**): leaves the app',
  ]);
  assert.deepEqual(report.config.ignore, []);
  assert.deepEqual(report.summary.excluded, []);
});

test('an ignore pattern that names the Info.plist does not stop the plist from being read', () => {
  const report = scanConfig('ignore-plist');
  const locked = report.findings.filter((f) => f.check === 'ios-orientation-locked');
  assert.equal(locked.length, 1, JSON.stringify(report.findings.map((f) => f.title)));
  assert.equal(locked[0]!.evidence[0]!.file, 'ios/App/Info.plist');
  assert.deepEqual(report.staleConfig, ['ignore, entry 1 (ios/App/Info.plist): skipped nothing']);
});

// textComponents

test("text-component-package: with the entry { name: Label, from: '@acme/ui' }, 1.2 on Label is in the sure, high finding; Report.config names the entry; the Markdown holds the line \"names 1 component as text\"", () => {
  const report = scanConfig('text-component-package');
  const high = capFindings(report).find((f) => f.title === HIGH_TITLE);
  assert.ok(high, JSON.stringify(capFindings(report).map((f) => f.title)));
  assert.equal(high.confidence, 'sure');
  assert.equal(high.rank, 'high');
  assert.deepEqual(high.evidence.map((e) => `${e.file}:${e.line}`), ['src/App.tsx:8']);
  assert.equal(capFindings(report).some((f) => f.title === BY_HAND_TITLE), false);
  assert.deepEqual(report.config, {
    file: CONFIG_FILE,
    textComponents: [{ name: 'Label', from: '@acme/ui' }],
    ignore: [],
  });
  assert.deepEqual(report.staleConfig, []);
  const md = renderMarkdown(report);
  assert.ok(
    md.includes(
      "The team's config file names 1 component as text: `Label from @acme/ui`. The scan takes text props on them as it takes them on Text.",
    ),
    md,
  );
  const lines = md.split('\n');
  const paragraph = lines.findIndex((l) => l.startsWith('Take the findings one at a time.'));
  // The line that the config file was read stands between the paragraph and this line.
  assert.equal(lines[paragraph + 2], "The team's config file .mobile-modernizer.yml was read; what it changed is marked in this report.");
  assert.ok(lines[paragraph + 4]!.startsWith("The team's config file names 1 component as text"));
});

test('without a config file no line names components as text', () => {
  assert.equal(renderMarkdown(scanConfig('none')).includes('as text:'), false);
});

test('text-component-file: the app\'s own Text, which builds an object and spreads it onto a library\'s element, is known with { name: Text, from: src/components/Typography }', () => {
  const report = scanConfig('text-component-file');
  const high = capFindings(report).find((f) => f.title === HIGH_TITLE);
  assert.ok(high, JSON.stringify(capFindings(report).map((f) => f.title)));
  assert.equal(high.confidence, 'sure');
  assert.deepEqual(high.evidence.map((e) => `${e.file}:${e.line}`), ['src/App.tsx:8']);
  assert.deepEqual(report.staleConfig, []);
});

test('text-component-file without its config: the same place is check by hand', () => {
  const { base, app } = makeApp(null);
  try {
    cpSync(fixture('_config', 'text-component-file', 'src'), join(app, 'src'), { recursive: true });
    const report = scan({ root: app, now: new Date(0) });
    assert.deepEqual(capFindings(report).map((f) => f.title), [BY_HAND_TITLE]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('text-component-other-module: an element of the same name from another package stays check by hand', () => {
  const report = scanConfig('text-component-other-module');
  assert.deepEqual(capFindings(report).map((f) => [f.title, f.confidence]), [[BY_HAND_TITLE, 'check-by-hand']]);
  assert.deepEqual(report.staleConfig, ['textComponents, entry 1 (Label): no element of the app uses it']);
  assert.deepEqual(report.config.textComponents, []);
});

test('text-component-unused: "textComponents, entry 1 (Caption): no element of the app uses it"', () => {
  const report = scanConfig('text-component-unused');
  assert.deepEqual(report.staleConfig, ['textComponents, entry 1 (Caption): no element of the app uses it']);
});

test('textComponents: an entry without a name gives "no name"', () => {
  const { base, app } = makeApp('textComponents:\n  - from: "@acme/ui"\n  - ""\n');
  try {
    assert.deepEqual(loadConfig(createReader(app)).stale, [
      'textComponents, entry 1: no name',
      'textComponents, entry 2: no name',
    ]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('pressables-only: the key gives no stale line and changes nothing', () => {
  const report = scanConfig('pressables-only');
  assert.deepEqual(report.staleConfig, []);
  const plain = scanConfig('none');
  assert.deepEqual(report.findings, plain.findings);
  assert.deepEqual(report.summary, plain.summary);
  assert.deepEqual(
    report.notChecked.filter((n) => n.what === CONFIG_FILE),
    [],
  );
});

test('intended: entries that cannot be applied give their stale lines', () => {
  const { base, app } = makeApp(
    [
      'intended:',
      '  - just text',
      '  - check: no-such-check',
      '    where: x',
      '    reason: y',
      '  - check: ios-orientation-locked',
      '    reason: y',
      '  - check: ios-orientation-locked',
      '    where: ios/App/Info.plist',
      '  - check: ios-orientation-locked',
      '    where: ios/App/Info.plist',
      '    reason: Portrait is essential.',
      '',
    ].join('\n'),
  );
  try {
    const loaded = loadConfig(createReader(app));
    assert.deepEqual(loaded.stale, [
      'intended, entry 1: not readable',
      'intended, entry 2: unknown check no-such-check',
      'intended, entry 3: no where',
      'intended, entry 4: no reason',
    ]);
    assert.deepEqual(loaded.config.intended, [
      { check: 'ios-orientation-locked', where: 'ios/App/Info.plist', reason: 'Portrait is essential.', entry: 5 },
    ]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('texts taken from the file are clipped: a name, a pattern and a where to 80 characters, a reason to 300 on one line', () => {
  const long = 'a'.repeat(200);
  const reason = `${'r'.repeat(150)}\n${'s'.repeat(250)}`;
  const { base, app } = makeApp(
    [
      'textComponents:',
      `  - ${long}`,
      'ignore:',
      `  - ${long}`,
      'intended:',
      '  - check: font-size-capped',
      `    where: ${long}`,
      `    reason: ${JSON.stringify(reason)}`,
      `${long}: 1`,
      '',
    ].join('\n'),
  );
  try {
    const { config, stale } = loadConfig(createReader(app));
    assert.equal(config.textComponents[0]!.name.length, 80);
    assert.equal(config.ignore[0]!.length, 80);
    assert.equal(config.intended[0]!.where.length, 80);
    assert.equal(config.intended[0]!.reason.length, 300);
    assert.equal(config.intended[0]!.reason.includes('\n'), false);
    assert.ok(stale.every((line) => line.length < 120), JSON.stringify(stale));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// globMatch

test('globMatch: * does not cross /', () => {
  assert.equal(globMatch('src/*.tsx', 'src/App.tsx'), true);
  assert.equal(globMatch('src/*.tsx', 'src/a/App.tsx'), false);
  assert.equal(globMatch('*', 'src/App.tsx'), true);
  assert.equal(globMatch('*/*.tsx', 'src/a/App.tsx'), false);
});

test('globMatch: ** does', () => {
  assert.equal(globMatch('src/**', 'src/a/b/App.tsx'), true);
  assert.equal(globMatch('**/App.tsx', 'src/a/App.tsx'), true);
  assert.equal(globMatch('src/**/App.tsx', 'lib/a/App.tsx'), false);
});

test('globMatch: a pattern ending in / matches below it', () => {
  assert.equal(globMatch('src/legacy/', 'src/legacy/Old.tsx'), true);
  assert.equal(globMatch('src/legacy/', 'src/legacy/a/b.tsx'), true);
  assert.equal(globMatch('src/legacy/', 'src/legacyOld.tsx'), false);
});

test('globMatch: the whole path must match; case differs; other characters stand for themselves', () => {
  assert.equal(globMatch('src/App.tsx', 'src/App.tsx'), true);
  assert.equal(globMatch('src/app.tsx', 'src/App.tsx'), false);
  assert.equal(globMatch('src/App', 'src/App.tsx'), false);
  assert.equal(globMatch('src/A?p.tsx', 'src/App.tsx'), false);
  assert.equal(globMatch('src/[A]pp.tsx', 'src/[A]pp.tsx'), true);
  assert.equal(globMatch('android:screenOrientation', 'android:screenOrientation'), true);
});

test('globMatch: a pattern of sixty * against a path of 2,000 characters answers in under one second', () => {
  const pattern = `${'*'.repeat(60)}b`;
  const path = 'a'.repeat(2000);
  const started = performance.now();
  assert.equal(globMatch(pattern, path), false);
  assert.equal(globMatch(`${'*/'.repeat(30)}b`, `${'a/'.repeat(999)}a`), false);
  assert.equal(globMatch(`${'**a'.repeat(60)}b`, 'a'.repeat(2000)), false);
  assert.ok(performance.now() - started < 1000);
});

test('globMatch: **/x matches x, a/x and a/b/x; src/**/App.tsx matches src/App.tsx and src/a/b/App.tsx', () => {
  assert.equal(globMatch('**/x', 'x'), true);
  assert.equal(globMatch('**/x', 'a/x'), true);
  assert.equal(globMatch('**/x', 'a/b/x'), true);
  assert.equal(globMatch('**/x', 'ax'), false);
  assert.equal(globMatch('src/**/App.tsx', 'src/App.tsx'), true);
  assert.equal(globMatch('src/**/App.tsx', 'src/a/b/App.tsx'), true);
  assert.equal(globMatch('src/**/App.tsx', 'srcApp.tsx'), false);
  assert.equal(globMatch('src/**/App.tsx', 'src/MyApp.tsx'), false);
  // `**` elsewhere stays any run of characters.
  assert.equal(globMatch('src/a**', 'src/a/b/c.tsx'), true);
});

test('globMatch: a pattern without / matches a name at any depth: *.snap, Info.plist; it does not match a part of a name (plist does not match Info.plist)', () => {
  assert.equal(globMatch('*.snap', 'a/b/c.snap'), true);
  assert.equal(globMatch('*.snap', 'c.snap'), true);
  assert.equal(globMatch('*.snap', 'a/b/c.snap.js'), false);
  assert.equal(globMatch('Info.plist', 'ios/App/Info.plist'), true);
  assert.equal(globMatch('Info.plist', 'Info.plist'), true);
  assert.equal(globMatch('plist', 'ios/App/Info.plist'), false);
  assert.equal(globMatch('Info.plist', 'ios/App/MyInfo.plist'), false);
});

test('globMatch: generated/ matches src/a/generated/One.tsx and generated/One.tsx, and not src/generatedX/One.tsx', () => {
  assert.equal(globMatch('generated/', 'src/a/generated/One.tsx'), true);
  assert.equal(globMatch('generated/', 'generated/One.tsx'), true);
  assert.equal(globMatch('generated/', 'src/a/generated/'), true);
  assert.equal(globMatch('generated/', 'src/generatedX/One.tsx'), false);
  assert.equal(globMatch('generated/', 'src/Xgenerated/One.tsx'), false);
  assert.equal(globMatch('generated/', 'src/generated'), false);
});

test('globMatch: with a / inside, the pattern is matched from the app\'s root as before: src/*.tsx does not match a/src/b.tsx', () => {
  assert.equal(globMatch('src/*.tsx', 'a/src/b.tsx'), false);
  assert.equal(globMatch('src/*.tsx', 'src/b.tsx'), true);
  assert.equal(globMatch('ios/App/Info.plist', 'x/ios/App/Info.plist'), false);
  assert.equal(globMatch('src/legacy/', 'a/src/legacy/Old.tsx'), false);
});

test('globMatch: a pattern of sixty * without a / against a path of 2,000 characters answers in under one second', () => {
  const started = performance.now();
  assert.equal(globMatch(`${'*'.repeat(60)}b`, 'a'.repeat(2000)), false);
  assert.equal(globMatch(`${'*'.repeat(60)}b`, `${'a/'.repeat(999)}a`), false);
  assert.equal(globMatch(`${'*a'.repeat(60)}b`, `${'a/'.repeat(999)}a`), false);
  assert.equal(globMatch(`${'**/'.repeat(60)}b`, `${'a/'.repeat(999)}a`), false);
  assert.ok(performance.now() - started < 1000);
});

test('ignore-by-name: the two files below a folder named generated are in no finding and not in the inventory; the third file\'s limit is in the finding; summary.excluded holds the pattern with the count of what it skipped', () => {
  const report = scanConfig('ignore-by-name');
  const files = JSON.stringify([...report.findings, ...report.accepted, ...report.inventory]);
  assert.equal(files.includes('generated'), false);
  assert.deepEqual(
    report.inventory.map((i) => i.file),
    ['src/Keep.tsx'],
  );
  const high = capFindings(report).find((f) => f.title === HIGH_TITLE);
  assert.ok(high);
  assert.deepEqual(
    high.evidence.map((e) => [e.file, e.value]),
    [['src/Keep.tsx', '1.2']],
  );
  assert.deepEqual(
    report.summary.excluded.filter((x) => x.what === 'generated/'),
    [{ what: 'generated/', count: 2, config: true }],
  );
  assert.deepEqual(report.config.ignore, ['generated/']);
  assert.deepEqual(report.staleConfig, []);
});

test('intended-by-name: the place in Price.tsx is accepted with its reason; the place in Other.tsx is not; the finding stays whole', () => {
  const report = scanConfig('intended-by-name');
  assert.deepEqual(report.accepted, []);
  const high = capFindings(report).find((f) => f.title === HIGH_TITLE);
  assert.ok(high);
  assert.deepEqual(
    high.evidence.map((e) => [e.file, e.accepted?.reason]),
    [
      ['src/a/Price.tsx', 'The price tag has a fixed height.'],
      ['src/b/Other.tsx', undefined],
    ],
  );
  assert.ok(high.explanation.includes('1.2 (2 places)'), high.explanation);
  assert.deepEqual(report.staleConfig, []);
});

// Files written to hurt

test('a config of 2 MB gives the note "file larger than 1 MB"', () => {
  const { base, app } = makeApp(`ignore:\n  - "${'x'.repeat(2 * 1024 * 1024)}"\n`);
  try {
    const report = scan({ root: app, now: new Date(0) });
    assert.deepEqual(
      report.notChecked.filter((n) => n.what === CONFIG_FILE),
      [{ what: CONFIG_FILE, reason: 'file larger than 1 MB' }],
    );
    assert.deepEqual(report.config, { file: null, textComponents: [], ignore: [] });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a config with aliases nested nine deep gives one note or the empty config in under two seconds', () => {
  const lines = ['a0: &a0 ["lol","lol","lol","lol","lol","lol","lol","lol","lol"]'];
  for (let i = 1; i <= 9; i++) {
    const prev = `*a${i - 1}`;
    lines.push(`a${i}: &a${i} [${Array(9).fill(prev).join(',')}]`);
  }
  lines.push('ignore: *a9');
  const { base, app } = makeApp(`${lines.join('\n')}\n`);
  try {
    const started = performance.now();
    const report = scan({ root: app, now: new Date(0) });
    assert.ok(performance.now() - started < 2000);
    const notes = report.notChecked.filter((n) => n.what === CONFIG_FILE);
    assert.ok(notes.length <= 1, JSON.stringify(notes));
    if (notes.length === 1) assert.match(notes[0]!.reason, /^could not parse: /);
    else assert.deepEqual(report.config, { file: CONFIG_FILE, textComponents: [], ignore: [] });
    assert.ok(JSON.stringify(report).length < 100_000);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a config that is a link to a file outside the app is refused with the reader\'s note', () => {
  const { base, app } = makeApp(null);
  try {
    writeFile(base, 'outside/config.yml', 'ignore:\n  - SECRET-CONTENT-123/**\n');
    symlinkSync(join(base, 'outside/config.yml'), join(app, CONFIG_FILE));
    const report = scan({ root: app, now: new Date(0) });
    assert.deepEqual(
      report.notChecked.filter((n) => n.what === CONFIG_FILE),
      [{ what: CONFIG_FILE, reason: 'a symbolic link that leaves the app, not followed' }],
    );
    const text = JSON.stringify(report);
    assert.equal(text.includes('SECRET-CONTENT-123'), false);
    assert.equal(text.includes(realpathSync(base)), false);
    assert.deepEqual(report.config, { file: null, textComponents: [], ignore: [] });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// intended

/** A copy of a fixture in a temporary folder, with the config text given. */
function copyWithConfig(config: string, ...parts: string[]): { base: string; app: string } {
  const base = tempDir('mm-scanner-config-');
  const app = join(base, 'app');
  cpSync(fixture(...parts), app, { recursive: true });
  writeFileSync(join(app, CONFIG_FILE), config);
  return { base, app };
}

function failOnHigh(root: string): number | null {
  const out = tempDir('mm-scanner-config-out-');
  try {
    return runCli(['scan', root, '--out', out, '--fail-on', 'high']).status;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

test('intended-whole: the finding is in accepted with its reason, not in findings; the counts are zero; --fail-on high exits 0', () => {
  const report = scanConfig('intended-whole');
  assert.deepEqual(report.findings, []);
  assert.equal(report.accepted.length, 1);
  const f = report.accepted[0]!;
  assert.equal(f.check, 'ios-orientation-locked');
  assert.deepEqual(f.intended, { reason: PORTRAIT_REASON });
  assert.ok(f.evidence.every((e) => e.accepted?.reason === PORTRAIT_REASON));
  assert.deepEqual(report.summary.counts, NO_COUNTS);
  assert.deepEqual(report.staleConfig, []);
  assert.equal(failOnHigh(fixture('_config', 'intended-whole')), 0);
});

test('intended-some-places: the finding stays with three places and its explanation still says "3 places"; two items carry accepted with the reason; summary.counts counts it; --fail-on high exits 1', () => {
  const report = scanConfig('intended-some-places');
  assert.deepEqual(report.accepted, []);
  const caps = capFindings(report);
  assert.equal(caps.length, 1);
  const f = caps[0]!;
  assert.equal(f.title, HIGH_TITLE);
  assert.equal(f.evidence.length, 3);
  assert.ok(f.explanation.includes('at 3 places: 1.2 (3 places)'), f.explanation);
  assert.equal('intended' in f, false);
  assert.deepEqual(
    f.evidence.map((e) => [e.file, e.accepted?.reason ?? null]),
    [
      ['src/a/One.tsx', 'Price tags have a fixed height.'],
      ['src/a/Two.tsx', 'Price tags have a fixed height.'],
      ['src/b/Three.tsx', null],
    ],
  );
  assert.equal(report.summary.counts.high.sure, 1);
  assert.equal(failOnHigh(fixture('_config', 'intended-some-places')), 1);
  const plain = scan({ root: fixture('_config', 'intended-some-places'), now: new Date(0) });
  assert.equal(plain.findings[0]!.id, f.id);
});

test('intended-by-setting: where equal to the item\'s setting accepts it', () => {
  const report = scanConfig('intended-by-setting');
  assert.deepEqual(report.findings.filter((f) => f.check === 'large-screen-locked'), []);
  assert.equal(report.accepted.length, 1);
  assert.equal(report.accepted[0]!.evidence[0]!.setting, 'android:screenOrientation');
  assert.deepEqual(report.accepted[0]!.intended, { reason: 'The scanner screen needs a fixed orientation.' });
  assert.deepEqual(report.storeDates.find((d) => d.id === 'play-target-37')!.findings, []);
});

test('intended-by-hand: a check-by-hand finding moves to accepted', () => {
  const report = scanConfig('intended-by-hand');
  assert.deepEqual(capFindings(report), []);
  assert.deepEqual(
    report.accepted.map((f) => [f.title, f.confidence]),
    [[BY_HAND_TITLE, 'check-by-hand']],
  );
  assert.equal(report.summary.counts.medium['check-by-hand'], 0);
});

test('intended-nothing: "intended, entry 1 (ios-orientation-locked, ios/Gone/Info.plist): matches nothing"', () => {
  const report = scanConfig('intended-nothing');
  assert.deepEqual(report.staleConfig, ['intended, entry 1 (ios-orientation-locked, ios/Gone/Info.plist): matches nothing']);
  assert.deepEqual(report.accepted, []);
  assert.equal(report.findings.filter((f) => f.check === 'ios-orientation-locked').length, 1);
});

test('an accepted finding is in no store date\'s list and is not counted by the owner\'s summary', () => {
  const { base, app } = copyWithConfig(
    'intended:\n  - check: ios-scene-lifecycle-missing\n    where: ios/App/Info.plist\n    reason: The app moves to scenes next quarter.\n',
    'ios-scene-lifecycle-missing',
    'manifest-missing',
  );
  try {
    const report = scan({ root: app, now: new Date(0) });
    assert.deepEqual(report.accepted.map((f) => f.check), ['ios-scene-lifecycle-missing']);
    assert.deepEqual(report.findings, []);
    for (const d of report.storeDates) assert.deepEqual(d.findings, [], d.id);
    const summary = renderOwnerSummary(report);
    // The accepted finding keeps its store date on the first screen; it is not counted.
    assert.equal(summary.includes('The scan has no finding for the 7 store dates'), false, summary);
    assert.ok(summary.includes(' 1 finding, accepted by the team: The app does not declare the scene life cycle.\n\nThe other 6 dates'), summary);
    assert.ok(summary.includes(countLine(report)));
    assert.match(countLine(report), /^The scan has no finding from its \d+ checks\.$/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('two entries with different reasons that together accept every place give intended.reason "<a> / <b>"', () => {
  const { base, app } = copyWithConfig(
    [
      'intended:',
      '  - check: font-size-capped',
      "    where: 'src/a/**'",
      '    reason: Price tags have a fixed height.',
      '  - check: font-size-capped',
      "    where: 'src/b/*.tsx'",
      '    reason: The footer is a fixed bar.',
      '',
    ].join('\n'),
    '_config',
    'intended-some-places',
  );
  try {
    const report = scan({ root: app, now: new Date(0) });
    assert.deepEqual(capFindings(report), []);
    assert.equal(report.accepted.length, 1);
    assert.deepEqual(report.accepted[0]!.intended, { reason: 'Price tags have a fixed height. / The footer is a fixed bar.' });
    assert.deepEqual(report.staleConfig, []);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('an item takes the reason of the first entry that matches it', () => {
  const { base, app } = copyWithConfig(
    [
      'intended:',
      '  - check: font-size-capped',
      "    where: 'src/**'",
      '    reason: First.',
      '  - check: font-size-capped',
      "    where: 'src/a/**'",
      '    reason: Second.',
      '',
    ].join('\n'),
    '_config',
    'intended-some-places',
  );
  try {
    const report = scan({ root: app, now: new Date(0) });
    assert.deepEqual(report.accepted[0]!.intended, { reason: 'First.' });
    assert.deepEqual(report.staleConfig, ['intended, entry 2 (font-size-capped, src/a/**): already matched by entry 1']);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a reason with a line break and 400 characters is one line of 300 characters in the report', () => {
  const reason = `${'a'.repeat(200)}\n${'b'.repeat(200)}`;
  const { base, app } = copyWithConfig(
    `intended:\n  - check: ios-orientation-locked\n    where: ios/App/Info.plist\n    reason: ${JSON.stringify(reason)}\n`,
    '_config',
    'intended-whole',
  );
  try {
    const report = scan({ root: app, now: new Date(0) });
    const shown = report.accepted[0]!.intended!.reason;
    assert.equal(shown.length, 300);
    assert.equal(shown.includes('\n'), false);
    assert.ok(shown.startsWith(`${'a'.repeat(200)} b`));
    assert.equal(report.accepted[0]!.evidence[0]!.accepted!.reason, shown);
    const md = renderMarkdown(report);
    assert.ok(md.split('\n').some((l) => l === `Accepted: ${shown}`));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('_config/ignore-src-star: summary.excluded holds src/* with config: true and the count of the files it left out; the first screen names the files left out', () => {
  const report = scanConfig('ignore-src-star');
  assert.deepEqual(report.summary.excluded, [{ what: 'src/*', count: 3, config: true }]);
  assert.equal(report.summary.filesRead, 0);
  assert.deepEqual(capFindings(report), []);
  const summary = renderOwnerSummary(report);
  assert.ok(
    summary.includes('\nThe team\'s config file left out 3 files from the scan; see "Left out of the scan" under "Not checked".'),
    summary,
  );
});

// accept-dated: accepted findings keep their store dates

test('accept-dated: storeDates of apple-scene and play-target-36 hold the accepted ids in accepted and none in findings', () => {
  const report = scanConfig('accept-dated');
  const scene = report.accepted.find((f) => f.check === 'ios-scene-lifecycle-missing');
  const target = report.accepted.find((f) => f.check === 'android-target-sdk');
  assert.ok(scene && target);
  const row = (id: string) => report.storeDates.find((d) => d.id === id)!;
  assert.deepEqual(row('apple-scene').accepted, [scene.id]);
  assert.deepEqual(row('apple-scene').findings, []);
  assert.deepEqual(row('play-target-36').accepted, [target.id]);
  assert.deepEqual(row('play-target-36').findings, []);
  for (const d of report.storeDates) if (d.id !== 'apple-scene' && d.id !== 'play-target-36') assert.deepEqual(d.accepted, [], d.id);
});

test('accept-dated: the first screen has an item for each of the two dates with "1 finding, accepted by the team: <title>."; the third dated finding (UIDesignRequiresCompatibility) keeps its normal line', () => {
  const report = scanConfig('accept-dated');
  const items = renderOwnerSummary(report).split('\n').filter((l) => l.startsWith('- **'));
  assert.equal(items.length, 3, items.join('\n'));
  assert.ok(items[0]!.startsWith('- **Since 31 August 2026, Google Play.** New apps and app updates must target API level 36 or higher.'), items[0]);
  assert.ok(items[0]!.endsWith(' 1 finding, accepted by the team: Target SDK 34 is below 36.'), items[0]);
  assert.ok(items[1]!.startsWith('- **With the iOS 27 SDK (required for uploads from April 2027), App Store.** '), items[1]);
  assert.ok(items[1]!.endsWith(' 1 finding, accepted by the team: The app does not declare the scene life cycle.'), items[1]);
  assert.ok(items[2]!.endsWith(' 1 finding: The Liquid Glass opt-out key is set.'), items[2]);
  assert.equal(renderOwnerSummary(report).includes('The scan has no finding for the'), false);
});

// Stale lines the scan can tell

test('two identical intended entries: the second is "already matched by entry 1"', () => {
  const entry = ['  - check: font-size-capped', "    where: 'src/a/**'", '    reason: Price tags have a fixed height.'];
  const { base, app } = copyWithConfig(
    ['intended:', ...entry, ...entry, '  - check: font-size-capped', "    where: 'src/gone/**'", '    reason: Gone.', ''].join('\n'),
    '_config',
    'intended-some-places',
  );
  try {
    const report = scan({ root: app, now: new Date(0) });
    assert.deepEqual(report.staleConfig, [
      'intended, entry 2 (font-size-capped, src/a/**): already matched by entry 1',
      'intended, entry 3 (font-size-capped, src/gone/**): matches nothing',
    ]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('an entry whose places were taken by two earlier entries names the first of them', () => {
  const { base, app } = copyWithConfig(
    [
      'intended:',
      '  - check: font-size-capped',
      "    where: 'src/a/One.tsx'",
      '    reason: One.',
      '  - check: font-size-capped',
      "    where: 'src/a/Two.tsx'",
      '    reason: Two.',
      '  - check: font-size-capped',
      "    where: 'src/a/**'",
      '    reason: Both.',
      '',
    ].join('\n'),
    '_config',
    'intended-some-places',
  );
  try {
    const report = scan({ root: app, now: new Date(0) });
    assert.deepEqual(report.staleConfig, ['intended, entry 3 (font-size-capped, src/a/**): already matched by entry 1']);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('an entry that takes one place no earlier entry took is not stale', () => {
  const { base, app } = copyWithConfig(
    [
      'intended:',
      '  - check: font-size-capped',
      "    where: 'src/a/One.tsx'",
      '    reason: One.',
      '  - check: font-size-capped',
      "    where: 'src/a/**'",
      '    reason: Both.',
      '',
    ].join('\n'),
    '_config',
    'intended-some-places',
  );
  try {
    assert.deepEqual(scan({ root: app, now: new Date(0) }).staleConfig, []);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a duplicate key in the config file gives a note whose reason does not end with ":"', () => {
  const { base, app } = makeApp('ignore: []\nignore: []\n');
  try {
    const report = scan({ root: app, now: new Date(0) });
    const notes = report.notChecked.filter((n) => n.what === CONFIG_FILE);
    assert.equal(notes.length, 1);
    assert.match(notes[0]!.reason, /^could not parse: \S/);
    assert.equal(notes[0]!.reason, 'could not parse: Map keys must be unique at line 2, column 1');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('textComponents with {name: Text, from: react-native} is stale "already known as text"; {name: Text} without from is applied when an element uses it', () => {
  const app1 = makeApp(
    [
      'textComponents:',
      '  - name: Text',
      '    from: react-native',
      '  - name: TextInput',
      '    from: react-native',
      '  - name: Animated.Text',
      '    from: react-native-reanimated',
      '',
    ].join('\n'),
  );
  try {
    writeFile(
      app1.app,
      'src/App.tsx',
      "import { Text } from 'react-native';\nexport const App = () => <Text maxFontSizeMultiplier={1.2}>Hi</Text>;\n",
    );
    const report = scan({ root: app1.app, now: new Date(0) });
    assert.deepEqual(report.staleConfig, [
      'textComponents, entry 1 (Text): already known as text',
      'textComponents, entry 2 (TextInput): already known as text',
      'textComponents, entry 3 (Animated.Text): already known as text',
    ]);
    assert.deepEqual(report.config.textComponents, []);
  } finally {
    rmSync(app1.base, { recursive: true, force: true });
  }

  const app2 = copyWithConfig('textComponents:\n  - name: Text\n', '_config', 'text-component-file');
  try {
    const report = scan({ root: app2.app, now: new Date(0) });
    assert.deepEqual(report.staleConfig, []);
    assert.deepEqual(report.config.textComponents, [{ name: 'Text' }]);
    const high = capFindings(report).find((f) => f.title === HIGH_TITLE);
    assert.ok(high, JSON.stringify(capFindings(report).map((f) => f.title)));
  } finally {
    rmSync(app2.base, { recursive: true, force: true });
  }
});

test('readConfigFile: a folder, a missing file and a file over 1 MB; a plain file gives its base name and text', () => {
  const dir = tempDir();
  try {
    const folder = readConfigFile(dir);
    assert.ok('reason' in folder);
    assert.equal(folder.reason, 'not a file');
    assert.equal(folder.name, dir.split('/').pop());

    const missing = readConfigFile(join(dir, 'missing.yml'));
    assert.ok('reason' in missing);
    assert.equal(missing.name, 'missing.yml');
    assert.equal(missing.reason, 'could not read: ENOENT');

    writeFileSync(join(dir, 'large.yml'), 'x'.repeat(1024 * 1024 + 1));
    assert.deepEqual(readConfigFile(join(dir, 'large.yml')), { name: 'large.yml', source: { tooLarge: true } });

    writeFileSync(join(dir, 'team.yml'), 'ignore: []\n');
    assert.deepEqual(readConfigFile(join(dir, 'team.yml')), { name: 'team.yml', source: { text: 'ignore: []\n' } });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
