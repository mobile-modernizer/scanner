import data from '../../data/react-native-16kb.json' with { type: 'json' };
import { makeFinding } from '../finding.ts';
import { compareVersions, parseVersion, reactNativeVersion, type VersionNumbers } from '../version.ts';
import type { Check, CheckId, CheckResult, Evidence } from '../types.ts';

const ID: CheckId = 'android-16kb-react-native';

/**
 * data/react-native-16kb.json: for the newest release of each series, whether
 * every arm64-v8a and x86_64 .so file of React Native's published Android
 * packages has load segments aligned for 16 KB pages. `firstAligned` is the
 * first aligned release; versions before the series of `oldestRead` were not read.
 */
const FIRST_ALIGNED: VersionNumbers = parseVersion(data.firstAligned)!;
const OLDEST_READ = parseVersion(data.oldestRead)!;
const OLDEST_SERIES: VersionNumbers = [OLDEST_READ[0], OLDEST_READ[1], 0];

const ALIGNED_FROM =
  "React Native's published Android libraries are aligned for 16 KB memory pages from 0.77.0 on.";
const FIX = 'Upgrade React Native to 0.77.0 or later, rebuild the release, and check the built file.';

/**
 * React Native's own Android libraries are not aligned for 16 KB memory
 * pages at the app's version. Google Play asks app updates to support 16 KB
 * pages from 1 February 2027 (developer.android.com/guide/practices/page-sizes).
 */
export const android16kbReactNative: Check = {
  id: ID,
  run(model): CheckResult {
    const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
    if (!model.platforms.includes('android')) return result;
    const rn = reactNativeVersion(model);
    const numbers = rn ? parseVersion(rn.version) : null;

    if (!rn || !numbers) {
      // A range only, a pre-release, or no version at all: never "aligned" and never "not aligned".
      const evidence: Evidence = rn
        ? { file: rn.file, setting: 'react-native', value: rn.version }
        : { file: 'package.json', setting: 'react-native', value: model.lock?.declared.get('react-native') ?? 'unknown' };
      result.findings.push(
        makeFinding({
          key: '16kb-react-native:unread',
          check: ID,
          title: 'The React Native version could not be read for the 16 KB check',
          rank: 'high',
          confidence: 'check-by-hand',
          platform: 'android',
          wcag: [],
          evidence: [evidence],
          explanation: `${ALIGNED_FROM} The scan could not read which version this app uses.`,
          fix: 'Find the installed React Native version; below 0.77.0, upgrade, rebuild the release, and check the built file.',
          storeDate: 'play-16kb',
        }),
      );
      return result;
    }

    if (compareVersions(numbers, FIRST_ALIGNED) >= 0) return result;
    const evidence: Evidence[] = [{ file: rn.file, setting: 'react-native', value: rn.version }];
    if (compareVersions(numbers, OLDEST_SERIES) < 0) {
      result.findings.push(
        makeFinding({
          key: '16kb-react-native:older',
          check: ID,
          title: `React Native ${rn.version} is older than the first release aligned for 16 KB pages`,
          rank: 'high',
          confidence: 'check-by-hand',
          platform: 'android',
          wcag: [],
          evidence,
          explanation: `${ALIGNED_FROM} Versions before 0.71 were not read; they are older than the first aligned release.`,
          fix: FIX,
          storeDate: 'play-16kb',
        }),
      );
      return result;
    }
    result.findings.push(
      makeFinding({
        key: '16kb-react-native',
        check: ID,
        title: `React Native ${rn.version}: its Android libraries are not aligned for 16 KB pages`,
        rank: 'high',
        confidence: 'sure',
        upgrade: true,
        platform: 'android',
        wcag: [],
        evidence,
        explanation: `${ALIGNED_FROM} The newest release of every earlier series (0.71 to 0.76) has 4 KB load segments in all of its 64-bit .so files (read from the files on Maven Central on 8 December 2026).`,
        fix: FIX,
        storeDate: 'play-16kb',
      }),
    );
    return result;
  },
};
