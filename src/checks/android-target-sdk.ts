import { makeFinding } from '../finding.ts';
import type { Check, CheckResult } from '../types.ts';

const ID = 'android-target-sdk';

/**
 * The app's target SDK is below 36. Since 31 August 2026 new apps and app
 * updates on Google Play must target API level 36 or higher (Play Console
 * Help, "Target API level requirements"). At 36 or higher there is no
 * finding: the store-dates table shows what the app targets.
 */
export const androidTargetSdk: Check = {
  id: ID,
  run(model): CheckResult {
    const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
    const sdk = model.android?.targetSdk;
    if (!sdk) return result;
    const evidence = sdk.evidence;
    const fix = `Raise the target SDK in ${evidence.file} to 36 or higher and test the behaviour changes of each Android version in between.`;
    if (sdk.resolved && sdk.value !== null) {
      if (sdk.value >= 36) return result;
      result.findings.push(
        makeFinding({
          key: 'target-sdk',
          check: ID,
          title: `Target SDK ${sdk.value} is below 36`,
          rank: 'high',
          confidence: 'sure',
          platform: 'android',
          wcag: [],
          evidence: [evidence],
          explanation:
            'Since 31 August 2026 new apps and app updates on Google Play must target API level 36 or higher (Wear OS, TV, Automotive and XR apps have other levels).',
          fix,
          storeDate: 'play-target-36',
        }),
      );
      return result;
    }
    // Lines that give different values: which one holds depends on the build variant.
    if (sdk.lines) {
      if (sdk.lines.every((l) => l.value !== null && l.value >= 36)) return result;
      const values = sdk.lines.map((l) => l.evidence.value).join(', ');
      result.findings.push(
        makeFinding({
          key: 'target-sdk:differs',
          check: ID,
          title: 'The target SDK differs inside the build file',
          rank: 'high',
          confidence: 'check-by-hand',
          platform: 'android',
          wcag: [],
          evidence: sdk.lines.map((l) => l.evidence),
          explanation: `${evidence.file} sets the target SDK in ${sdk.lines.length} places with different values (${values}); which one holds depends on the build variant. Since 31 August 2026 new apps and app updates on Google Play must target API level 36 or higher (Wear OS, TV, Automotive and XR apps have other levels).`,
          fix,
          storeDate: 'play-target-36',
        }),
      );
      return result;
    }
    // No target SDK line was found: there is no expression to show.
    if (evidence.value === undefined) {
      result.notChecked.push({ what: 'android target sdk', reason: `the target SDK was not found in ${evidence.file}` });
      return result;
    }
    result.findings.push(
      makeFinding({
        key: 'target-sdk:unread',
        check: ID,
        title: 'The target SDK could not be read',
        rank: 'high',
        confidence: 'check-by-hand',
        platform: 'android',
        wcag: [],
        evidence: [evidence],
        explanation: `The target SDK is set to ${evidence.value}, which the scan cannot resolve.`,
        fix,
        storeDate: 'play-target-36',
      }),
    );
    return result;
  },
};
