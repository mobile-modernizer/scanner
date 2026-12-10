import { makeFinding } from '../finding.ts';
import { expoNewArchPlace } from './expo-note.ts';
import { compareVersions, parseVersion, reactNativeVersion } from '../version.ts';
import type { Check, CheckId, CheckResult, Evidence, Platform } from '../types.ts';

const ID: CheckId = 'new-architecture-off';

/**
 * `ENV['RCT_NEW_ARCH_ENABLED'] = '0'` from the first column with nothing after
 * the value: the Podfile switches the New Architecture off for every build.
 */
const PODFILE_ENV_PLAIN = /^ENV\[\s*(['"])RCT_NEW_ARCH_ENABLED\1\s*\]\s*=\s*(['"])0\2\s*$/;
/**
 * `'0'` assigned to the same entry with `=` or `||=` in any other line: an
 * indented line (inside an `if` block), or one with more text after the value
 * (`if …`, `unless …`). Whether it holds depends on a condition the scan
 * cannot read. Anything else assigned (an expression, a variable, `'1'`) is
 * not a place: Expo's Podfile, for one, sets the entry from an expression that
 * reads ios/Podfile.properties.json, which is read on its own.
 */
const PODFILE_ENV_ANY = /\bENV\[\s*(['"])RCT_NEW_ARCH_ENABLED\1\s*\]\s*(?:\|\|)?=\s*(['"])0\2/;
const MAX_LINE_TEXT = 80;

/** A value as shown in a report: at most 80 characters. */
function cutText(text: string): string {
  return text.length > MAX_LINE_TEXT ? text.slice(0, MAX_LINE_TEXT - 1) + '…' : text;
}
/** `:new_arch_enabled => false` or `new_arch_enabled: false`, as passed to `use_react_native!`. */
const PODFILE_OPTION = /(?::new_arch_enabled\s*=>\s*false\b|\bnew_arch_enabled:\s*false\b)/;

/** Ends the explanation of a setting that switches the New Architecture off when no version was read. */
const UPGRADE_SENTENCE =
  'Any upgrade past React Native 0.81 includes moving to the New Architecture; every native library the app uses must support it.';

/**
 * A setting switches the New Architecture off. React Native 0.82 and later run
 * only on the New Architecture and ignore the setting; the release notes of
 * 0.82 (8 October 2025) advise to move to 0.81 first and switch it on there.
 */
export const newArchitectureOff: Check = {
  id: ID,
  run(model): CheckResult {
    const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
    const android: Evidence[] = [];
    const ios: Evidence[] = [];
    const expo: Evidence[] = [];

    // React Native's Gradle plugin takes the New Architecture as on only for the
    // word true in any letter case (Kotlin's toBoolean(), ProjectUtils.kt, read
    // in 0.81), and libraries often compare with the exact text `true`. So
    // `false` in any case is off, `true` is on, and anything else is uncertain.
    const uncertain: Evidence[] = [];
    const props = model.android?.gradleProperties;
    const prop = props?.values['newArchEnabled'];
    if (props && prop) {
      const at = { file: props.file, line: prop.line, setting: 'newArchEnabled', value: cutText(prop.value) };
      if (prop.value.toLowerCase() === 'false') android.push(at);
      else if (prop.value !== 'true') uncertain.push(at);
    }

    // The Podfile's lines come without their comments: a commented line is empty.
    const conditional: Evidence[] = [];
    const podfile = model.ios?.podfile;
    podfile?.lines.forEach((line, i) => {
      const at = { file: podfile.file, line: i + 1 };
      if (PODFILE_ENV_PLAIN.test(line)) ios.push({ ...at, setting: 'RCT_NEW_ARCH_ENABLED', value: '0' });
      else if (PODFILE_ENV_ANY.test(line)) {
        conditional.push({ ...at, setting: 'RCT_NEW_ARCH_ENABLED', value: cutText(line.trim()) });
      } else if (PODFILE_OPTION.test(line)) ios.push({ ...at, setting: 'new_arch_enabled', value: 'false' });
    });

    // An app prebuilt by Expo: `"newArchEnabled": "false"` in ios/Podfile.properties.json
    // switches it off on iOS (docs.expo.dev, "React Native's New Architecture").
    const properties = model.ios?.podfileProperties;
    const property = properties?.values['newArchEnabled'];
    if (properties && property && property.value === 'false') {
      ios.push({ file: properties.file, line: property.line, setting: 'newArchEnabled', value: 'false' });
    }

    // An app with only an Expo config: its static `newArchEnabled`.
    const fromExpo = model.kind === 'expo' ? model.expo?.values.newArchEnabled : undefined;
    if (fromExpo && fromExpo.value === false) {
      expo.push({ file: fromExpo.file, line: fromExpo.line, setting: fromExpo.setting, value: 'false' });
    }

    // An Expo app with its own native folders: the native files are what
    // builds, and the config's static `newArchEnabled: false` is a second place.
    // It changes no platform, rank or confidence.
    const second = expoNewArchPlace(model);

    const plain = [...android, ...ios, ...expo];
    // An Expo config applies to both platforms; otherwise the files say which.
    const platformOf = (evidence: Evidence[]): Platform => {
      if (evidence.some((e) => expo.includes(e))) return 'both';
      const isAndroid = (e: Evidence): boolean => android.includes(e) || uncertain.includes(e);
      const onAndroid = evidence.some(isAndroid);
      const onIos = evidence.some((e) => !isAndroid(e));
      return onAndroid && onIos ? 'both' : onAndroid ? 'android' : 'ios';
    };

    const legacyFix =
      "Upgrade to React Native 0.81 first, switch the New Architecture on there and test, then go on to 0.82 or later (the advice of React Native's 0.82 release notes).";
    const rn = reactNativeVersion(model);
    const numbers = rn ? parseVersion(rn.version) : null;

    if (rn && numbers && compareVersions(numbers, [0, 82, 0]) >= 0) {
      // From 0.82 on the setting is ignored, whatever condition it is under; a
      // value that cannot be judged gives nothing.
      if (plain.length === 0 && conditional.length === 0) return result;
      const evidence = [...android, ...ios, ...conditional, ...expo];
      result.findings.push(
        makeFinding({
          key: 'new-arch-off',
          check: ID,
          platform: platformOf(evidence),
          wcag: [],
          evidence: [...evidence, ...second],
          title: 'A setting that switches the New Architecture off is ignored',
          rank: 'low',
          confidence: 'sure',
          explanation: `React Native ${rn.version} ignores this setting: 0.82 and later run only on the New Architecture.`,
          fix: 'Remove the setting.',
        }),
      );
      return result;
    }

    if (plain.length === 0 && conditional.length === 0) {
      if (uncertain.length === 0) return result;
      // Only a value of newArchEnabled that the scan cannot judge.
      const value = prop!.value === '' ? 'an empty value' : cutText(prop!.value);
      result.findings.push(
        makeFinding({
          key: 'new-arch-off:uncertain',
          check: ID,
          platform: 'android',
          wcag: [],
          evidence: uncertain,
          title: 'newArchEnabled has a value the scan cannot judge',
          rank: 'medium',
          confidence: 'check-by-hand',
          explanation: `android/gradle.properties sets newArchEnabled to ${value}. React Native's Gradle plugin (read in 0.81) takes only the word true, in any letter case, as on, and libraries often compare with the exact text true; so the New Architecture may be off in part or in whole. React Native 0.82 and later run only on the New Architecture.`,
          fix: 'Write newArchEnabled=true or newArchEnabled=false. If the New Architecture is off, upgrade to React Native 0.81 first, switch it on there and test, then go on to 0.82 or later.',
        }),
      );
      return result;
    }

    if (plain.length === 0) {
      // Only lines that hold under a condition the scan cannot read; a value of
      // newArchEnabled that the scan cannot judge is one more place.
      const evidence = [...conditional, ...uncertain];
      result.findings.push(
        makeFinding({
          key: 'new-arch-off:conditional',
          check: ID,
          platform: platformOf(evidence),
          wcag: [],
          evidence: [...evidence, ...second],
          title: 'The New Architecture may be switched off',
          rank: 'medium',
          confidence: 'check-by-hand',
          explanation:
            'ios/Podfile switches the New Architecture off under a condition the scan cannot read. If the condition holds, the app runs on the legacy architecture; React Native 0.82 and later run only on the New Architecture.',
          fix: 'Check whether the condition holds for your builds. If it does, upgrade to React Native 0.81 first, switch the New Architecture on there and test, then go on to 0.82 or later.',
        }),
      );
      return result;
    }

    const evidence = [...plain, ...uncertain];
    const base = {
      key: 'new-arch-off',
      check: ID,
      platform: platformOf(evidence),
      wcag: [] as string[],
      evidence: [...evidence, ...second],
    };
    if (!rn || !numbers) {
      result.findings.push(
        makeFinding({
          ...base,
          title: 'The New Architecture is switched off',
          rank: 'medium',
          confidence: 'check-by-hand',
          explanation:
            `A setting switches the New Architecture off, and the scan cannot read the React Native version. React Native 0.82 and later ignore the setting; earlier versions run on the legacy architecture with it. ${UPGRADE_SENTENCE}`,
          fix: legacyFix,
        }),
      );
    } else {
      result.findings.push(
        makeFinding({
          ...base,
          title: 'The New Architecture is switched off',
          rank: 'medium',
          confidence: 'sure',
          upgrade: true,
          explanation:
            'The app runs on the legacy architecture. React Native 0.82 and later run only on the New Architecture, so any upgrade past 0.81 includes moving to it; every native library the app uses must support it.',
          fix: legacyFix,
        }),
      );
    }
    return result;
  },
};
