import releases from '../../data/react-native-releases.json' with { type: 'json' };
import { makeFinding } from '../finding.ts';
import { compareVersions, parseVersion, reactNativeVersion, type VersionNumbers } from '../version.ts';
import type { Check, CheckId, CheckResult, Evidence } from '../types.ts';

const ID: CheckId = 'react-native-version';

/** The scanner's own table of React Native releases, with the time it was made. */
export interface ReleaseTable {
  generatedAt: string;
  releases: { version: string; date?: string }[];
}

/** A series: major and minor. */
type Series = [number, number];

function seriesName(s: Series): string {
  return `${s[0]}.${s[1]}`;
}

function compareSeries(a: Series, b: Series): number {
  return compareVersions([a[0], a[1], 0], [b[0], b[1], 0]);
}

/** The distinct series of the table's versions that `parseVersion` accepts, newest first. */
function tableSeries(table: ReleaseTable): Series[] {
  const seen = new Map<string, Series>();
  for (const r of table.releases) {
    const v = parseVersion(r.version);
    if (v) seen.set(`${v[0]}.${v[1]}`, [v[0], v[1]]);
  }
  return [...seen.values()].sort((a, b) => compareSeries(b, a));
}

/**
 * How many minor releases `app` is behind `newest`: the difference of the
 * minor numbers in the same major; across majors, the number of the table's
 * series newer than the app's.
 */
function behind(app: VersionNumbers, newest: Series, all: Series[]): number {
  if (app[0] === newest[0]) return newest[1] - app[1];
  return all.filter((s) => compareSeries(s, [app[0], app[1]]) > 0).length;
}

/**
 * Check 8: how far the app's React Native version is behind the newest series
 * of the scanner's release table. React Native maintains its latest three
 * minor series; for a version in the unsupported stage no new releases are to
 * be expected, except for very important regressions (reactnative.dev,
 * "Releases Overview"). The table ships with the scanner; the scan makes no
 * network call.
 */
export function reactNativeVersionCheck(table: ReleaseTable): Check {
  return {
    id: ID,
    run(model): CheckResult {
      const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
      const series = tableSeries(table);
      if (series.length < 3) {
        result.notChecked.push({ what: 'react native version', reason: 'the release table holds fewer than three minor series' });
        return result;
      }
      const [a, b, c] = series.map(seriesName) as [string, string, string];
      const newest = series[0]!;
      const oldestMaintained = series[2]!;
      const date = table.generatedAt.slice(0, 10);
      const maintained = `React Native maintains its latest three minor series: ${a}, ${b} and ${c} as of ${date}.`;
      const base = { check: ID, platform: 'both' as const, wcag: [] as string[] };

      const rn = reactNativeVersion(model);
      const numbers = rn ? parseVersion(rn.version) : null;
      if (!rn || !numbers) {
        // A range only, a pre-release, or no version at all.
        const evidence: Evidence = rn
          ? { file: rn.file, setting: 'react-native', value: rn.version }
          : { file: 'package.json', setting: 'react-native', value: model.lock?.declared.get('react-native') ?? 'unknown' };
        result.findings.push(
          makeFinding({
            ...base,
            key: 'react-native-version:unread',
            title: 'The React Native version could not be read',
            rank: 'medium',
            confidence: 'check-by-hand',
            evidence: [evidence],
            explanation: `The scan could not read which React Native version this app uses. ${maintained}`,
            fix: `Find the installed version; if its series is older than ${c}, upgrade to a maintained series.`,
          }),
        );
        return result;
      }

      const app: Series = [numbers[0], numbers[1]];
      const appSeries = seriesName(app);
      const position = compareSeries(app, newest);
      if (position > 0) {
        result.notChecked.push({
          what: 'react native version',
          reason: `React Native ${rn.version} is newer than the release table of ${date}`,
        });
        return result;
      }
      if (position === 0) return result;

      const n = behind(numbers, newest, series);
      const title = `React Native ${rn.version}: ${n === 1 ? '1 minor release' : `${n} minor releases`} behind (as of ${date})`;
      const evidence: Evidence[] = [{ file: rn.file, setting: 'react-native', value: rn.version }];
      if (compareSeries(app, oldestMaintained) < 0) {
        result.findings.push(
          makeFinding({
            ...base,
            key: 'react-native-version',
            title,
            rank: 'high',
            confidence: 'sure',
            upgrade: true,
            evidence,
            explanation: `${maintained} ${appSeries} is not among them. For an unsupported version no new releases are to be expected, except for very important regressions (reactnative.dev, Releases Overview).`,
            fix: `Upgrade to a maintained series (${a}, ${b} or ${c}).`,
          }),
        );
        return result;
      }
      result.findings.push(
        makeFinding({
          ...base,
          key: 'react-native-version',
          title,
          rank: 'medium',
          confidence: 'sure',
          upgrade: true,
          evidence,
          explanation: `${maintained} ${appSeries} is one of them, ${n} behind the newest.`,
          fix: `Plan the upgrade to ${a} before ${appSeries} leaves the maintained series.`,
        }),
      );
      return result;
    },
  };
}

/** Check 8 with the release table shipped in data/react-native-releases.json. */
export const reactNativeVersionBehind: Check = reactNativeVersionCheck(releases);
