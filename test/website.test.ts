import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fixture, repoRoot, runCli, tempDir } from './helpers.ts';
import { WEBSITE } from '../src/website.ts';

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

test('the website address is one constant: the home page', () => {
  assert.equal(WEBSITE, 'https://mobilemodernizer.ch/');
  const holding = filesUnder(join(repoRoot, 'src'))
    .filter((f) => readFileSync(f, 'utf8').includes('mobilemodernizer.ch'))
    .map((f) => relative(repoRoot, f).split('\\').join('/'));
  assert.deepEqual(holding, ['src/website.ts']);
});

test('no file of src holds /scan as an address', () => {
  for (const f of filesUnder(join(repoRoot, 'src'))) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /[a-z]+:\/\/[^\s'"`]*\/scan\b/i, f);
  }
});

test('a scan writes the maker line once in report.md, verbatim, and the home page as SARIF\'s informationUri', () => {
  const out = tempDir();
  const r = runCli(['scan', fixture('ios-scene-lifecycle-missing', 'manifest-missing'), '--out', out, '--format', 'md,sarif']);
  assert.equal(r.status, 0, r.stderr);
  const md = readFileSync(join(out, 'report.md'), 'utf8');
  const maker =
    'Made by Mobile Modernizer, which upgrades React Native apps and proves the result on devices: https://mobilemodernizer.ch/';
  assert.equal(md.split('\n').filter((l) => l === maker).length, 1);
  assert.equal(md.split('mobilemodernizer.ch').length - 1, 1);
  const sarif = JSON.parse(readFileSync(join(out, 'report.sarif'), 'utf8')) as {
    runs: { tool: { driver: { informationUri: string } } }[];
  };
  assert.equal(sarif.runs[0]!.tool.driver.informationUri, 'https://mobilemodernizer.ch/');
});
