import { makeFinding } from '../finding.ts';
import { maskNative } from '../model/native-text.ts';
import type { Check, CheckResult, PlistValue, ProjectModel } from '../types.ts';

const ID = 'ios-scene-lifecycle-missing';
const KEY = 'UIApplicationSceneManifest';

function isDict(v: PlistValue | undefined): v is { [key: string]: PlistValue } {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** True when `UISceneConfigurations` names at least one configuration under any session role. */
function hasConfiguration(manifest: PlistValue): boolean {
  if (!isDict(manifest)) return false;
  const configurations = manifest['UISceneConfigurations'];
  if (!isDict(configurations)) return false;
  return Object.values(configurations).some((role) => Array.isArray(role) && role.length > 0);
}

/** The app delegate's scene configuration method, in Objective-C and in Swift. */
const OBJC_METHOD = /\bconfigurationForConnectingSceneSession\s*:/;
const SWIFT_METHOD = /\bconfigurationForConnecting\s+[A-Za-z_][A-Za-z0-9_]*:/;

/**
 * True when a native file of the app implements
 * `application(_:configurationForConnecting:options:)`, the app delegate's
 * scene configuration method: its name followed by a parameter, outside
 * comments and strings. Every native file is searched, also those the
 * config's ignore patterns leave out.
 */
function implementsConfiguration(model: ProjectModel): boolean {
  for (const file of model.ios?.searchedNativeFiles ?? []) {
    try {
      const masked = maskNative(model.readText(file), file.endsWith('.swift'), { strings: true });
      if (OBJC_METHOD.test(masked) || SWIFT_METHOD.test(masked)) return true;
    } catch {
      // A file that cannot be read cannot show the method.
    }
  }
  return false;
}

/**
 * What the app target's Info.plist declares of the UIKit scene life cycle, as
 * this check reads it: `declared` when UIApplicationSceneManifest names a scene
 * configuration; `absent` when there is no UIApplicationSceneManifest;
 * `in-code` when the manifest names none but the app delegate implements the
 * scene configuration method; `no-configuration` when neither gives one. Null
 * when no Info.plist of the app target was read.
 */
export function sceneDeclaration(model: ProjectModel): 'declared' | 'absent' | 'in-code' | 'no-configuration' | null {
  const plist = model.ios?.plist;
  if (!plist || !model.ios?.plistFile) return null;
  const entry = plist.getKey([KEY]);
  if (!entry) return 'absent';
  if (hasConfiguration(entry.value)) return 'declared';
  return implementsConfiguration(model) ? 'in-code' : 'no-configuration';
}

/**
 * The app target's Info.plist does not declare the UIKit scene life cycle. An
 * app built with the iOS 27 SDK must use it, otherwise it does not launch
 * (Apple TN3187, "Migrating to the UIKit scene-based life cycle").
 */
export const iosSceneLifecycleMissing: Check = {
  id: ID,
  run(model): CheckResult {
    const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
    const declaration = sceneDeclaration(model);
    // No app plist: the reader's note says why.
    if (declaration === null || declaration === 'declared' || declaration === 'in-code') return result;
    const plist = model.ios!.plistFile!;
    const fix = `Add UIApplicationSceneManifest with a scene configuration to ${plist} and move React Native's start from the app delegate to a scene delegate; forward URL and user-activity callbacks to RCTLinkingManager. React Native 0.88 has the entry points for this (its release notes of 19 October 2026).`;
    if (declaration === 'absent') {
      result.findings.push(
        makeFinding({
          key: 'scene-manifest:absent',
          check: ID,
          title: 'The app does not declare the scene life cycle',
          rank: 'high',
          confidence: 'sure',
          platform: 'ios',
          wcag: [],
          evidence: [{ file: plist, setting: KEY, value: 'absent' }],
          explanation: `${plist} has no UIApplicationSceneManifest. An app built with the iOS 27 SDK must use the UIKit scene life cycle, otherwise it does not launch (Apple TN3187). From April 2027 uploads to App Store Connect must be built with that SDK.`,
          fix,
          storeDate: 'apple-scene',
        }),
      );
      return result;
    }
    const entry = model.ios!.plist!.getKey([KEY])!;
    result.findings.push(
      makeFinding({
        key: 'scene-manifest:no-configuration',
        check: ID,
        title: 'The scene manifest names no scene configuration',
        rank: 'high',
        confidence: 'check-by-hand',
        platform: 'ios',
        wcag: [],
        evidence: [{ file: plist, line: entry.line, setting: KEY, value: 'no UISceneConfigurations' }],
        explanation: `UIApplicationSceneManifest in ${plist} holds no scene configuration, and no native file of the app implements application(_:configurationForConnecting:options:).`,
        fix,
        storeDate: 'apple-scene',
      }),
    );
    return result;
  },
};
