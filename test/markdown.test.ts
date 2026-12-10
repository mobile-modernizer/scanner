import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asText } from '../src/report/md-text.ts';
import { ALL_CHECKS } from '../src/checks/index.ts';
import { countLine, LIMITS_SENTENCE, MAKER_LINE, markdownOrder, renderMarkdown, renderOwnerSummary } from '../src/report/markdown.ts';
import { scan } from '../src/scan.ts';
import { renderSarif } from '../src/report/sarif.ts';
import { STORE_DATES } from '../src/store-dates.ts';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fixture, repoRoot, tempDir } from './helpers.ts';
import type { Finding, Report } from '../src/types.ts';

const BANNED = /compliant|compliance|accessible app|passes WCAG|fails WCAG/i;

/** An empty, valid report; `parts` replaces what a test sets. The store dates list the ids of the findings and the accepted findings that carry them. */
function makeReport(parts: Partial<Report> = {}): Report {
  const report: Report = {
    formatVersion: 1,
    scanner: { name: 'mm-scanner', version: '0.1.0', checks: ALL_CHECKS.map((c) => c.id) },
    scannedAt: '2026-12-09T10:00:00.000Z',
    app: { root: '.', kind: 'bare', platforms: ['ios', 'android'], reactNative: '0.88.1' },
    summary: {
      counts: {
        high: { sure: 0, 'check-by-hand': 0 },
        medium: { sure: 0, 'check-by-hand': 0 },
        low: { sure: 0, 'check-by-hand': 0 },
      },
      filesRead: 12,
      excluded: [],
    },
    storeDates: STORE_DATES.map((d) => ({ ...d, app: null, findings: [], accepted: [] })),
    findings: [],
    accepted: [],
    notChecked: [],
    inventory: [],
    staleConfig: [],
    config: { file: null, textComponents: [], ignore: [] },
    ...parts,
  };
  report.storeDates = report.storeDates.map((d) => ({
    ...d,
    findings: report.findings.filter((f) => f.storeDate === d.id).map((f) => f.id),
    accepted: report.accepted.filter((f) => f.storeDate === d.id).map((f) => f.id),
  }));
  return report;
}

/** A finding with defaults for what a test does not set. */
function finding(parts: Partial<Finding> & { id: string }): Finding {
  return {
    check: 'font-size-capped',
    title: `Finding ${parts.id}`,
    rank: 'high',
    confidence: 'sure',
    platform: 'both',
    wcag: [],
    evidence: [{ file: 'src/App.tsx', line: 1 }],
    explanation: 'An explanation.',
    fix: 'A fix.',
    ...parts,
  };
}

function lines(md: string): string[] {
  return md.split('\n');
}

/** The Markdown with every code span taken out (a run of n backticks up to the next run of exactly n). */
function withoutCodeSpans(md: string): string {
  let out = '';
  let i = 0;
  while (i < md.length) {
    if (md[i] !== '`') {
      out += md[i++];
      continue;
    }
    let n = 0;
    while (md[i + n] === '`') n++;
    const fence = '`'.repeat(n);
    let j = i + n;
    let close = -1;
    while (j < md.length) {
      const k = md.indexOf(fence, j);
      if (k < 0) break;
      let m = 0;
      while (md[k + m] === '`') m++;
      if (m === n) {
        close = k;
        break;
      }
      j = k + m;
    }
    if (close < 0) {
      out += md.slice(i, i + n);
      i += n;
      continue;
    }
    i = close + n;
  }
  return out;
}

/** The `|` of a line that no backslash escapes. */
function unescapedPipes(line: string): number {
  let count = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++;
      continue;
    }
    if (line[i] === '|') count++;
  }
  return count;
}

test('the parts stand in order', () => {
  const md = renderMarkdown(
    makeReport({
      findings: [finding({ id: 'a' }), finding({ id: 'b', confidence: 'check-by-hand' })],
      notChecked: [{ what: 'ios', reason: 'no ios folder' }],
      inventory: [{ check: 'font-size-capped', file: 'src/App.tsx', line: 3, value: 1.2, resolved: true }],
      staleConfig: ['unknown key: colour'],
    }),
  );
  const headings = lines(md).filter((l) => /^#{1,3} /.test(l));
  assert.deepEqual(headings, [
    '# Mobile Modernizer scan',
    "## For the app's owner",
    '## Store dates',
    '## For the developer',
    '### Findings',
    '### Check by hand',
    '## Not checked',
    '## Inventory',
    '## Stale configuration',
  ]);
});

test('the last line is the limits sentence', () => {
  const md = renderMarkdown(makeReport());
  assert.ok(md.endsWith(`\n${LIMITS_SENTENCE}\n`));
  assert.equal(lines(md).at(-2), LIMITS_SENTENCE);
  assert.equal(
    LIMITS_SENTENCE,
    'This scan reads code and settings. It does not test the running app and does not make an app compliant; manual testing with assistive technology is still needed.',
  );
});

test("the scan line names the kind, the platforms, the version, the files and the scanner's version", () => {
  const scanLine = (app: Report['app'], filesRead = 12): string =>
    lines(renderMarkdown(makeReport({ app, summary: { ...makeReport().summary, filesRead } }))).find((l) =>
      l.startsWith('Scanned on '),
    )!;
  assert.equal(
    scanLine({ root: '.', kind: 'bare', platforms: ['ios', 'android'], reactNative: '0.88.1' }),
    'Scanned on 2026-12-09. A React Native app (iOS and Android), React Native 0.88.1, 12 source files read. Scanner version 0.1.0.',
  );
  assert.equal(
    scanLine({ root: '.', kind: 'bare', platforms: ['android'], reactNative: '0.79.2' }),
    'Scanned on 2026-12-09. A React Native app (Android), React Native 0.79.2, 12 source files read. Scanner version 0.1.0.',
  );
  assert.equal(
    scanLine({ root: '.', kind: 'expo', platforms: [], reactNative: '0.81.0' }, 1),
    'Scanned on 2026-12-09. An Expo app without native folders, React Native 0.81.0, 1 source file read. Scanner version 0.1.0.',
  );
  assert.equal(
    scanLine({ root: '.', kind: 'expo-with-native', platforms: ['ios'], reactNative: '0.81.0' }),
    'Scanned on 2026-12-09. An Expo app with native folders (iOS), React Native 0.81.0, 12 source files read. Scanner version 0.1.0.',
  );
  assert.equal(
    scanLine({ root: '.', kind: 'unknown', platforms: [], reactNative: null }, 0),
    'Scanned on 2026-12-09. An app of a kind the scan could not tell, React Native (version not read), 0 source files read. Scanner version 0.1.0.',
  );
  assert.equal(
    scanLine({ root: '.', kind: 'bare', platforms: [], reactNative: null }),
    'Scanned on 2026-12-09. A React Native app (no native folders), React Native (version not read), 12 source files read. Scanner version 0.1.0.',
  );
});

test('the store dates table has one row per date, the rule is a link to its source, a date without a finding shows None', () => {
  const report = makeReport({
    findings: [
      finding({ id: 'sdk', title: 'Target SDK 34 is below 36', storeDate: 'play-target-36', check: 'android-target-sdk' }),
      finding({ id: 'scene', title: 'Scene | check', storeDate: 'apple-scene', confidence: 'check-by-hand' }),
    ],
  });
  report.storeDates[0]!.app = 'targets API 34';
  const md = renderMarkdown(report);
  const all = lines(md);
  const start = all.indexOf('| When | Store | Rule | In this app | Findings |');
  assert.ok(start > 0);
  assert.equal(all[start + 1], '| --- | --- | --- | --- | --- |');
  const rows = all.slice(start + 2, start + 2 + STORE_DATES.length);
  assert.equal(rows.length, 7);
  for (const row of rows) assert.ok(row.startsWith('| ') && row.endsWith(' |'), row);
  assert.equal(all[start + 2 + STORE_DATES.length], '');
  STORE_DATES.forEach((d, i) => {
    assert.ok(rows[i]!.includes(`[${asText(d.rule, 'cell')}](${d.source})`), d.id);
  });
  assert.equal(
    rows[0],
    `| since 31 August 2026 | Google Play | [${asText(STORE_DATES[0]!.rule, 'cell')}](${STORE_DATES[0]!.source}) | targets API 34 | Target SDK 34 is below 36 |`,
  );
  assert.ok(rows[3]!.endsWith('| — | Scene \\| check (check by hand) |'), rows[3]);
  assert.ok(rows[1]!.endsWith('| — | None |'), rows[1]);
  assert.ok(md.includes('\n\nAs announced by the stores; read on 2026-12-08.\n'));
});

test('findings with a store date come first, in the order of the dates; then high before medium before low; then in the order of the checks', () => {
  const report = makeReport({
    findings: [
      finding({ id: 'low', rank: 'low', check: 'android-target-sdk' }),
      finding({ id: 'caps', rank: 'high', check: 'font-size-capped' }),
      finding({ id: 'medium', rank: 'medium', check: 'ios-orientation-locked' }),
      finding({ id: 'scene', rank: 'high', check: 'ios-scene-lifecycle-missing', storeDate: 'apple-scene' }),
      finding({ id: 'sdk', rank: 'medium', check: 'android-target-sdk', storeDate: 'play-target-36' }),
      finding({ id: 'orientation', rank: 'high', check: 'ios-orientation-locked' }),
    ],
  });
  const order = markdownOrder(report, report.findings).map((f) => f.id);
  assert.deepEqual(order, ['sdk', 'scene', 'orientation', 'caps', 'medium', 'low']);
  const md = renderMarkdown(report);
  const titles = lines(md).filter((l) => l.startsWith('#### '));
  assert.deepEqual(titles, order.map((id) => `#### Finding ${id}`));
});

test('a finding block shows the meta line, the explanation, the fix and each place as file:line; a part the finding does not have is left out', () => {
  const md = renderMarkdown(
    makeReport({
      findings: [
        finding({
          id: 'abcdef0123456789',
          check: 'android-target-sdk',
          title: 'Target SDK 34 is below 36',
          platform: 'android',
          wcag: ['1.3.4', '1.4.4'],
          storeDate: 'play-target-36',
          explanation: 'The app targets API level 34.',
          fix: 'Raise targetSdkVersion to 36.',
          evidence: [
            { file: 'android/app/build.gradle', line: 12, setting: 'targetSdkVersion', value: '34', text: 'targetSdkVersion 34' },
          ],
        }),
        finding({ id: '0123456789abcdef', rank: 'medium', title: 'Plain', explanation: 'E.', fix: 'F.' }),
      ],
    }),
  );
  assert.ok(
    md.includes(
      [
        '#### Target SDK 34 is below 36',
        '',
        'High · Android · WCAG 1.3.4, 1.4.4 · since 31 August 2026, Google Play · id `abcdef0123456789`',
        '',
        'The app targets API level 34.',
        '',
        '**Fix.** Raise targetSdkVersion to 36.',
        '',
        '**Where.**',
        '',
        '- `android/app/build.gradle:12` — `targetSdkVersion` = `34`',
        '  `targetSdkVersion 34`',
        '',
      ].join('\n'),
    ),
  );
  assert.ok(
    md.includes(
      ['#### Plain', '', 'Medium · iOS and Android · id `0123456789abcdef`', '', 'E.', '', '**Fix.** F.', '', '**Where.**', '', '- `src/App.tsx:1`', ''].join(
        '\n',
      ),
    ),
  );
});

test('an evidence item without a line, without a setting, without a value is written without that part; the code line is there only with text', () => {
  const md = renderMarkdown(
    makeReport({
      findings: [
        finding({
          id: 'x',
          platform: 'ios',
          evidence: [
            { file: 'ios/App/Info.plist' },
            { file: 'ios/App/Info.plist', setting: 'UISupportedInterfaceOrientations' },
            { file: 'src/a.tsx', line: 3, value: 'getCap()' },
            { file: 'src/b.tsx', line: 4, setting: 'maxFontSizeMultiplier', value: '1.2' },
            { file: 'src/c.tsx', line: 5, value: '1.2', text: '<Text maxFontSizeMultiplier={1.2}>' },
          ],
        }),
      ],
    }),
  );
  assert.ok(md.includes('High · iOS · id `x`'));
  assert.ok(
    md.includes(
      [
        '**Where.**',
        '',
        '- `ios/App/Info.plist`',
        '- `ios/App/Info.plist` — `UISupportedInterfaceOrientations`',
        '- `src/a.tsx:3` — `getCap()`',
        '- `src/b.tsx:4` — `maxFontSizeMultiplier` = `1.2`',
        '- `src/c.tsx:5` — `1.2`',
        '  `<Text maxFontSizeMultiplier={1.2}>`',
        '',
      ].join('\n'),
    ),
  );
});

// Places grouped by file

/** The lines of report.md between a finding's "**Where.**" and the next empty line. */
function whereLines(md: string, title: string): string[] {
  const all = lines(md);
  const start = all.indexOf(`#### ${title}`);
  assert.ok(start >= 0, title);
  const where = all.indexOf('**Where.**', start);
  const out: string[] = [];
  for (let i = where + 2; i < all.length && all[i] !== ''; i++) out.push(all[i]!);
  return out;
}

test('five places in two files with the same setting and value give two lines, one per file, with the line numbers in ascending order', () => {
  const md = renderMarkdown(
    makeReport({
      findings: [
        finding({
          id: 'g1',
          title: 'Grouped',
          evidence: [
            { file: 'src/a/One.tsx', line: 90, setting: 'Dimensions.get', value: 'screen' },
            { file: 'src/b/Two.tsx', line: 9, setting: 'Dimensions.get', value: 'screen' },
            { file: 'src/a/One.tsx', line: 34, setting: 'Dimensions.get', value: 'screen' },
            { file: 'src/a/One.tsx', line: 77, setting: 'Dimensions.get', value: 'screen' },
            { file: 'src/b/Two.tsx', line: 4, setting: 'Dimensions.get', value: 'screen' },
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(whereLines(md, 'Grouped'), [
    '- `src/a/One.tsx`: lines 34, 77, 90 — `Dimensions.get` = `screen`',
    '- `src/b/Two.tsx`: lines 4, 9 — `Dimensions.get` = `screen`',
  ]);
});

test('places with different values in one file give one line on which each line number carries its value; a file with one place says "line"', () => {
  const md = renderMarkdown(
    makeReport({
      findings: [
        finding({
          id: 'g2',
          title: 'Values differ',
          evidence: [
            { file: 'src/a.tsx', line: 9, setting: 'maxFontSizeMultiplier', value: '1.4' },
            { file: 'src/a.tsx', line: 4, setting: 'maxFontSizeMultiplier', value: '1.2' },
            { file: 'src/b.tsx', line: 2, setting: 'maxFontSizeMultiplier', value: '1.3' },
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(whereLines(md, 'Values differ'), [
    '- `src/a.tsx`: line 4 = `1.2`, line 9 = `1.4`',
    '- `src/b.tsx`: line 2 — `maxFontSizeMultiplier` = `1.3`',
  ]);
});

test('one accepted place among three in a file: the file is not grouped, the mark follows the accepted place', () => {
  const md = renderMarkdown(
    makeReport({
      findings: [
        finding({
          id: 'g3',
          title: 'One accepted',
          evidence: [
            { file: 'src/a.tsx', line: 3, setting: 'maxFontSizeMultiplier', value: '1.2' },
            { file: 'src/a.tsx', line: 5, setting: 'maxFontSizeMultiplier', value: '1.2', accepted: { reason: 'Fixed **height**' } },
            { file: 'src/a.tsx', line: 9, setting: 'maxFontSizeMultiplier', value: '1.2' },
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(whereLines(md, 'One accepted'), [
    '- `src/a.tsx:3` — `maxFontSizeMultiplier` = `1.2`',
    '- `src/a.tsx:5` — `maxFontSizeMultiplier` = `1.2` — accepted: Fixed \\*\\*height\\*\\*',
    '- `src/a.tsx:9` — `maxFontSizeMultiplier` = `1.2`',
  ]);
});

test('a file with an accepted place is written one place per line; another file of the same finding without one is grouped', () => {
  const md = renderMarkdown(
    makeReport({
      findings: [
        finding({
          id: 'g7',
          title: 'Accepted in one file',
          evidence: [
            { file: 'src/a.tsx', line: 3, setting: 'maxFontSizeMultiplier', value: '1.2' },
            { file: 'src/a.tsx', line: 5, setting: 'maxFontSizeMultiplier', value: '1.2', accepted: { reason: 'Fixed height, by design' } },
            { file: 'src/a.tsx', line: 9, setting: 'maxFontSizeMultiplier', value: '1.2' },
            { file: 'src/b.tsx', line: 7, setting: 'maxFontSizeMultiplier', value: '1.2' },
            { file: 'src/b.tsx', line: 4, setting: 'maxFontSizeMultiplier', value: '1.2' },
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(whereLines(md, 'Accepted in one file'), [
    '- `src/a.tsx:3` — `maxFontSizeMultiplier` = `1.2`',
    '- `src/a.tsx:5` — `maxFontSizeMultiplier` = `1.2` — accepted: Fixed height, by design',
    '- `src/a.tsx:9` — `maxFontSizeMultiplier` = `1.2`',
    '- `src/b.tsx`: lines 4, 7 — `maxFontSizeMultiplier` = `1.2`',
  ]);
});

test('a finding with one place is written as before the grouping', () => {
  const md = renderMarkdown(
    makeReport({
      findings: [
        finding({
          id: 'g4',
          title: 'One place',
          evidence: [
            { file: 'android/app/build.gradle', line: 12, setting: 'targetSdkVersion', value: '34', text: 'targetSdkVersion 34' },
          ],
        }),
      ],
    }),
  );
  // The text the test "a finding block shows the meta line, …" expects for the same place.
  assert.deepEqual(whereLines(md, 'One place'), [
    '- `android/app/build.gradle:12` — `targetSdkVersion` = `34`',
    '  `targetSdkVersion 34`',
  ]);
});

test('places without a line stay on their own lines; a finding whose files each hold one place is written as before', () => {
  const md = renderMarkdown(
    makeReport({
      findings: [
        finding({
          id: 'g5',
          title: 'With a file setting',
          platform: 'ios',
          evidence: [
            { file: 'ios/App/Info.plist', line: 7, setting: 'UISupportedInterfaceOrientations', value: 'portrait' },
            { file: 'ios/App/AppDelegate.swift', setting: 'not read' },
            { file: 'ios/App/Info.plist', line: 12, setting: 'UISupportedInterfaceOrientations', value: 'portrait' },
          ],
        }),
        finding({
          id: 'g6',
          title: 'Two files',
          evidence: [
            { file: 'src/a.tsx', line: 3, setting: 'maxFontSizeMultiplier', value: '1.2' },
            { file: 'src/b.tsx', line: 4, setting: 'maxFontSizeMultiplier', value: '1.2' },
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(whereLines(md, 'With a file setting'), [
    '- `ios/App/Info.plist`: lines 7, 12 — `UISupportedInterfaceOrientations` = `portrait`',
    '- `ios/App/AppDelegate.swift` — `not read`',
  ]);
  assert.deepEqual(whereLines(md, 'Two files'), [
    '- `src/a.tsx:3` — `maxFontSizeMultiplier` = `1.2`',
    '- `src/b.tsx:4` — `maxFontSizeMultiplier` = `1.2`',
  ]);
});

test('the grouping applies under "Check by hand" and "Accepted by the team"', () => {
  const places = [
    { file: 'src/a.tsx', line: 8, setting: 'maxFontSizeMultiplier', value: 'getCap()' },
    { file: 'src/a.tsx', line: 2, setting: 'maxFontSizeMultiplier', value: 'getCap()' },
  ];
  const md = renderMarkdown(
    makeReport({
      findings: [finding({ id: 'h1', title: 'By hand', confidence: 'check-by-hand', evidence: places })],
      accepted: [
        finding({
          id: 'a1',
          title: 'All accepted',
          evidence: places.map((p) => ({ ...p, accepted: { reason: 'Kept on purpose' } })),
          intended: { reason: 'Kept on purpose' },
        }),
      ],
    }),
  );
  assert.ok(lines(md).indexOf('#### By hand') > lines(md).indexOf('### Check by hand'));
  assert.deepEqual(whereLines(md, 'By hand'), ['- `src/a.tsx`: lines 2, 8 — `maxFontSizeMultiplier` = `getCap()`']);
  assert.deepEqual(whereLines(md, 'All accepted'), ['- `src/a.tsx`: lines 2, 8 — `maxFontSizeMultiplier` = `getCap()`']);
});

test('report.json and report.sarif keep one entry per place when report.md groups them', () => {
  const report = scan({ root: fixture('font-size-capped', 'caps-by-rank'), now: new Date(0) });
  const high = report.findings.find((f) => f.title === 'Text size capped below 1.5×')!;
  assert.equal(high.evidence.length, 4);
  const files = new Set(high.evidence.map((e) => e.file));
  assert.ok(files.size < high.evidence.length, 'the fixture holds several places in one file');
  const sarif = JSON.parse(renderSarif(report, { base: '' }));
  const results = sarif.runs[0].results.filter((r: { properties: { findingId: string } }) => r.properties.findingId === high.id);
  assert.equal(results.length, 4);
  assert.ok(lines(renderMarkdown(report)).includes('- `src/App.tsx`: line 8 = `1`, line 9 = `1.2`, line 11 = `1`, line 12 = `1.3`'));
});

test('text from the app cannot act as Markdown', () => {
  const report = makeReport({
    findings: [
      finding({
        id: 'hostile',
        title: 'Look <b>here</b> [x](http://x.example) www.x.example',
        explanation: '# not a heading | ![img](http://x.example/a.png) <script>',
        fix: 'Fix *it* _now_ ~~old~~ `code`',
        storeDate: 'play-target-36',
        evidence: [
          {
            file: 'src/a`b](http://x.example)<img src=x>|.tsx',
            line: 2,
            setting: 'a|b',
            value: '**bold** | <script>\nsecond line',
            text: '<Text>{"|"}</Text>',
          },
          { file: 'src/Total\u202Exst.$x$.tsx', line: 4, value: '$m$ costs $(INHERITED_X)' },
          { file: 'GH-12 deadbeef1234567/App.tsx', line: 5, setting: 'GH-12', value: 'deadbeef1234567' },
        ],
      }),
    ],
    notChecked: [
      { what: '<img src=x>', reason: '# heading\n[x](http://x.example)' },
      { what: 'GH-12 deadbeef1234567', reason: 'fixed in GH-12 \u202Eand $x$, see deadbeef1234567 \u200B $m$ \u2066x\u2069 $5\u2028then' },
    ],
  });
  report.summary.excluded = [{ what: 'a|b](http://x.example)', count: 2 }];
  report.inventory = [{ check: 'font-size-capped', file: 'x', line: 1, value: 1.2, resolved: true }];
  report.staleConfig = ['<b>stale</b> [x](http://x.example)\n# heading'];
  const md = renderMarkdown(report);
  const plain = withoutCodeSpans(md);
  const allowed = new Set(STORE_DATES.map((d) => d.source));
  assert.equal(plain.includes('<'), false);
  // `](` and `://` stand only in the links of the store dates table and in the maker line.
  const linkFree = plain
    .split('\n')
    .filter((l) => !l.startsWith('| ') && l !== MAKER_LINE)
    .join('\n');
  assert.equal(linkFree.includes(']('), false);
  assert.equal(linkFree.includes('://'), false);
  for (const row of plain.split('\n').filter((l) => l.startsWith('| '))) {
    for (const m of row.matchAll(/\]\(([^)]*)\)/g)) assert.ok(allowed.has(m[1]!), m[1]);
  }
  // Every table row has the same number of unescaped |, counted with the code spans in.
  const rows = lines(md).filter((l) => l.startsWith('| '));
  assert.equal(rows.length, 9);
  for (const row of rows) assert.equal(unescapedPipes(row), 6, row);
  // The headings are those of the report and of the one finding.
  const headings = lines(md).filter((l) => l.startsWith('#'));
  assert.deepEqual(headings, [
    '# Mobile Modernizer scan',
    "## For the app's owner",
    '## Store dates',
    '## For the developer',
    '### Findings',
    '#### Look &lt;b&gt;here&lt;/b&gt; `[x](http://x.example`) `www.x.example`',
    '### Check by hand',
    '## Not checked',
    '## Inventory',
    '## Stale configuration',
  ]);
  // Text from the app stays on its line.
  assert.ok(md.includes('`**bold** | <script> second line`'));
  // No character of category Cf, nor U+2028, U+2029 or U+0085, stands in the report's source.
  assert.equal(/[\p{Cf}\u2028\u2029\u0085]/u.test(md), false);
  // Outside code spans, every $ has a backslash before it, and GH-12 and the hash stand nowhere.
  assert.equal(/(^|[^\\])\$/m.test(plain), false);
  assert.ok(plain.includes('\\$x\\$'));
  assert.equal(plain.includes('GH-12'), false);
  assert.equal(plain.includes('deadbeef1234567'), false);
  assert.ok(md.includes('`GH-12`'));
  assert.ok(md.includes('Total\\u202Exst.$x$.tsx'));
});

test('no banned word stands outside the two limits sentences', () => {
  const report = makeReport({
    findings: [
      finding({ id: 'a', storeDate: 'apple-scene' }),
      finding({ id: 'b', confidence: 'check-by-hand' }),
      finding({ id: 'c', upgrade: true }),
    ],
    notChecked: [{ what: 'ios', reason: 'no ios folder' }],
    inventory: [{ check: 'font-size-capped', file: 'src/App.tsx', line: 3, value: 1, resolved: true }],
  });
  for (const md of [renderMarkdown(report), renderMarkdown(makeReport())]) {
    assert.equal(md.split(LIMITS_SENTENCE).length - 1, 2);
    assert.doesNotMatch(md.split(LIMITS_SENTENCE).join(''), BANNED);
  }
});

test('with no findings both lists say "None."; with no note the section says "The scan gave no note."', () => {
  const md = renderMarkdown(makeReport());
  assert.ok(md.includes('### Findings\n\nNone.\n\n### Check by hand\n\nNone.\n\n## Not checked\n\nThe scan gave no note.\n'));
  assert.equal(md.includes('## Inventory'), false);
  assert.equal(md.includes('## Stale configuration'), false);
  assert.equal(md.includes('## Accepted by the team'), false);
  assert.ok(
    md.includes(
      '## For the developer\n\nTake the findings one at a time. Each gives the fix and every place as file:line. Change what the fix names, then run the scan again: a finding that is no longer listed is settled in the code. "Check by hand" means a person decides first. Where a fix says "record the reason", the place for it is .mobile-modernizer.yml. The JSON report (--format json) holds the same findings as data.\n',
    ),
  );
});

test('the notes are listed with what and why, and what was left out is listed with its count', () => {
  const report = makeReport({ notChecked: [{ what: 'ios', reason: 'no ios folder' }] });
  report.summary.excluded = [
    { what: '__tests__/', count: 3 },
    { what: '*.test.*', count: 1 },
  ];
  const md = renderMarkdown(report);
  assert.ok(
    md.includes('## Not checked\n\n- `ios`: no ios folder\n\nLeft out of the scan:\n\n- `__tests__/` (3)\n- `*.test.*` (1)\n'),
  );
});

test('the inventory shows the counts by value, then "no value" and "not read"', () => {
  const item = (value: number | null, resolved = true) => ({ check: 'font-size-capped' as const, file: 'src/App.tsx', line: 1, value, resolved });
  const md = renderMarkdown(
    makeReport({ inventory: [item(2), item(1.2), item(null, false), item(null), item(1.2), item(0), item(null)] }),
  );
  assert.ok(
    md.includes(
      [
        '## Inventory',
        '',
        'Text size limits (maxFontSizeMultiplier), every place the scan read:',
        '',
        '- 0: 1 place',
        '- 1.2: 2 places',
        '- 2: 1 place',
        '- no value (null or undefined): 2 places',
        '- not read: 1 place',
        '',
      ].join('\n'),
    ),
  );
});

/** The lines of the owner's summary, empty lines left out. */
function summaryLines(report: Report): string[] {
  return renderOwnerSummary(report)
    .split('\n')
    .filter((l) => l !== '');
}

test('the summary stands between the scan line and the store dates, and its last line is the maker line', () => {
  const report = makeReport({ findings: [finding({ id: 'a' })] });
  const md = renderMarkdown(report);
  const all = lines(md).filter((l) => l !== '');
  const owner = all.indexOf("## For the app's owner");
  assert.ok(all[owner - 1]!.startsWith('Scanned on '));
  const dates = all.indexOf('## Store dates');
  assert.ok(owner < dates);
  assert.equal(all[dates - 1], MAKER_LINE);
  assert.ok(md.includes(`\n\n${renderOwnerSummary(report)}\n\n## Store dates\n`));
  assert.equal(
    MAKER_LINE,
    'Made by Mobile Modernizer, which upgrades React Native apps and proves the result on devices: https://mobilemodernizer.ch/',
  );
});

test('the maker line stands once in the report; the limits sentence stands twice', () => {
  for (const report of [makeReport(), makeReport({ findings: [finding({ id: 'a', storeDate: 'play-16kb' })] })]) {
    const md = renderMarkdown(report);
    assert.equal(md.split(MAKER_LINE).length - 1, 1);
    assert.equal(md.split('Made by').length - 1, 1);
    assert.equal(md.split(LIMITS_SENTENCE).length - 1, 2);
  }
});

test('a date with findings gets a line with the store\'s rule, the count and the titles; a check-by-hand finding is marked; dates without a finding are counted in one sentence', () => {
  const report = makeReport({
    findings: [
      finding({ id: 'scene', title: 'The app does not declare the scene life cycle', storeDate: 'apple-scene' }),
      finding({ id: 'sdk', title: 'Target SDK 34 is below 36', storeDate: 'play-target-36', check: 'android-target-sdk' }),
      finding({
        id: 'sdk2',
        title: 'The target SDK differs',
        storeDate: 'play-target-36',
        check: 'android-target-sdk',
        confidence: 'check-by-hand',
      }),
    ],
  });
  const owner = summaryLines(report);
  assert.equal(owner[0], "## For the app's owner");
  assert.equal(owner[1], 'The stores have announced these dates. For each, what the scan found in this app:');
  const target = STORE_DATES.find((d) => d.id === 'play-target-36')!;
  const scene = STORE_DATES.find((d) => d.id === 'apple-scene')!;
  assert.equal(
    owner[2],
    `- **Since 31 August 2026, Google Play.** ${asText(target.rule)} 2 findings: Target SDK 34 is below 36; The target SDK differs (check by hand).`,
  );
  assert.equal(
    owner[3],
    `- **With the iOS 27 SDK (required for uploads from April 2027), App Store.** ${asText(scene.rule)} 1 finding: The app does not declare the scene life cycle.`,
  );
  assert.equal(owner[4], 'The other 5 dates are in the table "Store dates" below.');

  // With one date left over, the sentence is in the singular.
  const six = makeReport({
    findings: STORE_DATES.slice(0, 6).map((d) => finding({ id: d.id, storeDate: d.id })),
  });
  assert.ok(summaryLines(six).includes('The other date is in the table "Store dates" below.'));
  const seven = makeReport({ findings: STORE_DATES.map((d) => finding({ id: d.id, storeDate: d.id })) });
  assert.equal(summaryLines(seven).some((l) => l.startsWith('The other')), false);
});

test('with no dated finding the summary says "no finding for the 7 store dates"', () => {
  const owner = summaryLines(makeReport({ findings: [finding({ id: 'a' })] }));
  assert.equal(owner[1], 'The scan has no finding for the 7 store dates in the table "Store dates" below.');
  assert.equal(owner.some((l) => l.startsWith('The stores have announced')), false);
});

test('the count line counts by rank over both confidences', () => {
  const report = makeReport({
    findings: [
      finding({ id: 'a', rank: 'high' }),
      finding({ id: 'b', rank: 'high', confidence: 'check-by-hand' }),
      finding({ id: 'c', rank: 'medium', confidence: 'check-by-hand' }),
      finding({ id: 'd', rank: 'low' }),
    ],
  });
  assert.equal(countLine(report), '4 findings: 2 high, 1 medium, 1 low.');
  assert.equal(countLine(makeReport({ findings: [finding({ id: 'a', rank: 'low' })] })), '1 finding: 0 high, 0 medium, 1 low.');
  assert.ok(summaryLines(report).includes('4 findings: 2 high, 1 medium, 1 low.'));
});

test('with no finding it says "no finding from its <c> checks"', () => {
  const report = makeReport();
  const line = `The scan has no finding from its ${ALL_CHECKS.length} checks.`;
  assert.equal(countLine(report), line);
  const owner = summaryLines(report);
  assert.ok(owner.includes(line));
  assert.equal(owner.some((l) => l.includes('for a person to check') || l.includes('starts with a React Native upgrade')), false);
  assert.equal(owner.at(-1), MAKER_LINE);
  assert.equal(owner.at(-2), LIMITS_SENTENCE);
});

test('seven sure, high findings without a date: five titles and "and 2 more"', () => {
  const findings = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((t) => finding({ id: t, title: `Title ${t}` }));
  const report = makeReport({ findings });
  const summary = renderOwnerSummary(report);
  assert.ok(
    summary.includes(
      '7 findings: 7 high, 0 medium, 0 low.\nHigh, without a store date: Title A · Title B · Title C · Title D · Title E and 2 more.',
    ),
  );
  const five = makeReport({ findings: findings.slice(0, 5) });
  assert.ok(renderOwnerSummary(five).includes('High, without a store date: Title A · Title B · Title C · Title D · Title E.'));
});

test('a check-by-hand high finding is not among them', () => {
  const report = makeReport({
    findings: [
      finding({ id: 'b', title: 'By hand', confidence: 'check-by-hand' }),
      finding({ id: 'd', title: 'Dated', storeDate: 'apple-scene' }),
      finding({ id: 'm', title: 'Medium', rank: 'medium' }),
      finding({ id: 's', title: 'Sure <b>' }),
    ],
  });
  assert.ok(summaryLines(report).includes('High, without a store date: Sure &lt;b&gt;.'));
  const none = makeReport({ findings: [finding({ id: 'b', confidence: 'check-by-hand' })] });
  assert.equal(summaryLines(none).some((l) => l.startsWith('High, without a store date')), false);
});

test('the gaps line counts the notes and is absent with none', () => {
  const two = makeReport({
    notChecked: [
      { what: 'ios', reason: 'no ios folder' },
      { what: 'android', reason: 'no android folder' },
    ],
  });
  const summary = renderOwnerSummary(two);
  assert.ok(
    summary.includes(
      `Not checked: ios: no ios folder.\nNot checked: android: no android folder.\n\nThe scan has no finding from its ${ALL_CHECKS.length} checks.`,
    ),
  );
  const one = makeReport({ notChecked: [{ what: 'ios', reason: 'no ios folder' }] });
  assert.ok(summaryLines(one).includes('Not checked: ios: no ios folder.'));
  assert.equal(renderOwnerSummary(makeReport()).includes('could not be checked'), false);
  assert.equal(renderOwnerSummary(makeReport()).includes('Not checked:'), false);
});

test('the fact lines: singular, plural, and absent at zero (findings for a person to check)', () => {
  const one = makeReport({ findings: [finding({ id: 'a', confidence: 'check-by-hand' })] });
  assert.ok(
    renderOwnerSummary(one).endsWith(
      `\n\n1 finding is for a person to check: the scan cannot settle it from the code.\n${MAKER_LINE}`,
    ),
  );
  const three = makeReport({
    findings: ['a', 'b', 'c'].map((id) => finding({ id, confidence: 'check-by-hand' })),
  });
  assert.ok(
    summaryLines(three).includes('3 findings are for a person to check: the scan cannot settle them from the code.'),
  );
  const none = makeReport({ findings: [finding({ id: 'a' })] });
  assert.equal(renderOwnerSummary(none).includes('for a person to check'), false);
  assert.ok(renderOwnerSummary(none).endsWith(`${LIMITS_SENTENCE}\n\n${MAKER_LINE}`));
});

test('the fact lines: singular, plural, and absent at zero (fixes that start with an upgrade)', () => {
  const one = makeReport({
    findings: [finding({ id: 'a', upgrade: true }), finding({ id: 'b', confidence: 'check-by-hand' })],
  });
  assert.ok(
    renderOwnerSummary(one).endsWith(
      `\n\n1 finding is for a person to check: the scan cannot settle it from the code.\nThe fix of 1 finding starts with a React Native upgrade.\n${MAKER_LINE}`,
    ),
  );
  const two = makeReport({ findings: [finding({ id: 'a', upgrade: true }), finding({ id: 'b', upgrade: true })] });
  assert.ok(renderOwnerSummary(two).endsWith(`\n\nThe fix of 2 findings starts with a React Native upgrade.\n${MAKER_LINE}`));
  assert.equal(renderOwnerSummary(makeReport({ findings: [finding({ id: 'a' })] })).includes('React Native upgrade'), false);
});

test('the summary of an Expo app without native folders', () => {
  const report = scan({ root: fixture('_expo-no-native'), now: new Date(0) });
  assert.equal(report.app.kind, 'expo');
  assert.ok(report.notChecked.length > 0);
  const owner = summaryLines(report);
  assert.equal(report.notChecked.length, 1);
  assert.ok(owner.some((l) => l.startsWith('Not checked: native settings: ')));
  assert.equal(owner.some((l) => l.includes('could not be checked')), false);
  assert.ok(owner.includes(LIMITS_SENTENCE));
  assert.equal(owner.at(-1), MAKER_LINE);
  assert.ok(renderMarkdown(report).includes('An Expo app without native folders'));
});

test('an accepted place is marked in its finding; the section "Accepted by the team" shows the title, the reason and the places; a reason with Markdown in it is shown as text', () => {
  const partly = finding({
    id: 'p1',
    title: 'Partly accepted',
    evidence: [
      { file: 'src/a/One.tsx', line: 5, setting: 'maxFontSizeMultiplier', value: '1.2', accepted: { reason: 'Fixed **height** <b>' } },
      { file: 'src/b/Three.tsx', line: 5, setting: 'maxFontSizeMultiplier', value: '1.2' },
    ],
  });
  const whole = finding({
    id: 'w1',
    check: 'ios-orientation-locked',
    title: 'Wholly accepted',
    evidence: [{ file: 'ios/App/Info.plist', line: 7, accepted: { reason: 'See [docs](http://x.example) | # one' } }],
    intended: { reason: 'See [docs](http://x.example) | # one' },
  });
  const md = renderMarkdown(makeReport({ findings: [partly], accepted: [whole] }));
  const all = lines(md);
  assert.ok(all.includes('- `src/a/One.tsx:5` — `maxFontSizeMultiplier` = `1.2` — accepted: Fixed \\*\\*height\\*\\* &lt;b&gt;'), md);
  assert.ok(all.includes('- `src/b/Three.tsx:5` — `maxFontSizeMultiplier` = `1.2`'));
  const at = all.indexOf('## Accepted by the team');
  assert.ok(at > all.indexOf('### Check by hand'));
  assert.ok(at < all.indexOf('## Not checked'));
  const section = all.slice(at, all.indexOf('## Not checked')).filter((l) => l !== '');
  assert.deepEqual(section, [
    '## Accepted by the team',
    '#### Wholly accepted',
    'Accepted: See `[docs](http://x.example`) \\| \\# one',
    '**Where.**',
    '- `ios/App/Info.plist:7`',
  ]);
});

// The first screen: the date of the Apple rows, accepted findings, what was not checked

const APPLE_SDK_WHEN = 'with the iOS 27 SDK (required for uploads from April 2027)';

test('the two Apple rows name April 2027: the when text is "with the iOS 27 SDK (required for uploads from April 2027)" in the data, in the first screen\'s line and in the table', () => {
  const report = scan({ root: fixture('ios-scene-lifecycle-missing', 'manifest-missing'), now: new Date(0) });
  const scene = report.findings.find((f) => f.check === 'ios-scene-lifecycle-missing');
  assert.ok(scene);
  assert.equal(scene.storeDate, 'apple-scene');
  assert.equal(report.storeDates.find((d) => d.id === 'apple-scene')?.when, APPLE_SDK_WHEN);
  const owner = summaryLines(report);
  assert.ok(
    owner.some((l) => l.startsWith('- **With the iOS 27 SDK (required for uploads from April 2027), App Store.** ')),
    owner.join('\n'),
  );
  const md = renderMarkdown(report);
  const rows = lines(md).filter((l) => l.startsWith(`| ${APPLE_SDK_WHEN} | App Store | `));
  assert.equal(rows.length, 2);
  assert.ok(md.includes(` · ${APPLE_SDK_WHEN}, App Store · id `));
});

test('the accepted line: singular, plural, absent with none; it stands directly under the count line; it stands when no finding is left', () => {
  const one = makeReport({
    findings: [finding({ id: 'a' })],
    accepted: [finding({ id: 'w', intended: { reason: 'R.' } })],
  });
  assert.ok(
    renderOwnerSummary(one).includes(
      '1 finding: 1 high, 0 medium, 0 low.\n1 finding accepted by the team is not counted here; it is listed under "Accepted by the team".\nHigh, without a store date: Finding a.',
    ),
  );
  const none = makeReport({
    accepted: [finding({ id: 'w', intended: { reason: 'R.' } }), finding({ id: 'x', intended: { reason: 'R.' } })],
  });
  assert.ok(
    renderOwnerSummary(none).includes(
      `The scan has no finding from its ${ALL_CHECKS.length} checks.\n2 findings accepted by the team are not counted here; they are listed under "Accepted by the team".`,
    ),
  );
  for (const report of [makeReport(), makeReport({ findings: [finding({ id: 'a' })] })]) {
    assert.equal(renderOwnerSummary(report).includes('accepted by the team'), false);
  }
});

test('one note is written out on the first screen as "Not checked: <what>: <reason>."; two notes give two lines; three give "3 things could not be checked; …"; none gives no line', () => {
  const notes = [
    { what: 'ios', reason: 'no ios folder' },
    { what: 'android', reason: 'no android folder' },
    { what: 'src/big.js', reason: 'file larger than 1 MB' },
  ];
  const parts = {
    findings: [finding({ id: 'a' })],
    accepted: [finding({ id: 'w', intended: { reason: 'R.' } })],
  };
  const head = [
    '1 finding: 1 high, 0 medium, 0 low.',
    '1 finding accepted by the team is not counted here; it is listed under "Accepted by the team".',
    'High, without a store date: Finding a.',
  ].join('\n');
  const one = renderOwnerSummary(makeReport({ ...parts, notChecked: notes.slice(0, 1) }));
  assert.ok(one.includes(`\n\nNot checked: ios: no ios folder.\n\n${head}\n\n`), one);
  const two = renderOwnerSummary(makeReport({ ...parts, notChecked: notes.slice(0, 2) }));
  assert.ok(two.includes(`\n\nNot checked: ios: no ios folder.\nNot checked: android: no android folder.\n\n${head}\n\n`), two);
  const three = renderOwnerSummary(makeReport({ ...parts, notChecked: notes }));
  assert.ok(three.includes(`\n\n3 things could not be checked; they are listed under "Not checked".\n\n${head}\n\n`), three);
  assert.equal(three.includes('Not checked:'), false);
  const four = renderOwnerSummary(makeReport({ notChecked: [...notes, { what: 'x', reason: 'y' }] }));
  assert.ok(four.includes('\n4 things could not be checked; they are listed under "Not checked".\n'));
  const none = renderOwnerSummary(makeReport(parts));
  assert.equal(none.includes('Not checked'), false);
  assert.ok(none.includes(`${head}\n\n${LIMITS_SENTENCE}`));
  // The section "Not checked" is unchanged.
  assert.ok(renderMarkdown(makeReport({ notChecked: notes.slice(0, 1) })).includes('## Not checked\n\n- `ios`: no ios folder\n'));
});

test('a reason that ends with a full stop gets no second one', () => {
  const owner = summaryLines(
    makeReport({
      notChecked: [
        { what: 'ios', reason: 'no ios folder.' },
        { what: 'android', reason: 'no android folder' },
      ],
    }),
  );
  assert.ok(owner.includes('Not checked: ios: no ios folder.'));
  assert.ok(owner.includes('Not checked: android: no android folder.'));
  assert.equal(owner.some((l) => l.includes('..')), false);
});

test('a note whose what holds Markdown is written as text on one line', () => {
  const what = 'a`b](www.x.example)<img>|.tsx';
  const reason = 'could not read:\n# heading <b>';
  const summary = renderOwnerSummary(makeReport({ notChecked: [{ what, reason }] }));
  const line = summary.split('\n').find((l) => l.startsWith('Not checked: '));
  assert.equal(line, 'Not checked: ``a`b](www.x.example)<img>|.tsx``: could not read: \\# heading &lt;b&gt;.');
  assert.equal(summary.split('\n').some((l) => l.startsWith('#') && l !== "## For the app's owner"), false);
  const plain = withoutCodeSpans(line!);
  assert.equal(plain.includes('<'), false);
  assert.equal(plain.includes(']('), false);
  assert.equal(plain.includes('www.'), false);
  assert.equal(unescapedPipes(plain), 0);
});

test('the summary of an Expo app without native folders names the native settings', () => {
  const report = scan({ root: fixture('_expo-no-native'), now: new Date(0) });
  const owner = summaryLines(report);
  const version = report.notChecked[0]!.reason.match(/\(expo ([^)]+)\)/)?.[1];
  assert.ok(version);
  assert.ok(
    owner.includes(
      `Not checked: native settings: the native projects are generated by Expo at build time (expo ${version}); the checks of native settings were not run.`,
    ),
    owner.join('\n'),
  );
});

test('the words "1 thing" stand nowhere in src', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
    );
  const all = files(join(repoRoot, 'src'));
  assert.ok(all.some((f) => f.endsWith(join('report', 'markdown.ts'))));
  for (const file of all) {
    const text = readFileSync(file, 'utf8');
    assert.equal(text.includes('1 thing'), false, file);
    assert.equal(text.includes("'thing'"), false, file);
  }
});

// Notes for missing native folders, files left out by the config, and the order of the first screen

const UNKNOWN_NOTE = {
  what: 'native settings',
  reason: 'the app has no ios folder, no android folder and no Expo config; the checks of native settings were not run',
};

/** The blocks of the owner's summary (separated by one empty line). */
function summaryBlocks(report: Report): string[] {
  return renderOwnerSummary(report).split('\n\n');
}

test('_kind-unknown: one note "native settings" with the reason verbatim; the first screen shows it directly under the dates paragraph', () => {
  const report = scan({ root: fixture('_kind-unknown'), now: new Date(0) });
  assert.equal(report.app.kind, 'unknown');
  assert.deepEqual(report.notChecked, [UNKNOWN_NOTE]);
  const blocks = summaryBlocks(report);
  const at = blocks.indexOf(
    'Not checked: native settings: the app has no ios folder, no android folder and no Expo config; the checks of native settings were not run.',
  );
  assert.ok(at > 1, blocks.join('\n\n'));
  assert.ok(blocks[at - 1]!.startsWith('The scan has no finding for the 7 store dates') || blocks[at - 1]!.startsWith('The other '), blocks[at - 1]);
  assert.ok(blocks[at + 1]!.startsWith(countLine(report)), blocks[at + 1]);
});

test('_bare-android-only: the note "ios" with the reason verbatim; no note "android"', () => {
  const report = scan({ root: fixture('_bare-android-only'), now: new Date(0) });
  assert.equal(report.app.kind, 'bare');
  assert.deepEqual(
    report.notChecked.filter((n) => n.what === 'ios'),
    [{ what: 'ios', reason: 'the app has no ios folder; the iOS checks were not run' }],
  );
  assert.deepEqual(report.notChecked.filter((n) => n.what === 'android' || n.what === 'native settings'), []);
});

test('the not-checked block stands directly under the dates paragraph and before the count line', () => {
  const dated = makeReport({
    findings: [finding({ id: 'd', title: 'Dated', storeDate: 'apple-scene' }), finding({ id: 'a', title: 'Plain' })],
    notChecked: [{ what: 'ios', reason: 'no ios folder' }],
  });
  assert.deepEqual(summaryBlocks(dated), [
    "## For the app's owner",
    'The stores have announced these dates. For each, what the scan found in this app:',
    `- **With the iOS 27 SDK (required for uploads from April 2027), App Store.** ${asTextOfRule('apple-scene')} 1 finding: Dated.`,
    'The other 6 dates are in the table "Store dates" below.',
    'Not checked: ios: no ios folder.',
    '2 findings: 2 high, 0 medium, 0 low.\nHigh, without a store date: Plain.',
    LIMITS_SENTENCE,
    MAKER_LINE,
  ]);
  const undated = makeReport({
    findings: [finding({ id: 'a', title: 'Plain' }), finding({ id: 'b', title: 'Other', rank: 'low' })],
    notChecked: [{ what: 'ios', reason: 'no ios folder' }],
  });
  assert.deepEqual(summaryBlocks(undated), [
    "## For the app's owner",
    'The scan has no finding for the 7 store dates in the table "Store dates" below.',
    'Not checked: ios: no ios folder.',
    '2 findings: 1 high, 0 medium, 1 low.\nHigh, without a store date: Plain.',
    LIMITS_SENTENCE,
    MAKER_LINE,
  ]);
});

test('with one file left out the line is in the singular; with none there is no such line, also not for default excludes', () => {
  const one = makeReport({
    notChecked: [{ what: 'ios', reason: 'no ios folder' }],
    summary: { ...makeReport().summary, excluded: [{ what: '__tests__/', count: 4 }, { what: 'src/Old.tsx', count: 1, config: true }] },
  });
  assert.deepEqual(summaryBlocks(one).slice(2, 4), [
    'Not checked: ios: no ios folder.\nThe team\'s config file left out 1 file from the scan; see "Left out of the scan" under "Not checked".',
    `The scan has no finding from its ${ALL_CHECKS.length} checks.`,
  ]);
  const only = makeReport({
    summary: { ...makeReport().summary, excluded: [{ what: 'src/a/**', count: 2, config: true }, { what: 'b/', count: 3, config: true }] },
  });
  assert.equal(
    summaryBlocks(only)[2],
    'The team\'s config file left out 5 files from the scan; see "Left out of the scan" under "Not checked".',
  );
  for (const excluded of [[{ what: '__tests__/', count: 4 }], [{ what: 'src/a/**', count: 0, config: true as const }], []]) {
    const report = makeReport({ summary: { ...makeReport().summary, excluded } });
    assert.equal(renderOwnerSummary(report).includes('config file left out'), false, JSON.stringify(excluded));
  }
});

/** The rule of a store date as the summary writes it. */
function asTextOfRule(id: string): string {
  return asText(STORE_DATES.find((d) => d.id === id)!.rule);
}

// Accepted findings keep their store date on the first screen and in the table

const SCENE_ITEM = `- **With the iOS 27 SDK (required for uploads from April 2027), App Store.** ${asTextOfRule('apple-scene')}`;

test('a row with one finding and one accepted finding ends with " 1 more accepted by the team."', () => {
  const report = makeReport({
    findings: [finding({ id: 'd', title: 'Dated', storeDate: 'apple-scene' })],
    accepted: [finding({ id: 'w', title: 'Accepted one', storeDate: 'apple-scene', intended: { reason: 'R.' } })],
  });
  assert.ok(summaryLines(report).includes(`${SCENE_ITEM} 1 finding: Dated. 1 more accepted by the team.`), renderOwnerSummary(report));
  const two = makeReport({
    findings: [finding({ id: 'd', title: 'Dated', storeDate: 'apple-scene' })],
    accepted: ['w', 'x'].map((id) => finding({ id, storeDate: 'apple-scene', intended: { reason: 'R.' } })),
  });
  assert.ok(summaryLines(two).includes(`${SCENE_ITEM} 1 finding: Dated. 2 more accepted by the team.`));
});

test('every finding accepted, two of them dated: the first screen does not say "The scan has no finding for the 7 store dates"; it shows the two dates; "The other 5 dates are …"', () => {
  const report = makeReport({
    accepted: [
      finding({ id: 's', title: 'Scene', storeDate: 'apple-scene', intended: { reason: 'R.' } }),
      finding({ id: 't1', title: 'Target <b>', storeDate: 'play-target-36', confidence: 'check-by-hand', intended: { reason: 'R.' } }),
      finding({ id: 't2', title: 'Target two', storeDate: 'play-target-36', intended: { reason: 'R.' } }),
      finding({ id: 'u', title: 'Undated', intended: { reason: 'R.' } }),
    ],
  });
  const summary = renderOwnerSummary(report);
  assert.equal(summary.includes('The scan has no finding for the'), false);
  const play = STORE_DATES.find((d) => d.id === 'play-target-36')!;
  const playWhen = play.when.charAt(0).toUpperCase() + play.when.slice(1);
  assert.deepEqual(summaryBlocks(report).slice(1, 4), [
    'The stores have announced these dates. For each, what the scan found in this app:',
    [
      `- **${asText(playWhen)}, Google Play.** ${asTextOfRule('play-target-36')} 2 findings, accepted by the team: Target &lt;b&gt;; Target two.`,
      `${SCENE_ITEM} 1 finding, accepted by the team: Scene.`,
    ].join('\n'),
    'The other 5 dates are in the table "Store dates" below.',
  ]);
});

test('the table marks an accepted title with " (accepted)"', () => {
  const report = makeReport({
    findings: [finding({ id: 'd', title: 'Dated', storeDate: 'apple-scene', confidence: 'check-by-hand' })],
    accepted: [finding({ id: 'w', title: 'Taken | kept', storeDate: 'apple-scene', intended: { reason: 'R.' } })],
  });
  const row = lines(renderMarkdown(report)).find((l) => l.startsWith('| with the iOS 27 SDK (required for uploads from April 2027) | App Store | [') && l.includes('scene'));
  assert.ok(row);
  assert.ok(row.endsWith(' | Dated (check by hand); Taken \\| kept (accepted) |'), row);
  const only = makeReport({ accepted: [finding({ id: 'w', title: 'Taken', storeDate: 'apple-scene', intended: { reason: 'R.' } })] });
  const onlyRow = lines(renderMarkdown(only)).find((l) => l.startsWith('| with the iOS 27 SDK (required for uploads from April 2027) | App Store | [') && l.includes('scene'));
  assert.ok(onlyRow?.endsWith(' | Taken (accepted) |'), onlyRow);
});

/** A temporary app with the files given (path → text). */
function tempApp(files: Record<string, string>): string {
  const root = tempDir('mm-scanner-md-');
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

test('an Expo app without native folders and without a lock file names the exact expo version of package.json', () => {
  const pkg = (expo: string): string =>
    JSON.stringify({ name: 'example', private: true, dependencies: { expo, 'react-native': '0.85.2' } });
  const appJson = JSON.stringify({ expo: { name: 'example' } });
  const exact = tempApp({ 'package.json': pkg('58.0.1'), 'app.json': appJson });
  const range = tempApp({ 'package.json': pkg('~58.0.0'), 'app.json': appJson });
  try {
    const reason = (root: string): string | undefined =>
      scan({ root, now: new Date(0) }).notChecked.find((n) => n.what === 'native settings')?.reason;
    assert.equal(
      reason(exact),
      'the native projects are generated by Expo at build time (expo 58.0.1); the checks of native settings were not run',
    );
    assert.equal(
      reason(range),
      'the native projects are generated by Expo at build time (expo unknown); the checks of native settings were not run',
    );
  } finally {
    rmSync(exact, { recursive: true, force: true });
    rmSync(range, { recursive: true, force: true });
  }
});

test('a lock file whose react-native version does not parse gives "(version not read)" in the scan line', () => {
  const lock = (version: string): string =>
    JSON.stringify({
      name: 'example',
      lockfileVersion: 3,
      packages: {
        '': { name: 'example', dependencies: { 'react-native': '0.85.2' } },
        'node_modules/react-native': { version },
      },
    });
  const pkg = JSON.stringify({ name: 'example', private: true, dependencies: { 'react-native': '0.85.2' } });
  const odd = tempApp({ 'package.json': pkg, 'package-lock.json': lock('file:../react-native'), 'src/App.tsx': 'export {};\n' });
  const plain = tempApp({ 'package.json': pkg, 'package-lock.json': lock('0.85.2'), 'src/App.tsx': 'export {};\n' });
  try {
    const scanLine = (root: string): string => renderMarkdown(scan({ root, now: new Date(0) })).split('\n')[2]!;
    assert.equal(
      scanLine(odd),
      'Scanned on 1970-01-01. An app of a kind the scan could not tell, React Native (version not read), 1 source file read. Scanner version 0.1.0.',
    );
    assert.ok(scanLine(plain).includes(', React Native 0.85.2, '), scanLine(plain));
  } finally {
    rmSync(odd, { recursive: true, force: true });
    rmSync(plain, { recursive: true, force: true });
  }
});

test('report.scanner.checks lists the 15 checks in their order; the no-finding line uses its length', () => {
  const report = scan({ root: fixture('_empty-app'), now: new Date(0) });
  assert.deepEqual(
    report.scanner.checks,
    ALL_CHECKS.map((c) => c.id),
  );
  assert.equal(report.scanner.checks.length, 15);
  const three = makeReport({ scanner: { name: 'mm-scanner', version: '0.1.0', checks: ['font-size-capped', 'font-scaling-off', 'size-read-once'] } });
  assert.equal(countLine(three), 'The scan has no finding from its 3 checks.');
});

test('markdownOrder takes the order of the checks from the report', () => {
  const a = finding({ id: 'a', check: 'font-size-capped', rank: 'medium' });
  const b = finding({ id: 'b', check: 'font-scaling-off', rank: 'medium' });
  const ordered = (checks: string[]): string[] =>
    markdownOrder(makeReport({ scanner: { name: 'mm-scanner', version: '0.1.0', checks } }), [a, b]).map((f) => f.id);
  assert.deepEqual(ordered(['font-size-capped', 'font-scaling-off']), ['a', 'b']);
  assert.deepEqual(ordered(['font-scaling-off', 'font-size-capped']), ['b', 'a']);
});

const CONFIG_LINE = "The team's config file .mobile-modernizer.yml was read; what it changed is marked in this report.";

test('the config line stands in the developer part when a config file was read, and not without one, and not when it could not be parsed', () => {
  const withConfig = makeReport({
    config: { file: '.mobile-modernizer.yml', textComponents: [{ name: 'Label', from: '@acme/ui' }], ignore: [] },
  });
  const blocks = renderMarkdown(withConfig).split('\n\n');
  const paragraph = blocks.findIndex((b) => b.startsWith('Take the findings one at a time.'));
  assert.equal(blocks[paragraph - 1], '## For the developer');
  assert.equal(blocks[paragraph + 1], CONFIG_LINE);
  assert.ok(blocks[paragraph + 2]!.startsWith("The team's config file names 1 component as text"), blocks[paragraph + 2]);
  assert.equal(renderMarkdown(withConfig).split(CONFIG_LINE).length, 2);

  assert.equal(renderMarkdown(makeReport()).includes(CONFIG_LINE), false);
  const broken = scan({ root: fixture('_config', 'broken'), now: new Date(0) });
  assert.equal(broken.config.file, null);
  assert.equal(renderMarkdown(broken).includes(CONFIG_LINE), false);
  const read = scan({ root: fixture('_config', 'pressables-only'), now: new Date(0) });
  assert.ok(renderMarkdown(read).includes(CONFIG_LINE));
});

// The store table never prints a version the scan could not read

test('_store-table-unread-version: the row of play-16kb names the finding by its title and holds neither "0.84.1 [x]" nor "$m$" in any form', () => {
  const md = renderMarkdown(scan({ root: fixture('_store-table-unread-version') }));
  const source = STORE_DATES.find((d) => d.id === 'play-16kb')!.source;
  const rows = lines(md).filter((l) => l.startsWith('| ') && l.includes(`](${source})`));
  assert.equal(rows.length, 1, md);
  const row = rows[0]!;
  // Escapes and code spans taken out, so that no form of the text is missed.
  const bare = row.replace(/[\\`]/g, '');
  assert.equal(bare.includes('0.84.1 [x]'), false, row);
  assert.equal(bare.includes('$m$'), false, row);
  assert.equal(bare.includes('x.example'), false, row);
  assert.ok(row.endsWith(' | The React Native version could not be read for the 16 KB check (check by hand) |'), row);
});
