import { makeFinding } from '../finding.ts';
import { expoOrientationPlace } from './expo-note.ts';
import { iosDeviceFamilies } from '../model/ios.ts';
import { maskNative } from '../model/native-text.ts';
import type { Check, CheckResult, Evidence, Finding, ProjectModel } from '../types.ts';

const ID = 'ios-orientation-locked';
const IPHONE_KEY = 'UISupportedInterfaceOrientations';
const IPAD_KEY = 'UISupportedInterfaceOrientations~ipad';

const PORTRAIT = new Set(['UIInterfaceOrientationPortrait', 'UIInterfaceOrientationPortraitUpsideDown']);
const LANDSCAPE = new Set(['UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight']);

// WCAG 1.3.4 "Orientation" allows a lock only where one orientation is essential.
const WCAG_SENTENCE =
  'WCAG 1.3.4 allows restricting orientation only where one orientation is essential; only your team can judge that.';
// iPhone Duo keeps a portrait or landscape lock on its outer display; on the
// inner display an app built with the iOS 27 SDK gets a wide window and turns
// with the device (Apple's "A Summary of the iPhone Duo Group Lab", developer
// forums thread 847644; a test on the iPhone Duo simulator, iOS 27.2).
const IPHONE_EXPLANATION =
  WCAG_SENTENCE +
  ' On iPhone Duo this lock holds on the outer display only: on the inner display an app built with the iOS 27 SDK gets a wide window and turns with the device, so the screens have to work in the other orientations.';

/** `portrait` or `landscape` when every value of the list is of that kind; null otherwise. */
function lockedTo(list: unknown): 'portrait' | 'landscape' | null {
  if (!Array.isArray(list) || list.length === 0 || !list.every((v) => typeof v === 'string')) return null;
  if (list.every((v) => PORTRAIT.has(v))) return 'portrait';
  if (list.every((v) => LANDSCAPE.has(v))) return 'landscape';
  return null;
}

/** The app delegate's orientations method, in Objective-C and in Swift. */
const OBJC_METHOD = /\bsupportedInterfaceOrientationsForWindow\b/;
const SWIFT_METHOD = /\bsupportedInterfaceOrientationsFor\s+[A-Za-z_][A-Za-z0-9_]*\s*:/;
const METHOD = 'application(_:supportedInterfaceOrientationsFor:)';
/** How many native files that implement the method, and how many unreadable files, are named as evidence. */
const MAX_METHOD_FILES = 3;

/**
 * The native files of the app that implement the app delegate's
 * `application(_:supportedInterfaceOrientationsFor:)`, with the line of the
 * method's name; read with comments and strings masked. When the delegate
 * implements it, UIKit takes the app's orientations from the method, and the
 * plist's list is only the default (developer.apple.com, UIApplicationDelegate).
 * Every native file is searched, also those the config's ignore patterns
 * leave out; `unreadable` lists the files that could not be read.
 */
function orientationMethods(model: ProjectModel): { methods: Evidence[]; unreadable: string[] } {
  const methods: Evidence[] = [];
  const unreadable: string[] = [];
  for (const file of model.ios?.searchedNativeFiles ?? []) {
    let masked: string;
    try {
      masked = maskNative(model.readText(file), file.endsWith('.swift'), { strings: true });
    } catch {
      // A file that cannot be read may implement the method.
      unreadable.push(file);
      continue;
    }
    const m = OBJC_METHOD.exec(masked) ?? SWIFT_METHOD.exec(masked);
    if (!m) continue;
    methods.push({ file, line: masked.slice(0, m.index).split('\n').length, setting: METHOD });
  }
  return { methods, unreadable };
}

/** The first unreadable file, and how many more there are: `<file>` or `<file> and <k> more file(s)`. */
function unreadableText(unreadable: string[]): string {
  const more = unreadable.length - 1;
  if (more === 0) return unreadable[0]!;
  return `${unreadable[0]} and ${more} more ${more === 1 ? 'file' : 'files'}`;
}

function nativeFindings(model: ProjectModel): Finding[] {
  const ios = model.ios;
  if (!ios?.plist || !ios.plistFile) return [];
  const file = ios.plistFile;
  const families = iosDeviceFamilies(ios);
  const findings: Finding[] = [];
  const { methods, unreadable } = orientationMethods(model);
  const notRead: Evidence[] = unreadable.slice(0, MAX_METHOD_FILES).map((f) => ({ file: f, setting: 'not read' }));

  const report = (device: 'iPhone' | 'iPad', key: string, suffix: string): void => {
    const entry = ios.plist!.getKey([key]);
    if (!entry) return;
    const locked = lockedTo(entry.value);
    if (!locked) return;
    const evidence: Evidence = {
      file,
      line: entry.line,
      setting: key,
      value: (entry.value as string[]).join(', ') + suffix,
    };
    if (methods.length > 0) {
      findings.push(
        makeFinding({
          key: `${device}:${key}`,
          check: ID,
          title: `${device} may be limited to ${locked}`,
          rank: 'high',
          confidence: 'check-by-hand',
          platform: 'ios',
          wcag: ['1.3.4'],
          evidence: [evidence, ...methods.slice(0, MAX_METHOD_FILES), ...notRead, ...expoOrientationPlace(model, locked)],
          explanation: `${file} lists only ${locked} orientations for ${device}, and ${methods[0]!.file} implements ${METHOD}. While the app runs, UIKit takes the app's orientations from that method, not from the list. ${WCAG_SENTENCE}`,
          fix:
            'Read what the method returns. If it limits the app to one orientation and that is not essential, support both orientations; if it is essential, record the reason in .mobile-modernizer.yml.',
        }),
      );
      return;
    }
    if (unreadable.length > 0) {
      // No file that could be read implements the method, and one that could
      // not be read may: the list may not be what the app uses.
      findings.push(
        makeFinding({
          key: `${device}:${key}`,
          check: ID,
          title: `${device} may be limited to ${locked}`,
          rank: 'high',
          confidence: 'check-by-hand',
          platform: 'ios',
          wcag: ['1.3.4'],
          evidence: [evidence, ...notRead, ...expoOrientationPlace(model, locked)],
          explanation: `${file} lists only ${locked} orientations for ${device}, and the scan could not read ${unreadableText(unreadable)}, which may implement ${METHOD}. While the app runs, UIKit takes the app's orientations from that method when the app implements it. ${WCAG_SENTENCE}`,
          fix:
            `Check whether ${unreadable[0]} implements the method and what it returns. If the app is limited to one orientation and that is not essential, support both orientations; if it is essential, record the reason in .mobile-modernizer.yml.`,
        }),
      );
      return;
    }
    findings.push(
      makeFinding({
        key: `${device}:${key}`,
        check: ID,
        title: `${device} is limited to ${locked}`,
        rank: 'high',
        confidence: 'sure',
        platform: 'ios',
        wcag: ['1.3.4'],
        evidence: [evidence, ...expoOrientationPlace(model, locked)],
        explanation: device === 'iPhone' ? IPHONE_EXPLANATION : WCAG_SENTENCE,
        fix: `Add the other orientations to ${key} in ${file} and make the screens work in them, or record in .mobile-modernizer.yml why one orientation is essential.`,
      }),
    );
  };

  if (families === null || families.includes('iphone')) report('iPhone', IPHONE_KEY, '');
  if (families === null || families.includes('ipad')) {
    if (ios.plist.getKey([IPAD_KEY])) report('iPad', IPAD_KEY, '');
    // Without a ~ipad list, the base list applies to iPad too. When the device
    // families are unknown, the app may not run on iPad at all: no finding.
    else if (families !== null) report('iPad', IPHONE_KEY, ' (applies to iPad: no ~ipad list)');
  }
  return findings;
}

/** An app with only an Expo config: the `orientation` key covers both platforms. */
function expoResult(model: ProjectModel): CheckResult {
  const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
  const expo = model.expo;
  if (!expo) return result;
  if (expo.dynamic) {
    result.notChecked.push({
      what: expo.file,
      reason:
        'dynamic Expo config: orientation not read' +
        (expo.plugins.length > 0 ? `; plugins: ${expo.plugins.join(', ')}` : ''),
    });
    return result;
  }
  const unresolved = expo.unresolved.find((u) => u.key === 'orientation');
  if (unresolved) {
    result.notChecked.push({ what: expo.file, reason: `orientation is set in code: ${unresolved.expr}` });
    return result;
  }
  const orientation = expo.values.orientation;
  if (orientation && (orientation.value === 'portrait' || orientation.value === 'landscape')) {
    result.findings.push(
      makeFinding({
        key: `expo:${orientation.setting}`,
        check: ID,
        title: `The app is limited to ${orientation.value}`,
        rank: 'high',
        confidence: 'sure',
        platform: 'both',
        wcag: ['1.3.4'],
        evidence: [
          { file: orientation.file, line: orientation.line, setting: orientation.setting, value: orientation.value },
        ],
        explanation: IPHONE_EXPLANATION,
        fix: `Set orientation to "default" in ${orientation.file} and make the screens work in both orientations, or record in .mobile-modernizer.yml why one orientation is essential.`,
      }),
    );
  }
  return result;
}

/**
 * Check 1: the app target's Info.plist (or, for an app with only an Expo
 * config, the config's `orientation`) limits iPhone or iPad to one orientation.
 * A missing key is not a finding: iOS defaults apply. When a native file
 * implements the app delegate's orientations method, the method decides, and
 * a locked list is check by hand; so it is when a native file that may
 * implement the method cannot be read.
 */
export const iosOrientationLocked: Check = {
  id: ID,
  run(model) {
    // Where native folders exist, they are the evidence; the Expo config is
    // then only a second place, when it holds the same lock.
    if (model.kind === 'expo') return expoResult(model);
    return { findings: nativeFindings(model), notChecked: [], inventory: [] };
  },
};
