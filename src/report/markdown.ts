// The Markdown report (report.md), made from the JSON report alone: it reads
// no file and no model. Text enters it only through asText and asCode
// (md-text.ts); beside them it holds only the fixed texts of this file.

import type { Evidence, Finding, Rank, Report, ReportStoreDate } from '../types.ts';
import { count } from '../model/util.ts';
import { WEBSITE } from '../website.ts';
import { asCode as C, asText as T } from './md-text.ts';

/** The limits of a scan, as approved; README.md line 20 holds the same sentence. */
export const LIMITS_SENTENCE =
  'This scan reads code and settings. It does not test the running app and does not make an app compliant; manual testing with assistive technology is still needed.';

/** The maker line, once in a report, and nowhere else in what the tool writes or prints. */
export const MAKER_LINE = `Made by Mobile Modernizer, which upgrades React Native apps and proves the result on devices: ${WEBSITE}`;

const DEVELOPER_PARAGRAPH =
  'Take the findings one at a time. Each gives the fix and every place as file:line. Change what the fix names, then run the scan again: a finding that is no longer listed is settled in the code. "Check by hand" means a person decides first. Where a fix says "record the reason", the place for it is .mobile-modernizer.yml. The JSON report (--format json) holds the same findings as data.';

/** In the developer part, when the team's config file was read and parsed. */
const CONFIG_LINE = "The team's config file .mobile-modernizer.yml was read; what it changed is marked in this report.";

const RANK_ORDER: Record<Rank, number> = { high: 0, medium: 1, low: 2 };
const RANK_WORD: Record<Rank, string> = { high: 'High', medium: 'Medium', low: 'Low' };
const PLATFORM_WORD: Record<Finding['platform'], string> = { ios: 'iOS', android: 'Android', both: 'iOS and Android' };

/**
 * The order of findings in the Markdown: those with a store date first, in
 * the order of `report.storeDates`; then the others; within each group by
 * rank, then by the position of the finding's check in the checks the scan
 * ran (`report.scanner.checks`), then as they stand in `findings`. The JSON report keeps its own order.
 */
export function markdownOrder(report: Report, findings: Finding[]): Finding[] {
  const dates = report.storeDates.map((d) => d.id);
  const checks = report.scanner.checks;
  const dateIndex = (f: Finding): number => {
    if (!f.storeDate) return dates.length + 1;
    const i = dates.indexOf(f.storeDate);
    return i < 0 ? dates.length : i;
  };
  const checkIndex = (f: Finding): number => {
    const i = checks.indexOf(f.check);
    return i < 0 ? checks.length : i;
  };
  return findings
    .map((f, i) => ({ f, i }))
    .sort(
      (a, b) =>
        dateIndex(a.f) - dateIndex(b.f) ||
        RANK_ORDER[a.f.rank] - RANK_ORDER[b.f.rank] ||
        checkIndex(a.f) - checkIndex(b.f) ||
        a.i - b.i,
    )
    .map(({ f }) => f);
}

function platformsWord(platforms: Report['app']['platforms']): string {
  const ios = platforms.includes('ios');
  const android = platforms.includes('android');
  if (ios && android) return 'iOS and Android';
  if (ios) return 'iOS';
  if (android) return 'Android';
  return 'no native folders';
}

function appWords(app: Report['app']): string {
  switch (app.kind) {
    case 'bare':
      return `A React Native app (${platformsWord(app.platforms)})`;
    case 'expo':
      return 'An Expo app without native folders';
    case 'expo-with-native':
      return `An Expo app with native folders (${platformsWord(app.platforms)})`;
    default:
      return 'An app of a kind the scan could not tell';
  }
}

function scanLine(report: Report): string {
  const version = report.app.reactNative === null ? '(version not read)' : T(report.app.reactNative);
  return `Scanned on ${T(report.scannedAt.slice(0, 10))}. ${appWords(report.app)}, React Native ${version}, ${count(report.summary.filesRead, 'source file', 'source files')} read. Scanner version ${T(report.scanner.version)}.`;
}

/** A finding's title as listed beside a store date: ` (check by hand)` follows the title of such a finding. */
function listedTitle(f: Finding, where?: 'cell'): string {
  return f.confidence === 'check-by-hand' ? `${T(f.title, where)} (check by hand)` : T(f.title, where);
}

/** The findings of a store date's row, in the Markdown's order. */
function rowFindings(report: Report, row: ReportStoreDate): Finding[] {
  const ids = new Set(row.findings);
  return markdownOrder(
    report,
    report.findings.filter((f) => ids.has(f.id)),
  );
}

/** The accepted findings of a store date's row, in the Markdown's order. */
function rowAccepted(report: Report, row: ReportStoreDate): Finding[] {
  const ids = new Set(row.accepted);
  return markdownOrder(
    report,
    report.accepted.filter((f) => ids.has(f.id)),
  );
}

function storeDateBlocks(report: Report): string[] {
  const rows = report.storeDates.map((d) => {
    const titles = [
      ...rowFindings(report, d).map((f) => listedTitle(f, 'cell')),
      ...rowAccepted(report, d).map((f) => `${T(f.title, 'cell')} (accepted)`),
    ];
    const cells = [
      T(d.when, 'cell'),
      T(d.store, 'cell'),
      `[${T(d.rule, 'cell')}](${d.source})`,
      d.app === null ? '—' : T(d.app, 'cell'),
      titles.length > 0 ? titles.join('; ') : 'None',
    ];
    return `| ${cells.join(' | ')} |`;
  });
  const table = ['| When | Store | Rule | In this app | Findings |', '| --- | --- | --- | --- | --- |', ...rows].join('\n');
  const blocks = ['## Store dates', table];
  const first = report.storeDates[0];
  if (first) blocks.push(`As announced by the stores; read on ${T(first.readOn)}.`);
  return blocks;
}

/**
 * One place: `file` or `file:line`, then the setting and the value where the
 * item has them, and the team's reason when it accepts the place (left out in
 * "Accepted by the team", where the finding's reason stands above).
 */
function evidenceLine(e: Evidence, withAccepted = true): string {
  const place = C(e.line === undefined ? e.file : `${e.file}:${e.line}`);
  let line = `- ${place}${settingAndValue(e)}${acceptedMark(e, withAccepted)}`;
  if (e.text !== undefined) line += `\n  ${C(e.text)}`;
  return line;
}

/** ` — setting = value`, ` — setting` or ` — value`, as the place has them; empty when it has neither. */
function settingAndValue(e: Evidence): string {
  if (e.setting !== undefined && e.value !== undefined) return ` — ${C(e.setting)} = ${C(e.value)}`;
  if (e.setting !== undefined) return ` — ${C(e.setting)}`;
  if (e.value !== undefined) return ` — ${C(e.value)}`;
  return '';
}

function acceptedMark(e: Evidence, withAccepted: boolean): string {
  return withAccepted && e.accepted ? ` — accepted: ${T(e.accepted.reason)}` : '';
}

/**
 * Places of one file that can stand on one line: each has a line and no code
 * line, and all name the same setting.
 */
function oneLineable(places: Evidence[]): boolean {
  return places.length > 0 && places.every((p) => p.line !== undefined && p.text === undefined && p.setting === places[0]!.setting);
}

/**
 * The places of one file on one line, by line number in ascending order:
 * `file: lines 3, 5 — setting = value` when every place has the same value;
 * otherwise `file: line 3 = value, line 5 = value`.
 */
function fileLine(file: string, places: Evidence[]): string {
  const sorted = [...places].sort((a, b) => a.line! - b.line!);
  const first = sorted[0]!;
  if (sorted.every((p) => p.value === first.value)) {
    const numbers = sorted.map((p) => p.line).join(', ');
    return `- ${C(file)}: ${sorted.length === 1 ? 'line' : 'lines'} ${numbers}${settingAndValue(first)}`;
  }
  const items = sorted.map((p) => `line ${p.line}${p.value === undefined ? '' : ` = ${C(p.value)}`}`);
  return `- ${C(file)}: ${items.join(', ')}`;
}

/**
 * A finding's places. When a file holds several places with a line that can
 * stand on one line, the places are written one line per file, in the order
 * the files first appear; a place without a line stays on its own line.
 * Otherwise (also for a finding with one place) each place is on its own line.
 * A file that holds a place with the team's reason after it is never grouped:
 * a reason between line numbers would read as part of the list.
 * The JSON and SARIF reports keep one entry per place.
 */
function whereBlock(evidence: Evidence[], withAccepted = true): string {
  const byFile = new Map<string, Evidence[]>();
  for (const e of evidence) byFile.set(e.file, [...(byFile.get(e.file) ?? []), e]);
  const withLine = (places: Evidence[]): Evidence[] => places.filter((p) => p.line !== undefined);
  const canGroup = (places: Evidence[]): boolean =>
    oneLineable(withLine(places)) && !(withAccepted && places.some((p) => p.accepted));
  const grouped = [...byFile.values()].some((places) => withLine(places).length > 1 && canGroup(places));
  if (!grouped) return evidence.map((e) => evidenceLine(e, withAccepted)).join('\n');
  const out: string[] = [];
  for (const [file, places] of byFile) {
    if (!canGroup(places)) {
      out.push(...places.map((e) => evidenceLine(e, withAccepted)));
      continue;
    }
    out.push(fileLine(file, withLine(places)));
    out.push(...places.filter((p) => p.line === undefined).map((e) => evidenceLine(e, withAccepted)));
  }
  return out.join('\n');
}

/**
 * Fixed sentences that a check puts at the end of an explanation or a fix,
 * with the names in them written as code. Each pattern matches only the
 * sentence as the check writes it.
 */
const CODED_ENDINGS: { pattern: RegExp; render: (m: RegExpExecArray) => string }[] = [
  {
    pattern: /(?:^| )If your team regenerates ios and android with expo prebuild, make the same change in (\S+) too\.$/,
    render: (m) =>
      `If your team regenerates ${C('ios')} and ${C('android')} with ${C('expo prebuild')}, make the same change in ${C(m[1]!)} too.`,
  },
  {
    pattern:
      /(?:^| )If your team regenerates ios and android with expo prebuild, set ios\.deploymentTarget of the expo-build-properties plugin in (\S+) too\.$/,
    render: (m) =>
      `If your team regenerates ${C('ios')} and ${C('android')} with ${C('expo prebuild')}, set ${C('ios.deploymentTarget')} of the ${C('expo-build-properties')} plugin in ${C(m[1]!)} too.`,
  },
  {
    pattern: /(?:^| )Your app opts out of this with PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY; at target API level 37 the opt-out is gone\.$/,
    render: () =>
      `Your app opts out of this with ${C('PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY')}; at target API level 37 the opt-out is gone.`,
  },
  {
    pattern:
      /(?:^| )Your app sets PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY, but it targets API level (\d+): on Android 17 and later the opt-out is ignored, so on tablets and unfolded foldables this lock is ignored too\.$/,
    render: (m) =>
      `Your app sets ${C('PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY')}, but it targets API level ${m[1]!}: on Android 17 and later the opt-out is ignored, so on tablets and unfolded foldables this lock is ignored too.`,
  },
];

/** An explanation or a fix: as text, except a fixed sentence at its end whose names are written as code. */
function prose(text: string): string {
  for (const { pattern, render } of CODED_ENDINGS) {
    const m = pattern.exec(text);
    if (!m) continue;
    const before = text.slice(0, m.index);
    return before.trim() === '' ? render(m) : `${T(before)} ${render(m)}`;
  }
  return T(text);
}

function findingBlocks(report: Report, f: Finding): string[] {
  const meta = [RANK_WORD[f.rank], PLATFORM_WORD[f.platform]];
  if (f.wcag.length > 0) meta.push(`WCAG ${f.wcag.map((w) => T(w)).join(', ')}`);
  const date = f.storeDate ? report.storeDates.find((d) => d.id === f.storeDate) : undefined;
  if (date) meta.push(`${T(date.when)}, ${T(date.store)}`);
  meta.push(`id ${C(f.id)}`);
  const blocks = [`#### ${T(f.title)}`, meta.join(' · '), prose(f.explanation), `**Fix.** ${prose(f.fix)}`, '**Where.**'];
  if (f.evidence.length > 0) blocks.push(whereBlock(f.evidence));
  return blocks;
}

/** A finding the team accepted: its title, the team's reason and its places. */
function acceptedBlocks(f: Finding): string[] {
  const blocks = [`#### ${T(f.title)}`, `Accepted: ${T(f.intended?.reason ?? '')}`, '**Where.**'];
  if (f.evidence.length > 0) blocks.push(whereBlock(f.evidence, false));
  return blocks;
}

function findingList(report: Report, heading: string, findings: Finding[]): string[] {
  if (findings.length === 0) return [heading, 'None.'];
  return [heading, ...markdownOrder(report, findings).flatMap((f) => findingBlocks(report, f))];
}

function notCheckedBlocks(report: Report): string[] {
  const blocks = ['## Not checked'];
  blocks.push(
    report.notChecked.length > 0
      ? report.notChecked.map((n) => `- ${C(n.what)}: ${T(n.reason)}`).join('\n')
      : 'The scan gave no note.',
  );
  if (report.summary.excluded.length > 0) {
    blocks.push('Left out of the scan:', report.summary.excluded.map((x) => `- ${C(x.what)} (${x.count})`).join('\n'));
  }
  return blocks;
}

function inventoryBlocks(report: Report): string[] {
  if (report.inventory.length === 0) return [];
  const byValue = new Map<number | string, number>();
  let noValue = 0;
  let notRead = 0;
  for (const item of report.inventory) {
    if (!item.resolved) notRead++;
    else if (item.value === null) noValue++;
    else byValue.set(item.value, (byValue.get(item.value) ?? 0) + 1);
  }
  // Numbers in rising order; any other value after them, as text.
  const values = [...byValue.keys()].sort((a, b) =>
    typeof a === 'number' && typeof b === 'number'
      ? a - b
      : typeof a === 'number'
        ? -1
        : typeof b === 'number'
          ? 1
          : String(a) < String(b)
            ? -1
            : 1,
  );
  const items = values.map((v) => `- ${T(String(v))}: ${count(byValue.get(v)!, 'place', 'places')}`);
  if (noValue > 0) items.push(`- no value (null or undefined): ${count(noValue, 'place', 'places')}`);
  if (notRead > 0) items.push(`- not read: ${count(notRead, 'place', 'places')}`);
  return ['## Inventory', 'Text size limits (maxFontSizeMultiplier), every place the scan read:', items.join('\n')];
}

function staleBlocks(report: Report): string[] {
  if (report.staleConfig.length === 0) return [];
  return ['## Stale configuration', report.staleConfig.map((line) => `- ${T(line)}`).join('\n')];
}

/** The line on the components the team's config file names as text, when it names any. */
function namedComponentsBlocks(report: Report): string[] {
  const named = report.config.textComponents;
  if (named.length === 0) return [];
  const names = named.map((c) => C(c.from === undefined ? c.name : `${c.name} from ${c.from}`)).join(', ');
  return [
    `The team's config file names ${count(named.length, 'component', 'components')} as text: ${names}. The scan takes text props on them as it takes them on Text.`,
  ];
}

/** The count line, also printed by the command: the findings by rank, both confidences counted. */
export function countLine(report: Report): string {
  const n = report.findings.length;
  if (n === 0) return `The scan has no finding from its ${report.scanner.checks.length} checks.`;
  const of = (rank: Rank): number => report.findings.filter((f) => f.rank === rank).length;
  return `${count(n, 'finding', 'findings')}: ${of('high')} high, ${of('medium')} medium, ${of('low')} low.`;
}

/** `when` with its first letter in upper case. */
function capitalised(when: string): string {
  return when.charAt(0).toUpperCase() + when.slice(1);
}

/**
 * The store dates on the first screen. A row is shown when it has a finding
 * or an accepted finding: the team's acceptance does not hide a date.
 */
function dateBlocks(report: Report): string[] {
  const rows = report.storeDates.map((d) => ({ d, findings: rowFindings(report, d), accepted: rowAccepted(report, d) }));
  const shown = rows.filter((r) => r.findings.length > 0 || r.accepted.length > 0);
  if (shown.length === 0) {
    return [`The scan has no finding for the ${report.storeDates.length} store dates in the table "Store dates" below.`];
  }
  const items = shown.map(({ d, findings, accepted }) => {
    const head = `- **${T(capitalised(d.when))}, ${T(d.store)}.** ${T(d.rule)}`;
    if (findings.length === 0) {
      const what = accepted.length === 1 ? '1 finding, accepted by the team' : `${accepted.length} findings, accepted by the team`;
      return `${head} ${what}: ${accepted.map((f) => T(f.title)).join('; ')}.`;
    }
    const more = accepted.length > 0 ? ` ${accepted.length} more accepted by the team.` : '';
    return `${head} ${count(findings.length, 'finding', 'findings')}: ${findings.map((f) => listedTitle(f)).join('; ')}.${more}`;
  });
  const blocks = ['The stores have announced these dates. For each, what the scan found in this app:', items.join('\n')];
  const others = rows.length - shown.length;
  if (others === 1) blocks.push('The other date is in the table "Store dates" below.');
  else if (others > 1) blocks.push(`The other ${others} dates are in the table "Store dates" below.`);
  return blocks;
}

/**
 * What the scan could not check, for the owner's summary: one or two notes are
 * written out, one line each; three or more are counted. A reason that already
 * ends with a full stop gets no second one. Then, when the team's config file
 * left out files, how many.
 */
function notCheckedLines(report: Report): string[] {
  const notes = report.notChecked;
  const lines =
    notes.length > 2
      ? [`${notes.length} things could not be checked; they are listed under "Not checked".`]
      : notes.map((n) => {
          const reason = T(n.reason);
          return `Not checked: ${T(n.what)}: ${reason}${reason.endsWith('.') ? '' : '.'}`;
        });
  const leftOut = report.summary.excluded.filter((x) => x.config).reduce((sum, x) => sum + x.count, 0);
  if (leftOut > 0) {
    lines.push(
      `The team's config file left out ${count(leftOut, 'file', 'files')} from the scan; see "Left out of the scan" under "Not checked".`,
    );
  }
  return lines;
}

/**
 * The summary for the app's owner: the store dates with findings, what was
 * not checked, the counts, the limits sentence and two facts, ending with the
 * maker line. It stands
 * between the scan line and the store dates, so that the first screen of the
 * report can be forwarded as it is.
 */
export function renderOwnerSummary(report: Report): string {
  const counts = [countLine(report)];
  const accepted = report.accepted.length;
  if (accepted === 1) {
    counts.push('1 finding accepted by the team is not counted here; it is listed under "Accepted by the team".');
  } else if (accepted > 1) {
    counts.push(
      `${accepted} findings accepted by the team are not counted here; they are listed under "Accepted by the team".`,
    );
  }
  const highs = markdownOrder(
    report,
    report.findings.filter((f) => f.confidence === 'sure' && f.rank === 'high' && !f.storeDate),
  );
  if (highs.length > 0) {
    const more = highs.length > 5 ? ` and ${highs.length - 5} more` : '';
    counts.push(`High, without a store date: ${highs.slice(0, 5).map((f) => T(f.title)).join(' · ')}${more}.`);
  }
  const facts: string[] = [];
  const byHand = report.findings.filter((f) => f.confidence === 'check-by-hand').length;
  if (byHand === 1) facts.push('1 finding is for a person to check: the scan cannot settle it from the code.');
  else if (byHand > 1) facts.push(`${byHand} findings are for a person to check: the scan cannot settle them from the code.`);
  const upgrades = report.findings.filter((f) => f.upgrade).length;
  if (upgrades > 0) facts.push(`The fix of ${count(upgrades, 'finding', 'findings')} starts with a React Native upgrade.`);
  facts.push(MAKER_LINE);
  const notChecked = notCheckedLines(report);
  return [
    "## For the app's owner",
    ...dateBlocks(report),
    ...(notChecked.length > 0 ? [notChecked.join('\n')] : []),
    counts.join('\n'),
    LIMITS_SENTENCE,
    facts.join('\n'),
  ].join('\n\n');
}

/** The line that says which config file was read, when one was read and parsed. */
function configLine(report: Report): string[] {
  if (report.config.file === null) return [];
  if (report.config.commandLineFile === undefined) return [CONFIG_LINE];
  return [
    `The scan read the config file ${C(report.config.file)}, given on the command line; a ${C('.mobile-modernizer.yml')} in the app was not read.`,
  ];
}

/** The Markdown report: its parts in a fixed order, one empty line between blocks, the limits sentence last. */
export function renderMarkdown(report: Report): string {
  const sure = report.findings.filter((f) => f.confidence === 'sure');
  const byHand = report.findings.filter((f) => f.confidence === 'check-by-hand');
  const blocks = [
    '# Mobile Modernizer scan',
    scanLine(report),
    renderOwnerSummary(report),
    ...storeDateBlocks(report),
    '## For the developer',
    DEVELOPER_PARAGRAPH,
    ...configLine(report),
    ...namedComponentsBlocks(report),
    ...findingList(report, '### Findings', sure),
    ...findingList(report, '### Check by hand', byHand),
    ...(report.accepted.length > 0
      ? ['## Accepted by the team', ...markdownOrder(report, report.accepted).flatMap(acceptedBlocks)]
      : []),
    ...notCheckedBlocks(report),
    ...inventoryBlocks(report),
    ...staleBlocks(report),
    LIMITS_SENTENCE,
  ];
  return blocks.join('\n\n') + '\n';
}
