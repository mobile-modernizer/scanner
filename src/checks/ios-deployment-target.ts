import { makeFinding } from '../finding.ts';
import type { Check, CheckResult } from '../types.ts';

const ID = 'ios-deployment-target';
const SETTING = 'IPHONEOS_DEPLOYMENT_TARGET';

/** The major number of a version such as `13.4` or `15`; null for anything else. */
function major(value: string): number | null {
  const m = /^(\d+)(?:\.\d+)*$/.exec(value.trim());
  return m ? Number(m[1]) : null;
}

/**
 * The app target's iOS deployment target is below 15. From April 2027 apps
 * uploaded to App Store Connect must target iOS 15 or later
 * (developer.apple.com/app-store/submitting).
 */
export const iosDeploymentTarget: Check = {
  id: ID,
  run(model): CheckResult {
    const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
    const ios = model.ios;
    // Without an app target in a project file, the reader's note says why.
    if (!ios?.project || !ios.target) return result;
    const project = `ios/${ios.project}`;
    const setting = ios.setting(SETTING);
    if (!setting) {
      result.notChecked.push({ what: 'ios deployment target', reason: `${SETTING} is not set in the project file` });
      return result;
    }
    const written = setting.values.join(', ');
    const fix = `Raise ${SETTING} in ${project} and the platform line of the Podfile to 15 or later, and check that every library supports it.`;
    const evidence = [{ file: project, setting: SETTING, value: written }];
    const majors = setting.values.map(major);
    // A value with a build-setting variable, or one that is not a version number, cannot be judged.
    if (!setting.resolved || majors.some((m) => m === null)) {
      result.findings.push(
        makeFinding({
          key: 'deployment-target:unread',
          check: ID,
          title: 'The iOS deployment target could not be read',
          rank: 'high',
          confidence: 'check-by-hand',
          platform: 'ios',
          wcag: [],
          evidence,
          explanation: `${SETTING} is set to ${written}, which the scan cannot resolve.`,
          fix,
          storeDate: 'apple-sdk-27',
        }),
      );
      return result;
    }
    const below = setting.values.filter((_, i) => majors[i]! < 15);
    if (below.length === 0) return result;
    // Some build configurations below 15 and some not: what counts is the
    // configuration that builds the upload, which the project file does not say.
    if (below.length < setting.values.length) {
      result.findings.push(
        makeFinding({
          key: 'deployment-target:differs',
          check: ID,
          title: 'The iOS deployment target differs between build configurations',
          rank: 'high',
          confidence: 'check-by-hand',
          platform: 'ios',
          wcag: [],
          evidence,
          explanation: `${SETTING} is ${written} in different build configurations of ${project}. From April 2027 apps uploaded to App Store Connect must target iOS 15 or later; what counts is the configuration you upload.`,
          fix: `Check which configuration builds the upload. Raise ${SETTING} to 15 or later in every configuration of ${project} and in the platform line of the Podfile, and check that every library supports it.`,
          storeDate: 'apple-sdk-27',
        }),
      );
      return result;
    }
    result.findings.push(
      makeFinding({
        key: 'deployment-target',
        check: ID,
        title: `iOS deployment target ${below.join(', ')} is below 15`,
        rank: 'high',
        confidence: 'sure',
        platform: 'ios',
        wcag: [],
        evidence,
        explanation: 'From April 2027 apps uploaded to App Store Connect must target iOS 15 or later.',
        fix,
        storeDate: 'apple-sdk-27',
      }),
    );
    return result;
  },
};
