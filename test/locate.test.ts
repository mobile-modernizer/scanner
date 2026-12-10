import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { locateApp } from '../src/model/locate.ts';
import { scan } from '../src/scan.ts';
import { fixture, runCli, tempDir } from './helpers.ts';

test('two apps → candidates, scan reports not checked', () => {
  const located = locateApp(fixture('_monorepo-two-apps'));
  assert.deepEqual(located, { candidates: ['apps/one', 'apps/two'] });

  const report = scan({ root: fixture('_monorepo-two-apps'), now: new Date(0) });
  assert.equal(report.findings.length, 0);
  const item = report.notChecked.find((n) => n.what === 'app');
  assert.ok(item, JSON.stringify(report.notChecked));
  assert.match(item.reason, /several apps found/);
  assert.match(item.reason, /apps\/one/);
  assert.match(item.reason, /apps\/two/);
  assert.equal(report.app.kind, 'unknown');
  assert.equal(report.app.reactNative, null);
});

test('--root picks one app', () => {
  assert.deepEqual(locateApp(fixture('_monorepo-two-apps'), 'apps/two'), {
    root: fixture('_monorepo-two-apps', 'apps/two'),
  });

  const report = scan({ root: fixture('_monorepo-two-apps'), rootOverride: 'apps/one', now: new Date(0) });
  assert.equal(report.app.root, 'apps/one');
  assert.equal(report.app.reactNative, '0.87.1');
  assert.equal(report.notChecked.some((n) => n.what === 'app'), false);

  const out = tempDir();
  const r = runCli(['scan', fixture('_monorepo-two-apps'), '--root', 'apps/two', '--out', out, '--format', 'json']);
  assert.equal(r.status, 0, r.stderr);
  const json = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  assert.equal(json.app.root, 'apps/two');
});

test('the start folder is the app when its package.json depends on react-native', () => {
  assert.deepEqual(locateApp(fixture('_empty-app')), { root: fixture('_empty-app') });
});

test('several apps: the CLI exits 0 and says so', () => {
  const out = tempDir();
  const r = runCli(['scan', fixture('_monorepo-two-apps'), '--out', out, '--format', 'json']);
  assert.equal(r.status, 0, r.stderr);
  const json = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  assert.match(json.notChecked[0].reason, /several apps found, use --root/);
});
