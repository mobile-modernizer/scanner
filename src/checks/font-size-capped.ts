import { makeFinding } from '../finding.ts';
import type { Check, CheckId, CheckResult, Evidence, InventoryItem, Rank, Resolved } from '../types.ts';
import {
  collectTextProps,
  defaultGroups,
  defaultsApply,
  defaultValue,
  limitsWhereScalingOff,
  placeValue,
  type TextDefaultPlace,
} from './text-props.ts';
import { count } from '../model/util.ts';

const ID: CheckId = 'font-size-capped';
const PROP = 'maxFontSizeMultiplier';
const WCAG_SENTENCE =
  'WCAG 1.4.4 asks that text can be resized up to 200 percent without loss of content or functionality.';

/** The inventory's value of a place: a number, null for `null`/`undefined`, or null and unresolved for anything else. */
function inventoryValue(v: Resolved): { value: number | null; resolved: boolean } {
  if (v.kind === 'value' && typeof v.value === 'number') return { value: v.value, resolved: true };
  if (v.kind === 'value' && v.value === null) return { value: null, resolved: true };
  return { value: null, resolved: false };
}

/**
 * What a value means. `maxFontSizeMultiplier` is the largest scale a font can
 * reach: `null` or `undefined` inherits, `0` means no maximum, 1 or more sets
 * the maximum (reactnative.dev, "Text"). A maximum below 2 keeps text from
 * growing to 200 percent; a value between 0 and 1 has no documented meaning.
 */
function judge(v: Resolved): { kind: 'cap'; v: number } | { kind: 'none' } | { kind: 'unread' } {
  if (v.kind === 'value' && v.value === null) return { kind: 'none' };
  if (v.kind !== 'value' || typeof v.value !== 'number') return { kind: 'unread' };
  const n = v.value;
  if (n === 0 || n >= 2) return { kind: 'none' };
  if (n >= 1) return { kind: 'cap', v: n };
  return { kind: 'unread' };
}

/** The evidence value of a place whose number has no documented meaning. */
const UNDOCUMENTED = "a value React Native's documentation gives no meaning for";

/**
 * True when `source` is a numeric literal, with a unary minus where written,
 * whose number is below 1 and not 0: such a value has no documented meaning.
 * `Infinity`, `NaN`, strings and other expressions are not literals here.
 */
function undocumentedLiteral(source: string): boolean {
  if (!/^-?\s*(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(source)) return false;
  const n = Number(source.replace(/\s/g, ''));
  return n < 1 && n !== 0;
}

/** What a limit does to text: a limit of 1 keeps text at its size. */
function growth(v: number): string {
  return v === 1 ? 'does not grow' : `grows to at most ${String(v)} times its size`;
}

/** `<v> (<k> place(s))` for each distinct value, in rising order, joined with `, `. */
function valueList(caps: { v: number }[]): string {
  const counts = new Map<number, number>();
  for (const { v } of caps) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts]
    .sort(([a], [b]) => a - b)
    .map(([v, k]) => `${String(v)} (${count(k, 'place', 'places')})`)
    .join(', ');
}

/** High below 1.5, medium from 1.5 to below 2. */
function rankOf(v: number): Rank {
  return v < 1.5 ? 'high' : 'medium';
}

/**
 * Check 6: text size limits below 2 set with `maxFontSizeMultiplier`, on a
 * text element or as a global default. Every place is listed in the
 * inventory, whatever its value and component.
 */
export const fontSizeCapped: Check = {
  id: ID,
  run(model): CheckResult {
    const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
    const { places: all, defaults: allDefaults } = collectTextProps(model);
    const caps: { v: number; evidence: Evidence }[] = [];
    const byHand: Evidence[] = [];
    const inventory: InventoryItem[] = [];
    // A limit on an element whose text scaling is surely off does nothing:
    // it is in the inventory and named by the scaling finding, in no finding here.
    const scalingOff = new Set(limitsWhereScalingOff(all).values());

    for (const place of all) {
      if (place.prop !== PROP) continue;
      inventory.push({ check: ID, file: place.file, line: place.line, ...inventoryValue(place.value) });
      if (scalingOff.has(place)) continue;
      const at = { file: place.file, line: place.line, setting: PROP };
      const j = judge(place.value);
      if (j.kind === 'none') continue;
      if (j.kind === 'unread' && undocumentedLiteral(place.source)) byHand.push({ ...at, value: `${place.source}, ${UNDOCUMENTED}` });
      else if (j.kind === 'unread') byHand.push({ ...at, value: placeValue(place, place.source, false) });
      else if (!place.known || place.beforeSpread) byHand.push({ ...at, value: placeValue(place, String(j.v), !place.known) });
      else caps.push({ v: j.v, evidence: { ...at, value: placeValue(place, String(j.v), false) } });
    }

    for (const d of allDefaults) {
      if (d.prop === PROP) inventory.push({ check: ID, file: d.file, line: d.line, ...inventoryValue(d.value) });
    }
    // Global defaults of one component whose values differ give no finding of
    // their own: each that would make one is a check-by-hand place.
    const capped = new Map<TextDefaultPlace['component'], { v: number; list: TextDefaultPlace[] }>();
    for (const { component, list, differ } of defaultGroups(allDefaults, PROP)) {
      for (const d of list) {
        const j = judge(d.value);
        if (j.kind === 'none') continue;
        if (j.kind === 'unread' || differ) {
          byHand.push({ file: d.file, line: d.line, setting: PROP, value: defaultValue(d, list.length, differ) });
          continue;
        }
        // One finding per component; its values are all equal.
        const entry = capped.get(component) ?? { v: j.v, list: [] };
        entry.list.push(d);
        capped.set(component, entry);
      }
    }

    const base = { check: ID, platform: 'both' as const, wcag: ['1.4.4'] };
    // The sure places make at most two findings, one per rank; the evidence
    // is ordered by value, then file, then line.
    caps.sort(
      (a, b) =>
        a.v - b.v ||
        (a.evidence.file < b.evidence.file ? -1 : a.evidence.file > b.evidence.file ? 1 : 0) ||
        (a.evidence.line ?? 0) - (b.evidence.line ?? 0),
    );
    const capFix =
      'Raise the limit to 2 or more, or remove it, at these places, and make the layout hold larger text. If a lower limit is needed at a place, record the reason in .mobile-modernizer.yml.';
    const below = caps.filter((c) => rankOf(c.v) === 'high');
    if (below.length > 0) {
      const one = below.some((c) => c.v === 1) ? ' Where it is 1, text does not grow at all.' : '';
      result.findings.push(
        makeFinding({
          ...base,
          key: 'cap:below-1.5',
          title: 'Text size capped below 1.5×',
          rank: 'high',
          confidence: 'sure',
          evidence: below.map((c) => c.evidence),
          explanation: `maxFontSizeMultiplier is below 1.5 at ${count(below.length, 'place', 'places')}: ${valueList(below)}. Text there grows to at most that many times its size, whatever text size the user chooses.${one} ${WCAG_SENTENCE}`,
          fix: capFix,
        }),
      );
    }
    const upTo2 = caps.filter((c) => rankOf(c.v) === 'medium');
    if (upTo2.length > 0) {
      result.findings.push(
        makeFinding({
          ...base,
          key: 'cap:1.5-to-2',
          title: 'Text size capped below 2×',
          rank: 'medium',
          confidence: 'sure',
          evidence: upTo2.map((c) => c.evidence),
          explanation: `maxFontSizeMultiplier is 1.5 or more and below 2 at ${count(upTo2.length, 'place', 'places')}: ${valueList(upTo2)}. Text there grows to at most that many times its size, whatever text size the user chooses. ${WCAG_SENTENCE}`,
          fix: capFix,
        }),
      );
    }

    const apply = defaultsApply(model);
    for (const [component, { v, list }] of capped) {
      const text = String(v);
      const file = list[0]!.file;
      const evidence = list.map((d) => ({
        file: d.file,
        line: d.line,
        setting: `${component}.defaultProps.${PROP}`,
        value: d.value.kind === 'value' ? String(d.value.value) : d.source,
      }));
      const common = { ...base, key: `default:${component}`, rank: rankOf(v), evidence };
      result.findings.push(
        apply.sure
          ? makeFinding({
              ...common,
              title: `Text size capped at ${text}× for the whole app`,
              confidence: 'sure',
              explanation: `${component}.defaultProps.maxFontSizeMultiplier is set to ${text} in ${file}. With ${apply.react} this is the default for every ${component} of the app that sets no limit of its own, so text ${growth(v)}. ${WCAG_SENTENCE}`,
              fix: 'Raise the default to 2 or more, or remove the line, and make the layout hold larger text.',
            })
          : makeFinding({
              ...common,
              title: `A global text size limit of ${text}× that may not apply`,
              confidence: 'check-by-hand',
              explanation: `${component}.defaultProps.maxFontSizeMultiplier is set to ${text} in ${file}. React 19 removed defaultProps for function components, so with ${apply.react} the scan cannot tell whether this line still takes effect. If it does, text in the whole app ${growth(v)}.`,
              fix:
                v === 1
                  ? 'Check on a device whether text grows with the largest system text size, then raise the default to 2 or more or remove the line.'
                  : `Check on a device whether text grows past ${text} times its size with the largest system text size, then raise the default to 2 or more or remove the line.`,
            }),
      );
    }

    if (byHand.length > 0) {
      result.findings.push(
        makeFinding({
          ...base,
          key: 'cap:unread',
          title: 'Text size limits the scan cannot judge',
          rank: 'medium',
          confidence: 'check-by-hand',
          evidence: byHand,
          explanation: `The scan cannot judge the text size limit at ${count(byHand.length, 'place', 'places')}. Each place names its reason: a value the scan cannot read, a component it does not know as text, a spread written after the attribute, global defaults that differ, or a value React Native's documentation gives no meaning for. A maxFontSizeMultiplier below 2 keeps text from growing to 200 percent.`,
          fix: 'Check each place. Raise limits below 2 or remove them, or record the reason in .mobile-modernizer.yml.',
        }),
      );
    }
    result.inventory = inventory;
    return result;
  },
};
