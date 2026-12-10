import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { collectTextProps } from '../src/checks/text-props.ts';
import { buildModel, emptyConfig } from '../src/model/model.ts';
import { scan } from '../src/scan.ts';
import type { Finding, InventoryItem, Report } from '../src/types.ts';
import { fixture } from './helpers.ts';

const CHECK = 'font-size-capped';
const WCAG_SENTENCE =
  'WCAG 1.4.4 asks that text can be resized up to 200 percent without loss of content or functionality.';
const CAP_FIX =
  'Raise the limit to 2 or more, or remove it, at these places, and make the layout hold larger text. If a lower limit is needed at a place, record the reason in .mobile-modernizer.yml.';
const BY_HAND_TITLE = 'Text size limits the scan cannot judge';
const BY_HAND_FIX = 'Check each place. Raise limits below 2 or remove them, or record the reason in .mobile-modernizer.yml.';

const HIGH_TITLE = 'Text size capped below 1.5×';
const MEDIUM_TITLE = 'Text size capped below 2×';
const ONE_SENTENCE = ' Where it is 1, text does not grow at all.';

function highExplanation(n: string, list: string, one = ''): string {
  return `maxFontSizeMultiplier is below 1.5 at ${n}: ${list}. Text there grows to at most that many times its size, whatever text size the user chooses.${one} ${WCAG_SENTENCE}`;
}

function mediumExplanation(n: string, list: string): string {
  return `maxFontSizeMultiplier is 1.5 or more and below 2 at ${n}: ${list}. Text there grows to at most that many times its size, whatever text size the user chooses. ${WCAG_SENTENCE}`;
}

function byHandExplanation(n: string): string {
  return `The scan cannot judge the text size limit at ${n}. Each place names its reason: a value the scan cannot read, a component it does not know as text, a spread written after the attribute, global defaults that differ, or a value React Native's documentation gives no meaning for. A maxFontSizeMultiplier below 2 keeps text from growing to 200 percent.`;
}

function run(name: string, folder: string = CHECK): { report: Report; findings: Finding[]; inventory: InventoryItem[] } {
  const report = scan({ root: fixture(folder, name), now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === CHECK);
  for (const f of findings) {
    assert.equal(typeof f.fix, 'string', f.title);
    assert.ok(f.fix.length > 0, f.title);
    assert.equal(f.platform, 'both', f.title);
    assert.deepEqual(f.wcag, ['1.4.4'], f.title);
    assert.equal('storeDate' in f, false, f.title);
  }
  return { report, findings, inventory: report.inventory.filter((i) => i.check === CHECK) };
}

test('caps-mixed: a high finding for 1.2 (two places) and a medium one for 1.5 (one place); the inventory holds seven items, with 0, 2, 3 and null', () => {
  const { findings, inventory } = run('caps-mixed');
  assert.equal(findings.length, 2);
  const low = findings.find((f) => f.title === HIGH_TITLE);
  assert.ok(low);
  assert.equal(low.rank, 'high');
  assert.equal(low.confidence, 'sure');
  assert.equal(low.explanation, highExplanation('2 places', '1.2 (2 places)'));
  assert.equal(low.fix, CAP_FIX);
  assert.deepEqual(low.evidence, [
    { file: 'src/App.tsx', line: 7, setting: 'maxFontSizeMultiplier', value: '1.2' },
    { file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1.2' },
  ]);
  const mid = findings.find((f) => f.title === MEDIUM_TITLE);
  assert.ok(mid);
  assert.equal(mid.rank, 'medium');
  assert.equal(mid.confidence, 'sure');
  assert.equal(mid.explanation, mediumExplanation('1 place', '1.5 (1 place)'));
  assert.deepEqual(mid.evidence, [{ file: 'src/App.tsx', line: 9, setting: 'maxFontSizeMultiplier', value: '1.5' }]);
  assert.notEqual(low.id, mid.id);
  assert.deepEqual(inventory, [
    { check: CHECK, file: 'src/App.tsx', line: 7, value: 1.2, resolved: true },
    { check: CHECK, file: 'src/App.tsx', line: 8, value: 1.2, resolved: true },
    { check: CHECK, file: 'src/App.tsx', line: 9, value: 1.5, resolved: true },
    { check: CHECK, file: 'src/App.tsx', line: 10, value: 2, resolved: true },
    { check: CHECK, file: 'src/App.tsx', line: 11, value: 0, resolved: true },
    { check: CHECK, file: 'src/App.tsx', line: 12, value: 3, resolved: true },
    { check: CHECK, file: 'src/App.tsx', line: 13, value: null, resolved: true },
  ]);
});

test('cap-from-theme resolves 1.5', () => {
  const { findings, inventory } = run('cap-from-theme');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.title, MEDIUM_TITLE);
  assert.equal(findings[0]!.confidence, 'sure');
  assert.equal(findings[0]!.rank, 'medium');
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/App.tsx', line: 6, value: 1.5, resolved: true }]);
});

test('cap-unknown: check by hand with getCap()', () => {
  const { findings, inventory } = run('cap-unknown');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.explanation, byHandExplanation('1 place'));
  assert.equal(f.fix, BY_HAND_FIX);
  assert.deepEqual(f.evidence, [{ file: 'src/App.tsx', line: 6, setting: 'maxFontSizeMultiplier', value: 'getCap()' }]);
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/App.tsx', line: 6, value: null, resolved: false }]);
});

test('cap-below-one: check by hand', () => {
  const { findings, inventory } = run('cap-below-one');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [
    { file: 'src/App.tsx', line: 5, setting: 'maxFontSizeMultiplier', value: "0.5, a value React Native's documentation gives no meaning for" },
  ]);
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/App.tsx', line: 5, value: 0.5, resolved: true }]);
});

test("custom-text: sure, the place is the use of the app's text component", () => {
  const { findings } = run('custom-text');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, HIGH_TITLE);
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [{ file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1.2' }]);
});

test('unknown-component: 1.2 is check by hand with "1.2 on <component>", 3 is inventory only, both are in the inventory', () => {
  const { findings, inventory } = run('unknown-component');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [
    { file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1.2 on PaperText' },
  ]);
  assert.deepEqual(inventory, [
    { check: CHECK, file: 'src/App.tsx', line: 8, value: 1.2, resolved: true },
    { check: CHECK, file: 'src/App.tsx', line: 9, value: 3, resolved: true },
  ]);
});

test('global-default-react18: sure, high, for the whole app', () => {
  const { findings, inventory } = run('global-default-react18');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'Text size capped at 1.3× for the whole app');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.equal(
    f.explanation,
    `Text.defaultProps.maxFontSizeMultiplier is set to 1.3 in src/index.js. With React 18.3.1 this is the default for every Text of the app that sets no limit of its own, so text grows to at most 1.3 times its size. ${WCAG_SENTENCE}`,
  );
  assert.equal(f.fix, 'Raise the default to 2 or more, or remove the line, and make the layout hold larger text.');
  assert.deepEqual(f.evidence, [
    { file: 'src/index.js', line: 5, setting: 'Text.defaultProps.maxFontSizeMultiplier', value: '1.3' },
  ]);
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/index.js', line: 5, value: 1.3, resolved: true }]);
});

test('global-default-react19: check by hand', () => {
  const { findings } = run('global-default-react19');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'A global text size limit of 1.3× that may not apply');
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(
    f.explanation,
    'Text.defaultProps.maxFontSizeMultiplier is set to 1.3 in src/index.js. React 19 removed defaultProps for function components, so with React 19.2.0 the scan cannot tell whether this line still takes effect. If it does, text in the whole app grows to at most 1.3 times its size.',
  );
  assert.equal(
    f.fix,
    'Check on a device whether text grows past 1.3 times its size with the largest system text size, then raise the default to 2 or more or remove the line.',
  );
});

test('global-default-two: inventory only', () => {
  const { findings, inventory } = run('global-default-two');
  assert.equal(findings.length, 0);
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/index.js', line: 5, value: 2, resolved: true }]);
});

test('alias-barrel: a text component imported through an alias and an index file is known', () => {
  const { findings, inventory } = run('alias-barrel');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, MEDIUM_TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [{ file: 'src/screens/Home.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1.5' }]);
  assert.equal(findings.filter((x) => x.confidence === 'check-by-hand').length, 0);
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/screens/Home.tsx', line: 8, value: 1.5, resolved: true }]);
});

test('handed-on-default: a use of the forwarder and the default of its parameter are places; the hand-on is none', () => {
  const { findings, inventory } = run('handed-on-default');
  assert.equal(findings.length, 2);
  const one = findings.find((f) => f.title === HIGH_TITLE);
  assert.ok(one);
  assert.equal(one.rank, 'high');
  assert.equal(one.confidence, 'sure');
  assert.deepEqual(one.evidence, [{ file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1' }]);
  const def = findings.find((f) => f.title === MEDIUM_TITLE);
  assert.ok(def);
  assert.equal(def.rank, 'medium');
  assert.equal(def.confidence, 'sure');
  assert.equal(def.explanation, mediumExplanation('1 place', '1.5 (1 place)'));
  assert.deepEqual(def.evidence, [
    { file: 'src/Label.tsx', line: 4, setting: 'maxFontSizeMultiplier', value: '1.5 (default of Label)' },
  ]);
  // The hand-on (src/Label.tsx line 7) is in no finding.
  for (const f of findings) assert.ok(f.evidence.every((e) => !(e.file === 'src/Label.tsx' && e.line === 7)), f.title);
  assert.deepEqual(inventory, [
    { check: CHECK, file: 'src/App.tsx', line: 8, value: 1, resolved: true },
    { check: CHECK, file: 'src/Label.tsx', line: 4, value: 1.5, resolved: true },
  ]);
});

test('handed-on-no-default: only the use is a place', () => {
  const { findings, inventory } = run('handed-on-no-default');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.title, HIGH_TITLE);
  assert.equal(findings[0]!.confidence, 'sure');
  assert.deepEqual(findings[0]!.evidence, [{ file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1' }]);
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/App.tsx', line: 8, value: 1, resolved: true }]);
});

test('handed-on-renamed: a renamed prop is handed on; the default place names the component', () => {
  const { findings, inventory } = run('handed-on-renamed');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, HIGH_TITLE);
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [
    { file: 'src/Caption.tsx', line: 4, setting: 'maxFontSizeMultiplier', value: '1.2 (default of Caption)' },
  ]);
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/Caption.tsx', line: 4, value: 1.2, resolved: true }]);
});

test('handed-on-props-member: props.maxFontSizeMultiplier is handed on; a use with 1.5 is sure', () => {
  const { findings, inventory } = run('handed-on-props-member');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, MEDIUM_TITLE);
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [{ file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1.5' }]);
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/App.tsx', line: 8, value: 1.5, resolved: true }]);
});

test('handed-on-chain: a use of the outer forwarder with 1.2 is sure', () => {
  const { findings, inventory } = run('handed-on-chain');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, HIGH_TITLE);
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [{ file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1.2' }]);
  assert.equal(inventory.length, 1);
});

test('handed-on-to-unknown: a hand-on to a component chosen at run time leaves its uses check by hand', () => {
  const { findings, inventory } = run('handed-on-to-unknown');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [{ file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1 on Label' }]);
  // The hand-on in src/Label.tsx is no place.
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/App.tsx', line: 8, value: 1, resolved: true }]);
});

test('local-variable: a local value is not a hand-on; check by hand, not read in the inventory', () => {
  const { findings, inventory } = run('local-variable');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.deepEqual(f.evidence, [{ file: 'src/App.tsx', line: 7, setting: 'maxFontSizeMultiplier', value: 'maxFontScale' }]);
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/App.tsx', line: 7, value: null, resolved: false }]);
});

test('cap-one: the explanation says "does not grow" and not "1 times"', () => {
  const { findings } = run('cap-one');
  assert.equal(findings.length, 2);
  const places = findings.find((f) => f.title === HIGH_TITLE);
  assert.ok(places);
  assert.equal(places.rank, 'high');
  assert.equal(places.confidence, 'sure');
  assert.equal(
    places.explanation,
    highExplanation('2 places', '1 (2 places)', ONE_SENTENCE),
  );
  assert.equal(places.fix, CAP_FIX);
  const global = findings.find((f) => f.title === 'Text size capped at 1× for the whole app');
  assert.ok(global);
  assert.equal(global.confidence, 'sure');
  assert.equal(
    global.explanation,
    `Text.defaultProps.maxFontSizeMultiplier is set to 1 in src/index.js. With React 18.3.1 this is the default for every Text of the app that sets no limit of its own, so text does not grow. ${WCAG_SENTENCE}`,
  );
  assert.equal(global.fix, 'Raise the default to 2 or more, or remove the line, and make the layout hold larger text.');
  for (const f of findings) assert.ok(!f.explanation.includes('1 times'), f.title);

  const r19 = run('cap-one-react19').findings;
  assert.equal(r19.length, 1);
  const f = r19[0]!;
  assert.equal(f.title, 'A global text size limit of 1× that may not apply');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(
    f.explanation,
    'Text.defaultProps.maxFontSizeMultiplier is set to 1 in src/index.js. React 19 removed defaultProps for function components, so with React 19.2.0 the scan cannot tell whether this line still takes effect. If it does, text in the whole app does not grow.',
  );
  assert.equal(
    f.fix,
    'Check on a device whether text grows with the largest system text size, then raise the default to 2 or more or remove the line.',
  );
});

test('the check is registered after font-scaling-off', () => {
  const ids = ALL_CHECKS.map((c) => c.id);
  assert.equal(ids[ids.indexOf(CHECK) - 1], 'font-scaling-off');
  assert.ok(ids.indexOf(CHECK) < ids.indexOf('ios-scene-lifecycle-missing'));
});

test('every finding has a non-empty fix', () => {
  for (const name of ['caps-mixed', 'cap-unknown', 'cap-below-one', 'unknown-component', 'global-default-react18', 'global-default-react19']) {
    const { findings } = run(name);
    assert.ok(findings.length > 0, name);
    for (const f of findings) assert.ok(f.fix.trim().length > 0, `${name}: ${f.title}`);
  }
});

test('spread-of-defaults: a limit on a use of such a component is check by hand, "1.2 on <component>"', () => {
  const { findings, inventory } = run('spread-of-defaults', '_text-components');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [{ file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1.2 on AppText' }]);
  assert.deepEqual(inventory, [{ check: CHECK, file: 'src/App.tsx', line: 8, value: 1.2, resolved: true }]);
});

test('attribute-before-spread: 1.2 before {...props} is check by hand with "1.2 before a spread", and it is in the inventory with 1.2', () => {
  const { findings, inventory } = run('attribute-before-spread');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.rank, 'medium');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.explanation, byHandExplanation('1 place'));
  assert.deepEqual(f.evidence, [
    { file: 'src/Body.tsx', line: 5, setting: 'maxFontSizeMultiplier', value: '1.2 before a spread' },
  ]);
  // The use with 3 is inventory only.
  assert.deepEqual(inventory, [
    { check: CHECK, file: 'src/App.tsx', line: 8, value: 3, resolved: true },
    { check: CHECK, file: 'src/Body.tsx', line: 5, value: 1.2, resolved: true },
  ]);
});

test('attribute-after-spread: 1.2 after {...props} is sure', () => {
  const { findings } = run('attribute-after-spread');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, HIGH_TITLE);
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [{ file: 'src/Body.tsx', line: 5, setting: 'maxFontSizeMultiplier', value: '1.2' }]);
});

test('handed-on-shadowed: a const of the prop\'s name in a callback makes no forwarder and no default place; a use with 1 is check by hand', () => {
  const { findings, inventory } = run('handed-on-shadowed');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [
    { file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1 on Rows' },
    { file: 'src/Rows.tsx', line: 12, setting: 'maxFontSizeMultiplier', value: 'maxFontSizeMultiplier' },
  ]);
  // No default place at the parameter's line (6).
  assert.deepEqual(inventory, [
    { check: CHECK, file: 'src/App.tsx', line: 8, value: 1, resolved: true },
    { check: CHECK, file: 'src/Rows.tsx', line: 12, value: null, resolved: false },
  ]);
});

test('handed-on-then-spread: a hand-on followed by a spread makes no forwarder', () => {
  const { findings, inventory } = run('handed-on-then-spread');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [
    { file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: '1.2 on Note' },
    { file: 'src/Note.tsx', line: 9, setting: 'maxFontSizeMultiplier', value: 'maxFontSizeMultiplier before a spread' },
  ]);
  assert.deepEqual(inventory, [
    { check: CHECK, file: 'src/App.tsx', line: 8, value: 1.2, resolved: true },
    { check: CHECK, file: 'src/Note.tsx', line: 9, value: null, resolved: false },
  ]);
});

test('global-defaults-differ: 1.2 and 2 in two files give no sure finding; 1.2 is check by hand with "(one of 2 defaults that differ)"; both are in the inventory', () => {
  const { findings, inventory } = run('global-defaults-differ');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [
    {
      file: 'src/index.js',
      line: 5,
      setting: 'maxFontSizeMultiplier',
      value: 'Text.defaultProps: 1.2 (one of 2 defaults that differ)',
    },
  ]);
  assert.deepEqual(inventory, [
    { check: CHECK, file: 'src/index.js', line: 5, value: 1.2, resolved: true },
    { check: CHECK, file: 'src/setup.js', line: 4, value: 2, resolved: true },
  ]);
});

test('global-defaults-same: 1.3 twice is one sure finding with two places', () => {
  const { findings } = run('global-defaults-same');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'Text size capped at 1.3× for the whole app');
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [
    { file: 'src/index.js', line: 5, setting: 'Text.defaultProps.maxFontSizeMultiplier', value: '1.3' },
    { file: 'src/setup.js', line: 4, setting: 'Text.defaultProps.maxFontSizeMultiplier', value: '1.3' },
  ]);
});

test('the check-by-hand explanation says "Each place names its reason"', () => {
  const { findings } = run('cap-unknown');
  assert.ok(findings[0]!.explanation.includes('Each place names its reason'));
});

test('caps-by-rank: two findings; the high one has four places and the list "1 (2 places), 1.2 (1 place), 1.3 (1 place)" and the sentence "Where it is 1, text does not grow at all."; the medium one has three places and the list "1.5 (2 places), 1.75 (1 place)"; the inventory holds nine items', () => {
  const { findings, inventory } = run('caps-by-rank');
  assert.equal(findings.length, 2);
  const high = findings.find((f) => f.rank === 'high');
  assert.ok(high);
  assert.equal(high.confidence, 'sure');
  assert.equal(high.evidence.length, 4);
  assert.equal(high.explanation, highExplanation('4 places', '1 (2 places), 1.2 (1 place), 1.3 (1 place)', ONE_SENTENCE));
  assert.ok(high.explanation.includes('Where it is 1, text does not grow at all.'));
  assert.equal(high.fix, CAP_FIX);
  const medium = findings.find((f) => f.rank === 'medium');
  assert.ok(medium);
  assert.equal(medium.confidence, 'sure');
  assert.equal(medium.evidence.length, 3);
  assert.equal(medium.explanation, mediumExplanation('3 places', '1.5 (2 places), 1.75 (1 place)'));
  assert.equal(medium.fix, CAP_FIX);
  assert.equal(inventory.length, 9);
});

test('caps-by-rank: the titles are "Text size capped below 1.5×" and "Text size capped below 2×"; the fingerprint keys differ; the evidence is ordered by value', () => {
  const { findings } = run('caps-by-rank');
  const high = findings.find((f) => f.title === HIGH_TITLE);
  const medium = findings.find((f) => f.title === MEDIUM_TITLE);
  assert.ok(high);
  assert.ok(medium);
  assert.notEqual(high.id, medium.id);
  const at = (line: number, value: string) => ({ file: 'src/App.tsx', line, setting: 'maxFontSizeMultiplier', value });
  assert.deepEqual(high.evidence, [at(8, '1'), at(11, '1'), at(9, '1.2'), at(12, '1.3')]);
  assert.deepEqual(medium.evidence, [at(7, '1.5'), at(13, '1.5'), at(10, '1.75')]);
});

test('caps-all-one: one high finding, its explanation holds "does not grow at all" and nowhere "1 times"', () => {
  const { findings } = run('caps-all-one');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, HIGH_TITLE);
  assert.equal(f.rank, 'high');
  assert.equal(f.confidence, 'sure');
  assert.equal(f.explanation, highExplanation('2 places', '1 (2 places)', ONE_SENTENCE));
  assert.ok(f.explanation.includes('does not grow at all'));
  assert.ok(!f.explanation.includes('1 times'));
});

test('a finding of places with no value of 1 has no sentence about 1', () => {
  const { findings } = run('caps-mixed');
  assert.equal(findings.length, 2);
  for (const f of findings) assert.ok(!f.explanation.includes('Where it is 1'), f.title);
});

test('same-element-scaling-off: the scaling finding has one place with the value "false, with maxFontSizeMultiplier 1.2"; the limit finding has two places, 1.2 (the element without allowFontScaling) and 1.3 (next to an allowFontScaling the scan cannot read); the 1.2 next to allowFontScaling={false} is in no limit finding; the inventory holds three items', () => {
  const { report, findings, inventory } = run('same-element-scaling-off');
  const scaling = report.findings.filter((f) => f.check === 'font-scaling-off');
  const sureOff = scaling.find((f) => f.confidence === 'sure');
  assert.ok(sureOff);
  assert.equal(sureOff.title, 'Text scaling is switched off');
  assert.deepEqual(sureOff.evidence, [
    { file: 'src/App.tsx', line: 9, setting: 'allowFontScaling', value: 'false, with maxFontSizeMultiplier 1.2' },
  ]);
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, HIGH_TITLE);
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [
    { file: 'src/App.tsx', line: 10, setting: 'maxFontSizeMultiplier', value: '1.2' },
    { file: 'src/App.tsx', line: 11, setting: 'maxFontSizeMultiplier', value: '1.3' },
  ]);
  for (const x of findings) assert.ok(x.evidence.every((e) => e.line !== 9), x.title);
  assert.equal(inventory.length, 3);
});

test('places read from one JSX element share an element number; other elements have other numbers', () => {
  const model = buildModel({ root: fixture(CHECK, 'same-element-scaling-off') }, emptyConfig());
  const { places } = collectTextProps(model);
  const line9 = places.filter((p) => p.line === 9);
  assert.equal(line9.length, 2);
  assert.equal(line9[0]!.element, line9[1]!.element);
  const numbers = new Set(places.map((p) => p.element));
  assert.equal(numbers.size, 3);
});

test('a global default keeps its own finding and title', () => {
  const { findings } = run('global-default-react18');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.title, 'Text size capped at 1.3× for the whole app');
  assert.equal(findings[0]!.rank, 'high');
  assert.equal(findings[0]!.confidence, 'sure');
});

const UNDOCUMENTED = "a value React Native's documentation gives no meaning for";

test('0.9, -1 and .5 are check by hand with the value "<v>, a value React Native\'s documentation gives no meaning for"; 0 gives nothing; 1.5 is sure; Infinity keeps its reason', () => {
  const { findings, inventory } = run('cap-undocumented');
  const byHand = findings.find((f) => f.title === BY_HAND_TITLE);
  assert.ok(byHand);
  assert.equal(byHand.confidence, 'check-by-hand');
  assert.deepEqual(byHand.evidence, [
    { file: 'src/App.tsx', line: 7, setting: 'maxFontSizeMultiplier', value: `0.9, ${UNDOCUMENTED}` },
    { file: 'src/App.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: `-1, ${UNDOCUMENTED}` },
    { file: 'src/App.tsx', line: 9, setting: 'maxFontSizeMultiplier', value: `.5, ${UNDOCUMENTED}` },
    { file: 'src/App.tsx', line: 12, setting: 'maxFontSizeMultiplier', value: 'Infinity' },
  ]);
  const sure = findings.find((f) => f.title === MEDIUM_TITLE);
  assert.ok(sure);
  assert.deepEqual(sure.evidence.map((e) => [e.line, e.value]), [[11, '1.5']]);
  // 0 (no maximum) is in no finding, only in the inventory.
  assert.equal(findings.some((f) => f.evidence.some((e) => e.line === 10)), false);
  assert.deepEqual(
    inventory.map((i) => [i.line, i.value, i.resolved]),
    [
      [7, 0.9, true],
      [8, -1, true],
      [9, 0.5, true],
      [10, 0, true],
      [11, 1.5, true],
      [12, null, false],
    ],
  );
});

test('the check-by-hand explanation names the fifth reason', () => {
  const { findings } = run('cap-undocumented');
  const byHand = findings.find((f) => f.title === BY_HAND_TITLE)!;
  assert.equal(
    byHand.explanation,
    "The scan cannot judge the text size limit at 4 places. Each place names its reason: a value the scan cannot read, a component it does not know as text, a spread written after the attribute, global defaults that differ, or a value React Native's documentation gives no meaning for. A maxFontSizeMultiplier below 2 keeps text from growing to 200 percent.",
  );
});
