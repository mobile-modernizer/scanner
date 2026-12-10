import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { scan } from '../src/scan.ts';
import type { Evidence, Finding } from '../src/types.ts';
import { fixture } from './helpers.ts';

const CHECK = 'size-read-once';
const SURE_EXPLANATION =
  'The screen size is read once when the file loads. After rotation, folding or resizing the value is out of date.';
const BY_HAND_EXPLANATION =
  'The screen size is read inside a function. Whether it is read again after rotation, folding or resizing depends on when that function runs.';
const SURE_FIX =
  'Read the size with useWindowDimensions() inside the component, so that it follows rotation, folding and resizing.';
const BY_HAND_FIX = 'Check that this value is read again after rotation, folding or resizing; useWindowDimensions() does that.';

function run(name: string): Finding[] {
  const report = scan({ root: fixture(CHECK, name), now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === CHECK);
  for (const f of findings) {
    assert.equal(typeof f.fix, 'string', f.title);
    assert.ok(f.fix.length > 0, f.title);
    assert.equal('storeDate' in f, false, f.title);
    assert.equal(f.title, 'Screen size read once');
    assert.equal(f.rank, 'medium');
    assert.equal(f.platform, 'both');
    assert.deepEqual(f.wcag, ['1.3.4']);
  }
  return findings;
}

function read(file: string, line: number, column: number, value = 'window'): Evidence {
  return { file, line, column, setting: 'Dimensions.get', value };
}

/** One sure finding with the given evidence. */
function sure(name: string, evidence: Evidence[]): void {
  const findings = run(name);
  assert.equal(findings.length, 1, name);
  const f = findings[0]!;
  assert.equal(f.confidence, 'sure', name);
  assert.equal(f.explanation, SURE_EXPLANATION, name);
  assert.equal(f.fix, SURE_FIX, name);
  assert.deepEqual(f.evidence, evidence, name);
}

test('check 4 is registered fourth', () => {
  assert.deepEqual(
    ALL_CHECKS.slice(0, 4).map((c) => c.id),
    ['ios-orientation-locked', 'large-screen-locked', 'orientation-code-outdated', 'size-read-once'],
  );
});

test('module-const: a top-level const is sure', () => {
  sure('module-const', [read('src/App.tsx', 4, 14)]);
});

test('module-stylesheet: a read inside a top-level StyleSheet.create is sure', () => {
  sure('module-stylesheet', [read('src/App.tsx', 10, 11)]);
});

test('module-destructure: a top-level destructuring is sure', () => {
  sure('module-destructure', [read('src/App.tsx', 4, 26)]);
});

test('in-component: a read inside a component is check by hand', () => {
  const findings = run('in-component');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.explanation, BY_HAND_EXPLANATION);
  assert.equal(f.fix, BY_HAND_FIX);
  assert.deepEqual(f.evidence, [read('src/App.tsx', 5, 20)]);
});

test('in-change-listener: a read inside the change listener is not a finding', () => {
  assert.equal(run('in-change-listener').length, 0);
});

test('aliased-import: Dimensions imported under another name is recognised', () => {
  sure('aliased-import', [read('src/App.tsx', 4, 20, 'screen')]);
});

test("an app's own Dimensions object is not a finding", () => {
  assert.equal(run('own-dimensions-object').length, 0);
});

test('two module-level reads in two files give one finding with two evidence items', () => {
  sure('two-files-module-level', [read('src/Footer.tsx', 8, 15, 'screen'), read('src/Header.tsx', 4, 14)]);
});

test("Dimensions from require('react-native') is recognised", () => {
  sure('required-react-native', [read('src/App.js', 4, 14)]);
});
