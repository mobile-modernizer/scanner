import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { scan } from '../src/scan.ts';
import type { Finding } from '../src/types.ts';
import { fixture } from './helpers.ts';

const CHECK = 'font-scaling-off';
const WCAG_SENTENCE =
  'WCAG 1.4.4 asks that text can be resized up to 200 percent without loss of content or functionality.';
const SURE_TITLE = 'Text scaling is switched off';
const SURE_FIX =
  'Remove allowFontScaling={false} at these places and make the layout hold larger text. If text at a place must not grow, record the reason in .mobile-modernizer.yml.';
const BY_HAND_TITLE = 'Text scaling may be switched off';
const BY_HAND_FIX =
  'Check each place. Where text scaling is switched off, remove allowFontScaling={false} and make the layout hold larger text.';

function sureExplanation(n: string): string {
  return `allowFontScaling is false at ${n}. Text there keeps its size when the user chooses a larger text size in the system settings. ${WCAG_SENTENCE}`;
}

function byHandExplanation(n: string): string {
  return `The scan cannot tell whether text scaling is switched off at ${n}. Each place names its reason: a value the scan cannot read, a component it does not know as text, a spread written after the attribute, or global defaults that differ. Where allowFontScaling is false, text keeps its size when the user chooses a larger text size.`;
}

function run(name: string): Finding[] {
  const report = scan({ root: fixture(CHECK, name), now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === CHECK);
  for (const f of findings) {
    assert.ok(f.fix.length > 0, f.title);
    assert.equal(f.platform, 'both', f.title);
    assert.deepEqual(f.wcag, ['1.4.4'], f.title);
    assert.equal(f.rank, 'high', f.title);
    assert.equal('storeDate' in f, false, f.title);
  }
  return findings;
}

test('prop-false: one sure, high finding with the place', () => {
  const findings = run('prop-false');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, SURE_TITLE);
  assert.equal(f.confidence, 'sure');
  assert.equal(f.explanation, sureExplanation('2 places'));
  assert.equal(f.fix, SURE_FIX);
  assert.deepEqual(f.evidence[0], { file: 'src/App.tsx', line: 7, setting: 'allowFontScaling', value: 'false' });
});

test('two places in two files give one finding with two evidence items', () => {
  const findings = run('prop-false');
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0]!.evidence, [
    { file: 'src/App.tsx', line: 7, setting: 'allowFontScaling', value: 'false' },
    { file: 'src/Settings.tsx', line: 4, setting: 'allowFontScaling', value: 'false' },
  ]);
});

test('prop-true: nothing', () => {
  assert.equal(run('prop-true').length, 0);
});

test('prop-expression: check by hand with the expression as written', () => {
  const findings = run('prop-expression');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(f.explanation, byHandExplanation('1 place'));
  assert.equal(f.fix, BY_HAND_FIX);
  assert.deepEqual(f.evidence, [{ file: 'src/App.tsx', line: 5, setting: 'allowFontScaling', value: 'settings.scale' }]);
});

test('wrapper-false: sure, the place is the use of the wrapper', () => {
  const findings = run('wrapper-false');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, SURE_TITLE);
  assert.equal(f.confidence, 'sure');
  assert.equal(f.explanation, sureExplanation('1 place'));
  assert.deepEqual(f.evidence, [{ file: 'src/App.tsx', line: 8, setting: 'allowFontScaling', value: 'false' }]);
});

test('unknown-component-false: check by hand, "false on <component>"', () => {
  const findings = run('unknown-component-false');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [
    { file: 'src/App.tsx', line: 5, setting: 'allowFontScaling', value: 'false on PaperText' },
  ]);
});

test('global-false-react18: sure, high, for the whole app', () => {
  const findings = run('global-false-react18');
  assert.equal(findings.length, 2);
  for (const [component, line] of [
    ['Text', 5],
    ['TextInput', 7],
  ] as const) {
    const f = findings.find((x) => x.evidence[0]?.setting === `${component}.defaultProps.allowFontScaling`);
    assert.ok(f, component);
    assert.equal(f.title, 'Text scaling is switched off for the whole app');
    assert.equal(f.confidence, 'sure');
    assert.equal(
      f.explanation,
      `${component}.defaultProps.allowFontScaling is set to false in src/index.js. With React 18.3.1 this is the default for every ${component} of the app, so text keeps its size when the user chooses a larger text size. ${WCAG_SENTENCE}`,
    );
    assert.equal(f.fix, 'Remove the line and make the layout hold larger text.');
    assert.deepEqual(f.evidence, [
      { file: 'src/index.js', line, setting: `${component}.defaultProps.allowFontScaling`, value: 'false' },
    ]);
  }
});

test('global-false-react19: check by hand, names React 19', () => {
  const findings = run('global-false-react19');
  assert.equal(findings.length, 2);
  const f = findings.find((x) => x.evidence[0]?.setting === 'Text.defaultProps.allowFontScaling');
  assert.ok(f);
  assert.equal(f.title, 'A global default switches text scaling off, and it may not apply');
  assert.equal(f.confidence, 'check-by-hand');
  assert.equal(
    f.explanation,
    'Text.defaultProps.allowFontScaling is set to false in src/index.js. React 19 removed defaultProps for function components, so with React 19.2.0 the scan cannot tell whether this line still takes effect. If it does, text in the whole app keeps its size when the user chooses a larger text size.',
  );
  assert.equal(
    f.fix,
    "Check on a device whether text follows the system's text size, then remove the line and make the layout hold larger text.",
  );
});

test('global-object-form: the object form is read', () => {
  const findings = run('global-object-form');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, 'Text scaling is switched off for the whole app');
  assert.equal(f.confidence, 'sure');
  assert.deepEqual(f.evidence, [
    { file: 'src/index.ts', line: 5, setting: 'Text.defaultProps.allowFontScaling', value: 'false' },
  ]);
});

test('handed-on-default-false: a default of false handed on to Text is sure, high', () => {
  const findings = run('handed-on-default-false');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, SURE_TITLE);
  assert.equal(f.confidence, 'sure');
  assert.equal(f.explanation, sureExplanation('1 place'));
  assert.deepEqual(f.evidence, [
    { file: 'src/Fixed.tsx', line: 4, setting: 'allowFontScaling', value: 'false (default of Fixed)' },
  ]);
});

test('handed-on-runtime: a value from a local expression stays check by hand', () => {
  const findings = run('handed-on-runtime');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [{ file: 'src/App.tsx', line: 7, setting: 'allowFontScaling', value: '!fixed' }]);
});

test("reanimated-text: allowFontScaling false on Reanimated's Animated.Text is sure", () => {
  const findings = run('reanimated-text');
  assert.equal(findings.length, 2);
  const sure = findings.find((f) => f.confidence === 'sure');
  assert.ok(sure);
  assert.equal(sure.title, SURE_TITLE);
  assert.equal(sure.explanation, sureExplanation('2 places'));
  // The default import and a namespace import of react-native-reanimated.
  assert.deepEqual(sure.evidence, [
    { file: 'src/App.tsx', line: 8, setting: 'allowFontScaling', value: 'false' },
    { file: 'src/Counter.tsx', line: 5, setting: 'allowFontScaling', value: 'false' },
  ]);
  // Animated.Text of another package is not known as text.
  const byHand = findings.find((f) => f.confidence === 'check-by-hand');
  assert.ok(byHand);
  assert.deepEqual(byHand.evidence, [
    { file: 'src/Other.tsx', line: 5, setting: 'allowFontScaling', value: 'false on Animated.Text' },
  ]);
});

test('the check is registered after size-read-once', () => {
  const ids = ALL_CHECKS.map((c) => c.id);
  assert.equal(ids[ids.indexOf(CHECK) - 1], 'size-read-once');
  assert.ok(ids.indexOf(CHECK) < ids.indexOf('ios-scene-lifecycle-missing'));
});

test('attribute-before-spread: false before {...props} is check by hand with "false before a spread"; false after the spread is sure', () => {
  const findings = run('attribute-before-spread');
  assert.equal(findings.length, 2);
  const sure = findings.find((f) => f.confidence === 'sure');
  assert.ok(sure);
  assert.equal(sure.title, SURE_TITLE);
  assert.deepEqual(sure.evidence, [{ file: 'src/Fixed.tsx', line: 5, setting: 'allowFontScaling', value: 'false' }]);
  const byHand = findings.find((f) => f.confidence === 'check-by-hand');
  assert.ok(byHand);
  assert.equal(byHand.title, BY_HAND_TITLE);
  assert.equal(byHand.explanation, byHandExplanation('1 place'));
  assert.deepEqual(byHand.evidence, [
    { file: 'src/Body.tsx', line: 5, setting: 'allowFontScaling', value: 'false before a spread' },
  ]);
});

test('global-defaults-differ: false and true give check by hand', () => {
  const findings = run('global-defaults-differ');
  assert.equal(findings.length, 1);
  const f = findings[0]!;
  assert.equal(f.title, BY_HAND_TITLE);
  assert.equal(f.confidence, 'check-by-hand');
  assert.deepEqual(f.evidence, [
    {
      file: 'src/index.js',
      line: 5,
      setting: 'allowFontScaling',
      value: 'Text.defaultProps: false (one of 2 defaults that differ)',
    },
  ]);
});

test('a limit on an element whose scaling is surely off is named in the place of the scaling finding; a place the scan cannot read keeps its value', () => {
  const report = scan({ root: fixture('font-size-capped', 'same-element-scaling-off'), now: new Date(0) });
  const findings = report.findings.filter((f) => f.check === CHECK);
  assert.equal(findings.length, 2);
  const sure = findings.find((f) => f.confidence === 'sure');
  assert.ok(sure);
  assert.equal(sure.explanation, sureExplanation('1 place'));
  assert.deepEqual(sure.evidence, [
    { file: 'src/App.tsx', line: 9, setting: 'allowFontScaling', value: 'false, with maxFontSizeMultiplier 1.2' },
  ]);
  const byHand = findings.find((f) => f.confidence === 'check-by-hand');
  assert.ok(byHand);
  assert.deepEqual(byHand.evidence, [{ file: 'src/App.tsx', line: 11, setting: 'allowFontScaling', value: 'flag' }]);
});
