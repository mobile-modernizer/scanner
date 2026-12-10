// The React Native release table (data/react-native-releases.json), made from
// npm's publication times of the react-native package:
//
//   npm view react-native time --json > time.json
//   node --import tsx scripts/release-table.ts --input time.json \
//     --output data/react-native-releases.json --generated-at <ISO time>
//
// The rule: from the `time` object, the versions written `<major>.<minor>.0`
// (digits only, no pre-release or build part), each with the UTC day it was
// published, in version order. Left out: the entries `created` and
// `modified`, patch releases (`0.88.1`), release candidates (`0.89.0-rc.5`),
// nightlies and other `0.0.0-…` builds, and `1000.0.0`, a version npm holds
// for react-native that is not a release of a series.
//
// `--generated-at` is the time npm's data is from: the `modified` time of the
// input, not the clock. The table is written as {generatedAt, source,
// releases}, as JSON indented by two spaces, with a final line break.
// Exit 2 on a usage error or an input that is not such an object. Reads one
// file and writes one; makes no network call.

import { readFileSync, realpathSync, writeFileSync } from 'node:fs';

/** Where the table's data comes from. */
const SOURCE = 'npm';

/** A version npm holds for react-native that is not a release of a series. */
const NOT_A_RELEASE = '1000.0.0';

export interface ReleaseTableFile {
  generatedAt: string;
  source: string;
  releases: { version: string; date: string }[];
}

/** The table from npm's `time` object, by the rule at the top of this file. */
export function releaseTable(time: Record<string, string>, generatedAt: string): ReleaseTableFile {
  const releases: { numbers: [number, number]; version: string; date: string }[] = [];
  for (const [version, published] of Object.entries(time)) {
    const m = /^(\d+)\.(\d+)\.0$/.exec(version);
    if (!m || version === NOT_A_RELEASE) continue;
    releases.push({ numbers: [Number(m[1]), Number(m[2])], version, date: new Date(published).toISOString().slice(0, 10) });
  }
  releases.sort((a, b) => a.numbers[0] - b.numbers[0] || a.numbers[1] - b.numbers[1]);
  return { generatedAt, source: SOURCE, releases: releases.map(({ version, date }) => ({ version, date })) };
}

const USAGE = 'usage: node --import tsx scripts/release-table.ts --input <npm view time JSON> --output <file> --generated-at <ISO time>';

/** True when `text` is a time written as `toISOString` writes it. */
function isIsoTime(text: string): boolean {
  const date = new Date(text);
  return !Number.isNaN(date.getTime()) && date.toISOString() === text;
}

/** True when `value` is an object of strings, each a time. */
function isTimeObject(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.values(value).every((v) => typeof v === 'string' && !Number.isNaN(new Date(v).getTime()));
}

/** Runs the script with its arguments; returns the exit code. */
export function runReleaseTable(args: string[], print: (line: string) => void): number {
  const options = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]!;
    const value = args[i + 1];
    if (!['--input', '--output', '--generated-at'].includes(name) || value === undefined) {
      print(USAGE);
      return 2;
    }
    options.set(name, value);
  }
  const input = options.get('--input');
  const output = options.get('--output');
  const generatedAt = options.get('--generated-at');
  if (!input || !output || !generatedAt) {
    print(USAGE);
    return 2;
  }
  if (!isIsoTime(generatedAt)) {
    print(`release-table: --generated-at is not an ISO time such as 2026-12-10T05:06:21.289Z`);
    return 2;
  }
  let time: unknown;
  try {
    time = JSON.parse(readFileSync(input, 'utf8'));
  } catch {
    print('release-table: --input cannot be read as JSON');
    return 2;
  }
  if (!isTimeObject(time)) {
    print("release-table: --input is not npm's time object");
    return 2;
  }
  const table = releaseTable(time, generatedAt);
  writeFileSync(output, `${JSON.stringify(table, null, 2)}\n`);
  const newest = table.releases.at(-1);
  print(`${table.releases.length} releases${newest ? `, the newest ${newest.version} of ${newest.date}` : ''}`);
  return 0;
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(import.meta.filename);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  process.exitCode = runReleaseTable(process.argv.slice(2), (l) => process.stdout.write(`${l}\n`));
}
