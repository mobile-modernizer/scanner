import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderMarkdown } from '../src/report/markdown.ts';
import { renderSarif } from '../src/report/sarif.ts';
import { scan } from '../src/scan.ts';
import { fixture, repoRoot } from './helpers.ts';

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

test('the scanner is version 0.1.0, in package.json and in both places of package-lock.json', () => {
  const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.1.0');
  const lock = JSON.parse(readFileSync(join(repoRoot, 'package-lock.json'), 'utf8'));
  assert.equal(lock.version, '0.1.0');
  assert.equal(lock.packages[''].version, '0.1.0');
});

test('every report says Scanner version 0.1.0', () => {
  const report = scan({ root: fixture('_empty-app'), now: new Date(0) });
  assert.equal(report.scanner.version, '0.1.0');
  const scanLine = renderMarkdown(report).split('\n').find((l) => l.startsWith('Scanned on '));
  assert.ok(scanLine?.endsWith(' Scanner version 0.1.0.'), scanLine);
  const sarif = JSON.parse(renderSarif(report, { base: '' }));
  assert.equal(sarif.runs[0].tool.driver.version, '0.1.0');
});

test('the version is read from package.json only: no file of src writes it', () => {
  for (const f of filesUnder(join(repoRoot, 'src'))) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /\b0\.1\.0\b/, f);
  }
});
