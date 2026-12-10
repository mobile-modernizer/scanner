import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readLock } from '../src/model/lock.ts';
import { scan } from '../src/scan.ts';
import { fixture } from './helpers.ts';

const lock = (name: string) => readLock(fixture('_locks', name));

test("each lock format gives react-native's version; bun.lockb is not checked; no lock keeps the declared range", () => {
  const cases: [string, string, string][] = [
    ['npm-lock', 'package-lock.json', '0.84.1'],
    ['yarn1', 'yarn.lock', '0.85.3'],
    ['yarn-berry', 'yarn.lock', '0.86.0'],
    ['pnpm', 'pnpm-lock.yaml', '0.86.1'],
    ['bun-text', 'bun.lock', '0.87.0'],
  ];
  for (const [dir, file, version] of cases) {
    const info = lock(dir);
    assert.equal(info.file, file, dir);
    assert.equal(info.binary, false, dir);
    assert.equal(info.versions.get('react-native'), version, dir);
    assert.equal(info.versions.get('react'), '19.2.0', dir);
    assert.equal(info.error, undefined, dir);
  }

  const binary = lock('bun-binary');
  assert.equal(binary.file, 'bun.lockb');
  assert.equal(binary.binary, true);
  assert.equal(binary.versions.size, 0);
  assert.equal(binary.declared.get('react-native'), '^0.87.0');
  const binaryReport = scan({ root: fixture('_locks', 'bun-binary'), now: new Date(0) });
  assert.deepEqual(
    binaryReport.notChecked.find((n) => n.what === 'bun.lockb'),
    { what: 'bun.lockb', reason: 'binary lock file' },
  );
  assert.equal(binaryReport.app.reactNative, null);

  const none = lock('no-lock');
  assert.equal(none.file, null);
  assert.equal(none.binary, false);
  assert.equal(none.versions.size, 0);
  assert.equal(none.declared.get('react-native'), '^0.88.0');
  assert.equal(scan({ root: fixture('_locks', 'no-lock'), now: new Date(0) }).app.reactNative, null);
});

test("a pnpm lock with two documents gives react-native's version", () => {
  for (const dir of ['pnpm-multi', 'pnpm-multi-reversed']) {
    const info = lock(dir);
    assert.equal(info.file, 'pnpm-lock.yaml', dir);
    assert.equal(info.error, undefined, dir);
    assert.equal(info.versions.get('react-native'), '0.88.1', dir);
    assert.equal(info.versions.get('react'), '19.2.0', dir);
  }
});

test('report.app.reactNative comes from the lock file when one is read', () => {
  assert.equal(scan({ root: fixture('_locks', 'npm-lock'), now: new Date(0) }).app.reactNative, '0.84.1');
  assert.equal(scan({ root: fixture('_locks', 'yarn1'), now: new Date(0) }).app.reactNative, '0.85.3');
  assert.equal(scan({ root: fixture('_locks', 'pnpm'), now: new Date(0) }).app.reactNative, '0.86.1');
  // Without a lock file, an exact declared version is used.
  assert.equal(scan({ root: fixture('_empty-app'), now: new Date(0) }).app.reactNative, '0.89.0');
});
