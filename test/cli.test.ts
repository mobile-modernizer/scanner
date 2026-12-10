import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { parseArgs } from '../src/cli.ts';
import { countLine, LIMITS_SENTENCE } from '../src/report/markdown.ts';
import { scan } from '../src/scan.ts';
import { fixture, repoRoot, runCli, tempDir } from './helpers.ts';

test('scan of an empty app gives formatVersion 1 and no findings', () => {
  const report = scan({ root: fixture('_empty-app'), now: new Date(0) });
  assert.equal(report.formatVersion, 1);
  assert.equal(report.findings.length, 0);
  assert.equal(report.scannedAt, '1970-01-01T00:00:00.000Z');
  assert.equal(report.app.reactNative, '0.89.0');
  assert.equal(report.scanner.name, 'mm-scanner');
  assert.deepEqual(report.summary.counts, {
    high: { sure: 0, 'check-by-hand': 0 },
    medium: { sure: 0, 'check-by-hand': 0 },
    low: { sure: 0, 'check-by-hand': 0 },
  });
});

test('cli writes report.json and exits 0', () => {
  const out = tempDir();
  const r = runCli(['scan', fixture('_empty-app'), '--out', out, '--format', 'json']);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  assert.equal(report.formatVersion, 1);
  assert.equal(report.app.root, '.');
  // Output paths are relative: no absolute path of this machine in the report.
  assert.equal(JSON.stringify(report).includes(fixture('_empty-app')), false);
});

test('cli: usage errors exit 2', () => {
  assert.equal(runCli([]).status, 2);
  assert.equal(runCli(['lint']).status, 2);
  assert.equal(runCli(['scan', fixture('_empty-app'), '--format', 'pdf']).status, 2);
  assert.equal(runCli(['scan', fixture('_empty-app'), '--fail-on', 'low']).status, 2);
  assert.equal(runCli(['scan', fixture('_empty-app'), '--bogus']).status, 2);
  assert.equal(runCli(['scan', fixture('_empty-app'), '--out']).status, 2);
  assert.equal(runCli(['scan', fixture('does-not-exist')]).status, 2);
});

test('cli: --fail-on without findings exits 0; md, json and sarif are written', () => {
  const out = tempDir();
  const r = runCli(['scan', fixture('_empty-app'), '--out', out, '--fail-on', 'high', '--format', 'md,json,sarif']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(out, 'report.json')), true);
  assert.equal(existsSync(join(out, 'report.sarif')), true);
  assert.equal(r.stderr, '');
});

test('a default run writes report.json and report.md and prints the count line and the two files', () => {
  const out = tempDir();
  const r = runCli(['scan', fixture('font-size-capped', 'caps-by-rank'), '--out', out]);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  const md = readFileSync(join(out, 'report.md'), 'utf8');
  assert.ok(md.startsWith('# Mobile Modernizer scan\n'));
  assert.ok(md.includes(LIMITS_SENTENCE));
  assert.equal(r.stdout, `${countLine(report)}\nmd: ${join(out, 'report.md')}\njson: ${join(out, 'report.json')}\n`);
  assert.match(r.stdout, /^\d+ findings?: \d+ high, \d+ medium, \d+ low\.\n/);
  assert.equal(r.stderr.includes('md'), false);
});

test('--format json writes no report.md', () => {
  const out = tempDir();
  const r = runCli(['scan', fixture('_empty-app'), '--out', out, '--format', 'json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(out, 'report.md')), false);
  assert.equal(r.stdout, `The scan has no finding from its ${ALL_CHECKS.length} checks.\njson: ${join(out, 'report.json')}\n`);
});

test('the output of a run holds no "Made by"', () => {
  const out = tempDir();
  const r = runCli(['scan', fixture('font-size-capped', 'caps-by-rank'), '--out', out, '--format', 'md,json,sarif']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(`${r.stdout}${r.stderr}`.includes('Made by'), false);
  assert.equal(readFileSync(join(out, 'report.md'), 'utf8').split('Made by').length - 1, 1);
});

/** sha256 of README.md line 20, the fixed limits sentence, as approved. */
const LIMITS_LINE_SHA256 = '4157dac8f861e783f6f79b74eebb7c037b3b722d028916e6aa9db795d3de856d';

test('the README names the three report files, the config file and --fail-on, holds no "not built yet", and line 20 is unchanged', () => {
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');
  const lines = readme.split('\n');
  assert.equal(createHash('sha256').update(`${lines[19]}\n`).digest('hex'), LIMITS_LINE_SHA256);
  // The renderer's limits sentence is the README's line 20.
  assert.equal(lines[19], LIMITS_SENTENCE);
  assert.equal(ALL_CHECKS.length, 15);
  const flat = readme.replace(/\s*\n\s*/g, ' ');
  const status =
    'Status: in development. This version runs fifteen checks and writes the report as JSON (report.json), Markdown (report.md) and SARIF (report.sarif). It reads the config file .mobile-modernizer.yml, and --fail-on sets the exit code.';
  assert.ok(flat.includes(status));
  for (const name of ['report.json', 'report.md', 'report.sarif', '.mobile-modernizer.yml', 'docs/config.md', '--fail-on']) {
    assert.ok(readme.includes(name), name);
  }
  assert.equal(readme.includes('not built yet'), false);
  assert.equal(readme.includes('Made by'), false);
  assert.equal(/compliance|accessible app|passes WCAG|fails WCAG/i.test(readme), false);
  assert.equal(readme.split(/compliant/i).length - 1, 1);
  const args = parseArgs(['scan']);
  assert.ok(args !== 'help');
  assert.deepEqual(args.formats, ['md', 'json']);
});

/** A temporary app with one Text element and the limit given. */
function appWithLimit(limit: string): string {
  const app = tempDir('mm-scanner-cli-app-');
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'example', private: true, dependencies: { react: '19.2.0', 'react-native': '0.89.0' } }));
  mkdirSync(join(app, 'src'));
  writeFileSync(
    join(app, 'src', 'App.tsx'),
    `import React from 'react';\nimport { Text } from 'react-native';\n\nexport const App = () => <Text maxFontSizeMultiplier={${limit}}>Total</Text>;\n`,
  );
  return app;
}

function failOn(root: string, rank?: string): { status: number | null; stderr: string } {
  const out = tempDir('mm-scanner-cli-out-');
  const r = runCli(['scan', root, '--out', out, ...(rank === undefined ? [] : ['--fail-on', rank])]);
  rmSync(out, { recursive: true, force: true });
  return r;
}

test('--fail-on high exits 1 with a sure high finding', () => {
  assert.equal(failOn(fixture('font-size-capped', 'caps-by-rank'), 'high').status, 1);
});

test('--fail-on medium exits 1 with a sure medium finding and with a sure high one', () => {
  const medium = appWithLimit('1.5');
  const high = appWithLimit('1.2');
  try {
    const report = scan({ root: medium, now: new Date(0) });
    assert.deepEqual(report.findings.map((f) => [f.rank, f.confidence]), [['medium', 'sure']]);
    assert.equal(failOn(medium, 'medium').status, 1);
    assert.equal(failOn(medium, 'high').status, 0);
    assert.equal(failOn(high, 'medium').status, 1);
  } finally {
    rmSync(medium, { recursive: true, force: true });
    rmSync(high, { recursive: true, force: true });
  }
});

test('--fail-on high exits 0 when the only high finding is check by hand', () => {
  const root = fixture('android-target-sdk', 'target-unresolved');
  const report = scan({ root, now: new Date(0) });
  assert.ok(report.findings.some((f) => f.rank === 'high' && f.confidence === 'check-by-hand'));
  assert.equal(report.findings.some((f) => f.rank === 'high' && f.confidence === 'sure'), false);
  assert.equal(failOn(root, 'high').status, 0);
});

test('--fail-on low exits 2 and names the option', () => {
  const r = failOn(fixture('_empty-app'), 'low');
  assert.equal(r.status, 2);
  assert.equal(r.stderr.trimEnd().split('\n').length, 1, r.stderr);
  assert.ok(r.stderr.includes('--fail-on'));
});

test('a usage error gives one line', () => {
  for (const args of [['scan', fixture('_empty-app'), '--bogus'], ['scan', fixture('_empty-app'), '--format', 'pdf'], []]) {
    const r = runCli(args);
    assert.equal(r.status, 2);
    assert.equal(r.stderr.trimEnd().split('\n').length, 1, r.stderr);
  }
});

test('without --fail-on the exit code is 0', () => {
  assert.equal(failOn(fixture('font-size-capped', 'caps-by-rank')).status, 0);
});

/** The uris of a SARIF file's results. */
function sarifUris(file: string): string[] {
  const log = JSON.parse(readFileSync(file, 'utf8')) as {
    runs: { results: { locations: { physicalLocation: { artifactLocation: { uri: string } } }[] }[] }[];
  };
  return log.runs[0]!.results.map((r) => r.locations[0]!.physicalLocation.artifactLocation.uri);
}

test('--format sarif writes report.sarif', () => {
  const out = tempDir();
  const r = runCli(['scan', fixture('font-size-capped', 'caps-by-rank'), '--out', out, '--format', 'sarif']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.equal(existsSync(join(out, 'report.sarif')), true);
  assert.equal(existsSync(join(out, 'report.json')), false);
  assert.ok(r.stdout.endsWith(`sarif: ${join(out, 'report.sarif')}\n`), r.stdout);
  // The command runs in the repository, which holds the fixture: the uris are relative to the repository.
  const uris = sarifUris(join(out, 'report.sarif'));
  assert.equal(uris.length, 7);
  for (const uri of uris) assert.equal(uri, 'test/fixtures/font-size-capped/caps-by-rank/src/App.tsx');
});

test("a scan started in the folder above the app writes uris that begin with the app's folder name", () => {
  const base = tempDir('mm-scanner-sarif-');
  try {
    cpSync(fixture('font-size-capped', 'caps-by-rank'), join(base, 'mobile'), { recursive: true });
    const r = spawnSync(
      process.execPath,
      // tsx is given by its address: the command runs outside the repository.
      ['--import', import.meta.resolve('tsx'), join(repoRoot, 'src', 'cli.ts'), 'scan', '.', '--out', 'out', '--format', 'sarif,json'],
      { cwd: base, encoding: 'utf8' },
    );
    assert.equal(r.status, 0, r.stderr);
    const uris = sarifUris(join(base, 'out', 'report.sarif'));
    assert.ok(uris.length > 0);
    for (const uri of uris) assert.equal(uri, 'mobile/src/App.tsx');
    const text = readFileSync(join(base, 'out', 'report.sarif'), 'utf8');
    for (const p of [base, realpathSync(base)]) assert.equal(text.includes(p), false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a scan of an app outside the current folder writes uris relative to the app and no absolute path', () => {
  const base = tempDir('mm-scanner-sarif-');
  try {
    const app = join(base, 'app');
    cpSync(fixture('font-size-capped', 'caps-by-rank'), app, { recursive: true });
    assert.ok(relative(repoRoot, app).startsWith('..'));
    const out = join(base, 'out');
    const r = runCli(['scan', app, '--out', out, '--format', 'sarif']);
    assert.equal(r.status, 0, r.stderr);
    const uris = sarifUris(join(out, 'report.sarif'));
    assert.ok(uris.length > 0);
    for (const uri of uris) assert.equal(uri, 'src/App.tsx');
    const text = readFileSync(join(out, 'report.sarif'), 'utf8');
    for (const p of [base, realpathSync(base), repoRoot]) assert.equal(text.includes(p), false, p);
    assert.equal(uris.some((uri) => uri.startsWith('/') || uri.includes(':')), false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('--out on an existing file: exit 2, one line, nothing written', () => {
  const dir = tempDir();
  const file = join(dir, 'taken');
  writeFileSync(file, 'keep\n');
  const r = runCli(['scan', fixture('_empty-app'), '--out', file]);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, 'mm-scanner: --out must name a folder (see --help)\n');
  assert.equal(readFileSync(file, 'utf8'), 'keep\n');
  rmSync(dir, { recursive: true, force: true });
});

// --config reads the config from a given file

const GIVEN = 'test/fixtures/_config-given';
const GIVEN_REASON = 'Reason from the file given on the command line.';
const APP_REASON = 'Reason from the file in the app.';

/** Runs a scan of the app of `_config-given` with all three formats; returns the exit, the output and the three reports. */
function scanGiven(extra: string[]): { status: number | null; stdout: string; stderr: string; out: string; reports: Record<string, string> } {
  const out = tempDir();
  const r = runCli(['scan', join(GIVEN, 'app'), '--out', out, '--format', 'md,json,sarif', ...extra]);
  const reports: Record<string, string> = {};
  for (const name of ['report.md', 'report.json', 'report.sarif']) {
    if (existsSync(join(out, name))) reports[name] = readFileSync(join(out, name), 'utf8');
  }
  return { ...r, out, reports };
}

test('--config with a file outside the app that accepts the finding: the finding is accepted, report.md says the file was given on the command line, no machine path in the three reports', () => {
  // A relative path is relative to the folder the command runs in (the repository here).
  const r = scanGiven(['--config', join(GIVEN, 'team.yml')]);
  try {
    assert.equal(r.status, 0, r.stderr);
    const report = JSON.parse(r.reports['report.json']!);
    assert.equal(report.findings.some((f: { check: string }) => f.check === 'font-size-capped'), false);
    const accepted = report.accepted.filter((f: { check: string }) => f.check === 'font-size-capped');
    assert.equal(accepted.length, 1);
    assert.equal(accepted[0].intended.reason, GIVEN_REASON);
    assert.equal(report.config.file, 'team.yml');
    assert.equal(report.config.commandLineFile, 'team.yml');
    assert.deepEqual(report.staleConfig, []);
    const md = r.reports['report.md']!;
    assert.ok(
      md.split('\n').includes(
        'The scan read the config file `team.yml`, given on the command line; a `.mobile-modernizer.yml` in the app was not read.',
      ),
      md,
    );
    assert.equal(md.includes("The team's config file .mobile-modernizer.yml was read"), false);
    for (const [name, text] of Object.entries(r.reports)) {
      for (const p of [repoRoot, realpathSync(repoRoot), r.out, realpathSync(r.out), GIVEN]) {
        assert.equal(text.includes(p), false, `${name}: ${p}`);
      }
      assert.equal(text.includes(homedir()), false, name);
    }
    assert.equal(Object.keys(r.reports).length, 3);
  } finally {
    rmSync(r.out, { recursive: true, force: true });
  }
});

test("--config: the app's own .mobile-modernizer.yml with a different intended entry is not applied", () => {
  const without = scanGiven([]);
  const given = scanGiven(['--config', join(repoRoot, GIVEN, 'team.yml')]);
  try {
    // Without the option the app's file is read: its entry accepts the place in src/b.
    assert.equal(without.status, 0, without.stderr);
    assert.ok(without.reports['report.json']!.includes(APP_REASON));
    assert.equal(JSON.parse(without.reports['report.json']!).config.commandLineFile, undefined);
    assert.equal(given.status, 0, given.stderr);
    for (const text of Object.values(given.reports)) assert.equal(text.includes(APP_REASON), false);
  } finally {
    rmSync(without.out, { recursive: true, force: true });
    rmSync(given.out, { recursive: true, force: true });
  }
});

test('--config with a file that does not exist: exit 2, the exact line, nothing written', () => {
  const dir = tempDir();
  const out = join(dir, 'out');
  const r = runCli(['scan', join(GIVEN, 'app'), '--out', out, '--config', join(dir, 'missing.yml')]);
  try {
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, 'mm-scanner: --config: cannot read missing.yml (see --help)\n');
    assert.equal(existsSync(out), false);
    // A folder cannot be read as a config file either.
    const folder = runCli(['scan', join(GIVEN, 'app'), '--out', out, '--config', dir]);
    assert.equal(folder.status, 2);
    assert.equal(folder.stderr, `mm-scanner: --config: cannot read ${dir.split('/').pop()} (see --help)\n`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--config with a broken YAML file: one note naming the base name, the scan runs', () => {
  const r = scanGiven(['--config', join(GIVEN, 'broken.yml')]);
  try {
    assert.equal(r.status, 0, r.stderr);
    const report = JSON.parse(r.reports['report.json']!);
    const notes = report.notChecked.filter((n: { what: string }) => n.what.includes('broken'));
    assert.equal(notes.length, 1);
    assert.equal(notes[0].what, 'broken.yml');
    assert.match(notes[0].reason, /^could not parse: \S/);
    assert.equal(report.config.file, null);
    assert.equal(report.config.commandLineFile, 'broken.yml');
    assert.equal(r.reports['report.json']!.includes(APP_REASON), false);
    assert.equal(report.findings.some((f: { check: string }) => f.check === 'font-size-capped'), true);
  } finally {
    rmSync(r.out, { recursive: true, force: true });
  }
});

test('--help lists --config; parseArgs takes it; the README has one line for it', () => {
  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.ok(help.stdout.split('\n').some((l) => l.trimStart().startsWith('--config <file>')), help.stdout);
  assert.deepEqual((parseArgs(['scan', '.', '--config', 'a/b.yml']) as { config?: string }).config, 'a/b.yml');
  assert.equal(runCli(['scan', fixture('_empty-app'), '--config']).status, 2);
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8').split('\n');
  assert.equal(readme.filter((l) => l.includes('--config')).length, 1);
});

test('the README says how to get the tool: clone the public repository, npm ci, then the scan command with its options', () => {
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');
  const steps = [
    '```sh',
    'git clone https://github.com/mobile-modernizer/scanner.git',
    'cd scanner',
    'npm ci',
    'node --import tsx src/cli.ts scan [path] [--root <dir>] [--format md,json,sarif] [--out <dir>] \\',
    '  [--fail-on high|medium] [--no-code-text]',
    '```',
  ].join('\n');
  assert.ok(readme.includes(`## Usage\n\n${steps}\n`));
  assert.equal(/npx mm-scanner|npm install -g|npm i -g/.test(readme), false);
  assert.equal(readme.includes('mobilemodernizer.ch/scan'), false);
  // The command the README gives runs from the clone's folder.
  const out = tempDir();
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'scan', fixture('_empty-app'), '--out', out], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(out, 'report.md')));
  rmSync(out, { recursive: true, force: true });
});
