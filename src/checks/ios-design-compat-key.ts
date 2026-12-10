import { makeFinding } from '../finding.ts';
import type { Check, CheckResult, PlistValue, ProjectModel } from '../types.ts';

const ID = 'ios-design-compat-key';
const KEY = 'UIDesignRequiresCompatibility';

/**
 * `UIDesignRequiresCompatibility` in the app target's Info.plist, as this
 * check reads it: its entry, or null when the key is absent. Undefined when
 * no Info.plist of the app target was read.
 */
export function designKeyEntry(model: ProjectModel): { value: PlistValue; line: number } | null | undefined {
  const plist = model.ios?.plist;
  if (!plist || !model.ios?.plistFile) return undefined;
  return plist.getKey([KEY]) ?? null;
}

/**
 * `UIDesignRequiresCompatibility` is true in the app target's Info.plist. In an
 * app built with the iOS 27 SDK the system ignores the key (Apple's
 * documentation of the key, as quoted by Apple staff in the developer forums).
 */
export const iosDesignCompatKey: Check = {
  id: ID,
  run(model): CheckResult {
    const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
    const entry = designKeyEntry(model);
    if (!entry || entry.value !== true) return result;
    const plist = model.ios!.plistFile!;
    result.findings.push(
      makeFinding({
        key: 'design-key',
        check: ID,
        title: 'The Liquid Glass opt-out key is set',
        rank: 'medium',
        confidence: 'sure',
        platform: 'ios',
        wcag: [],
        evidence: [{ file: plist, line: entry.line, setting: KEY, value: 'true' }],
        explanation: `UIDesignRequiresCompatibility is true in ${plist}. In an app built with the iOS 27 SDK the system ignores this key, and the app shows the new design.`,
        fix: `Build with Xcode 27, look at every screen with the new design, then remove the key from ${plist}.`,
        storeDate: 'apple-design-key',
      }),
    );
    return result;
  },
};
