import { makeFinding } from '../finding.ts';
import type { Check, CheckId, CheckResult, Evidence } from '../types.ts';
import {
  collectTextProps,
  defaultGroups,
  defaultsApply,
  defaultValue,
  limitsWhereScalingOff,
  placeValue,
  scalingSurelyOff,
  type TextDefaultPlace,
} from './text-props.ts';
import { count } from '../model/util.ts';

const ID: CheckId = 'font-scaling-off';
const PROP = 'allowFontScaling';
const WCAG_SENTENCE =
  'WCAG 1.4.4 asks that text can be resized up to 200 percent without loss of content or functionality.';

/**
 * Check 5: text scaling switched off with `allowFontScaling={false}` (its
 * default is true: fonts scale to respect the system's text size setting,
 * reactnative.dev, "Text"), on a text element or as a global default.
 */
export const fontScalingOff: Check = {
  id: ID,
  run(model): CheckResult {
    const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
    const { places: all, defaults: allDefaults } = collectTextProps(model);
    const sure: Evidence[] = [];
    const byHand: Evidence[] = [];
    // A limit on the same element does nothing while scaling is off; the place says so.
    const limits = limitsWhereScalingOff(all);

    for (const place of all) {
      if (place.prop !== PROP) continue;
      const at = { file: place.file, line: place.line, setting: PROP };
      const v = place.value;
      if (v.kind === 'value' && (v.value === true || v.value === null)) continue;
      if (scalingSurelyOff(place)) {
        const limit = limits.get(place.element);
        sure.push({
          ...at,
          value: limit ? `false, with maxFontSizeMultiplier ${limit.source}` : placeValue(place, 'false', false),
        });
        continue;
      }
      if (v.kind === 'value' && v.value === false) {
        byHand.push({ ...at, value: placeValue(place, 'false', !place.known) });
        continue;
      }
      // A value the resolver cannot read, or one that is not a boolean.
      byHand.push({ ...at, value: placeValue(place, place.source, false) });
    }

    // Global defaults of one component whose values differ give no finding of
    // their own: each that would make one is a check-by-hand place.
    const off = new Map<TextDefaultPlace['component'], TextDefaultPlace[]>();
    for (const { component, list, differ } of defaultGroups(allDefaults, PROP)) {
      for (const d of list) {
        const v = d.value;
        if (v.kind === 'value' && (v.value === true || v.value === null)) continue;
        if (v.kind === 'value' && v.value === false && !differ) off.set(component, [...(off.get(component) ?? []), d]);
        else byHand.push({ file: d.file, line: d.line, setting: PROP, value: defaultValue(d, list.length, differ) });
      }
    }

    const base = { check: ID, rank: 'high' as const, platform: 'both' as const, wcag: ['1.4.4'] };
    if (sure.length > 0) {
      result.findings.push(
        makeFinding({
          ...base,
          key: 'allow-font-scaling:false',
          title: 'Text scaling is switched off',
          confidence: 'sure',
          evidence: sure,
          explanation: `allowFontScaling is false at ${count(sure.length, 'place', 'places')}. Text there keeps its size when the user chooses a larger text size in the system settings. ${WCAG_SENTENCE}`,
          fix: 'Remove allowFontScaling={false} at these places and make the layout hold larger text. If text at a place must not grow, record the reason in .mobile-modernizer.yml.',
        }),
      );
    }

    const apply = defaultsApply(model);
    for (const [component, list] of off) {
      const file = list[0]!.file;
      const evidence = list.map((d) => ({
        file: d.file,
        line: d.line,
        setting: `${component}.defaultProps.${PROP}`,
        value: 'false',
      }));
      result.findings.push(
        apply.sure
          ? makeFinding({
              ...base,
              key: `default:${component}`,
              title: 'Text scaling is switched off for the whole app',
              confidence: 'sure',
              evidence,
              explanation: `${component}.defaultProps.allowFontScaling is set to false in ${file}. With ${apply.react} this is the default for every ${component} of the app, so text keeps its size when the user chooses a larger text size. ${WCAG_SENTENCE}`,
              fix: 'Remove the line and make the layout hold larger text.',
            })
          : makeFinding({
              ...base,
              key: `default:${component}`,
              title: 'A global default switches text scaling off, and it may not apply',
              confidence: 'check-by-hand',
              evidence,
              explanation: `${component}.defaultProps.allowFontScaling is set to false in ${file}. React 19 removed defaultProps for function components, so with ${apply.react} the scan cannot tell whether this line still takes effect. If it does, text in the whole app keeps its size when the user chooses a larger text size.`,
              fix: "Check on a device whether text follows the system's text size, then remove the line and make the layout hold larger text.",
            }),
      );
    }

    if (byHand.length > 0) {
      result.findings.push(
        makeFinding({
          ...base,
          key: 'allow-font-scaling:unread',
          title: 'Text scaling may be switched off',
          confidence: 'check-by-hand',
          evidence: byHand,
          explanation: `The scan cannot tell whether text scaling is switched off at ${count(byHand.length, 'place', 'places')}. Each place names its reason: a value the scan cannot read, a component it does not know as text, a spread written after the attribute, or global defaults that differ. Where allowFontScaling is false, text keeps its size when the user chooses a larger text size.`,
          fix: 'Check each place. Where text scaling is switched off, remove allowFontScaling={false} and make the layout hold larger text.',
        }),
      );
    }
    return result;
  },
};
