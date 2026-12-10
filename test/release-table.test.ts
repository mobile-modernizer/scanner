import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, repoRoot, tempDir } from './helpers.ts';

/** npm's `time` object of react-native, cut down to every `x.y.0` version and a sample of the others. */
const NPM_TIME: Record<string, string> = JSON.parse(readFileSync(fixture('_release-table', 'npm-time.json'), 'utf8'));
const TABLE_FILE = join(repoRoot, 'data', 'react-native-releases.json');

interface Table {
  generatedAt: string;
  source: string;
  releases: { version: string; date: string }[];
}

function runScript(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', join(repoRoot, 'scripts', 'release-table.ts'), ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** npm's data as it stood at `at`: the versions published after it left out. */
function asOf(at: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(NPM_TIME).filter(([key, time]) => key === 'created' || key === 'modified' || time <= at),
  );
}

/** Runs the script on `time` and returns the file it wrote. */
function tableFrom(time: Record<string, string>, generatedAt: string): string {
  const dir = tempDir();
  try {
    const input = join(dir, 'time.json');
    const output = join(dir, 'table.json');
    writeFileSync(input, JSON.stringify(time));
    const r = runScript(['--input', input, '--output', output, '--generated-at', generatedAt]);
    assert.equal(r.status, 0, r.stderr);
    return readFileSync(output, 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the script gives the shipped table exactly, from npm\'s data as it stood at the table\'s time', () => {
  const shipped = readFileSync(TABLE_FILE, 'utf8');
  const table = JSON.parse(shipped) as Table;
  assert.equal(tableFrom(asOf(table.generatedAt), table.generatedAt), shipped);
});

test('npm\'s data of 8 December 2026 gives the 88 releases up to 0.88.0', () => {
  const at = '2026-12-08T10:35:23.426Z';
  const table = JSON.parse(tableFrom(asOf(at), at)) as Table;
  assert.equal(table.generatedAt, at);
  assert.equal(table.source, 'npm');
  assert.equal(table.releases.length, 88);
  assert.deepEqual(table.releases[0], { version: '0.0.0', date: '2015-01-27' });
  assert.deepEqual(table.releases.at(-1), { version: '0.88.0', date: '2026-10-15' });
  const shipped = JSON.parse(readFileSync(TABLE_FILE, 'utf8')) as Table;
  assert.deepEqual(
    table.releases,
    shipped.releases.filter((r) => r.date <= at.slice(0, 10)),
  );
});

test('only x.y.0 versions are kept: no patch, release candidate, nightly, 1000.0.0, created or modified; in version order', () => {
  const time = {
    created: '2015-01-27T23:23:42.403Z',
    modified: '2026-12-10T05:06:21.289Z',
    '0.10.0': '2015-08-20T00:00:00.000Z',
    '0.9.0': '2015-07-30T00:00:00.000Z',
    '0.9.1': '2015-08-01T00:00:00.000Z',
    '0.11.0-rc': '2015-08-25T00:00:00.000Z',
    '0.0.0-56cf99a96': '2024-01-01T00:00:00.000Z',
    '0.90.0-nightly-20261210-94234a4e9': '2026-12-10T05:00:00.000Z',
    '1000.0.0': '2024-01-31T22:02:17.187Z',
    '0.11.0': '2015-09-04T23:59:59.999Z',
  };
  const table = JSON.parse(tableFrom(time, '2026-12-10T05:06:21.289Z')) as Table;
  assert.deepEqual(table.releases, [
    { version: '0.9.0', date: '2015-07-30' },
    { version: '0.10.0', date: '2015-08-20' },
    { version: '0.11.0', date: '2015-09-04' },
  ]);
  assert.deepEqual(Object.keys(table), ['generatedAt', 'source', 'releases']);
});

test('a missing option, an input that is not npm\'s time object or a time that is not ISO gives exit 2', () => {
  const dir = tempDir();
  try {
    const input = join(dir, 'time.json');
    const output = join(dir, 'table.json');
    writeFileSync(input, JSON.stringify(NPM_TIME));
    assert.equal(runScript(['--input', input, '--output', output]).status, 2);
    assert.equal(runScript(['--input', input, '--output', output, '--generated-at', '10 December 2026']).status, 2);
    writeFileSync(input, '[1, 2]');
    assert.equal(runScript(['--input', input, '--output', output, '--generated-at', '2026-12-10T05:06:21.289Z']).status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
