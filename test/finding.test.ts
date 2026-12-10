import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint, makeFinding } from '../src/finding.ts';

test('fingerprint is stable and line-independent', () => {
  const a = fingerprint('font-size-capped', 'src/App.tsx', 'maxFontSizeMultiplier=1.2');
  const b = fingerprint('font-size-capped', 'src/App.tsx', 'maxFontSizeMultiplier=1.2');
  const c = fingerprint('font-size-capped', 'src/App.tsx', 'maxFontSizeMultiplier=1.5');
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('makeFinding derives the id from check, first evidence file and key', () => {
  const f = makeFinding({
    key: 'k',
    check: 'size-read-once',
    title: 'Screen size read once',
    rank: 'medium',
    confidence: 'sure',
    platform: 'both',
    wcag: ['1.3.4'],
    evidence: [{ file: 'src/a.ts', line: 3 }],
    explanation: 'e',
    fix: 'l',
  });
  assert.equal(f.id, fingerprint('size-read-once', 'src/a.ts', 'k'));
  assert.equal('key' in f, false);
  // Moving the place to another line does not change the id.
  const g = makeFinding({ ...f, key: 'k', evidence: [{ file: 'src/a.ts', line: 30 }] });
  assert.equal(g.id, f.id);
});

test('makeFinding keeps fix and storeDate; a finding has no lookAt field', () => {
  const f = makeFinding({
    key: 'k',
    check: 'large-screen-locked',
    title: 't',
    rank: 'high',
    confidence: 'sure',
    platform: 'android',
    wcag: ['1.3.4'],
    evidence: [{ file: 'android/app/src/main/AndroidManifest.xml', line: 3 }],
    explanation: 'e',
    fix: 'Remove it.',
    storeDate: 'play-target-37',
  });
  assert.equal(f.fix, 'Remove it.');
  assert.equal(f.storeDate, 'play-target-37');
  assert.equal('lookAt' in f, false);
  const g = makeFinding({ ...f, key: 'k', storeDate: undefined });
  assert.equal('storeDate' in g, false);
});
