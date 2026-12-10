// The team's config file, .mobile-modernizer.yml at the app's root, or a file
// given with --config. It is read through the app's reader (or, when given,
// by the command line), never trusted to be well formed, and never a reason
// for a scan to stop. Whatever it holds, the result is a config (perhaps
// empty), notes and stale lines.

import { parse } from 'yaml';
import { ALL_CHECKS } from './checks/index.ts';
import { globMatch } from './model/glob.ts';
import { RN_TEXT_ELEMENTS } from './model/text-components.ts';
import { errorReason, MAX_CONFIG_BYTES, type AppReader } from './model/reader.ts';
import { clip } from './model/util.ts';
import type {
  CheckId,
  Config,
  ConfigIntended,
  ConfigText,
  ConfigTextComponent,
  ExcludedEntry,
  Finding,
  NotChecked,
  Report,
} from './types.ts';

export { globMatch };

export const CONFIG_FILE = '.mobile-modernizer.yml';

export { MAX_CONFIG_BYTES };
/** At most this many characters of a name, a pattern or a `where`. */
const MAX_NAME = 80;
/** At most this many characters of a reason. */
const MAX_REASON = 300;

const KEYS = ['intended', 'textComponents', 'ignore', 'pressables'];

export function emptyConfig(): Config {
  return { file: null, intended: [], textComponents: [], ignore: [], ignoreEntries: [], pressables: [] };
}

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** A text of the file as a report may show it: on one line, at most `max` characters. */
function shown(text: string, max = MAX_NAME): string {
  return clip(text.replace(/\r\n?|\n/g, ' '), max);
}

/** A non-empty string, or null. */
function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null;
}

/** True when a pattern names a place outside the app: an absolute path, or a path with a `..` part. */
function leavesApp(pattern: string): boolean {
  return /^([/\\]|[A-Za-z]:)/.test(pattern) || pattern.split(/[/\\]/).includes('..');
}

/** The empty config and one note on the config file named `name`. */
function failed(name: string, reason: string): { config: Config; notChecked: NotChecked[]; stale: string[] } {
  return { config: emptyConfig(), notChecked: [{ what: name, reason }], stale: [] };
}

/**
 * Reads `.mobile-modernizer.yml` through the reader. No file gives the empty
 * config. A file that cannot be read gives the empty config and one note;
 * otherwise the file is read as `parseConfig` says.
 */
export function loadConfig(reader: AppReader): { config: Config; notChecked: NotChecked[]; stale: string[] } {
  let source: ConfigText;
  try {
    if (!reader.refused(CONFIG_FILE) && !reader.exists(CONFIG_FILE)) return { config: emptyConfig(), notChecked: [], stale: [] };
    const size = reader.size(CONFIG_FILE);
    source = size !== null && size > MAX_CONFIG_BYTES ? { tooLarge: true } : { text: reader.readText(CONFIG_FILE) };
  } catch (e) {
    return failed(CONFIG_FILE, errorReason(e, 'read'));
  }
  return parseConfig(source, CONFIG_FILE);
}

/**
 * The config of a config file's text; `name` is the file's name as notes give
 * it (never a path). A file larger than 1 MB, one that cannot be parsed, or
 * one whose top level is not a mapping gives the empty config and one note.
 * An entry that cannot be applied gives a stale line and is left out.
 */
export function parseConfig(source: ConfigText, name: string): { config: Config; notChecked: NotChecked[]; stale: string[] } {
  if ('tooLarge' in source || Buffer.byteLength(source.text) > MAX_CONFIG_BYTES) return failed(name, 'file larger than 1 MB');

  let top: unknown;
  try {
    // The package's defaults (YAML 1.2, core schema, at most 100 aliases), no
    // custom tags; warnings are not printed.
    top = parse(source.text, { logLevel: 'error' });
  } catch (e) {
    return failed(name, errorReason(e, 'parse'));
  }
  if (!isObj(top)) return failed(name, 'could not parse: the file does not hold keys');

  const config = emptyConfig();
  config.file = name;
  const stale: string[] = [];
  const checks = new Set<string>(ALL_CHECKS.map((c) => c.id));

  for (const [key, value] of Object.entries(top)) {
    if (!KEYS.includes(key)) {
      stale.push(`unknown key: ${shown(key)}`);
      continue;
    }
    if (key === 'pressables') {
      // Read for a later check; it changes nothing yet and gives no stale line.
      if (Array.isArray(value)) config.pressables = value.filter((v): v is string => typeof v === 'string').map((v) => clip(v, MAX_NAME));
      continue;
    }
    if (!Array.isArray(value)) {
      stale.push(`${key}: not a list`);
      continue;
    }
    value.forEach((item: unknown, index) => {
      const entry = index + 1;
      if (key === 'intended') {
        const line = readIntended(item, entry, checks);
        if (typeof line === 'string') stale.push(line);
        else config.intended.push(line);
      } else if (key === 'textComponents') {
        const line = readTextComponent(item, entry);
        if (typeof line === 'string') stale.push(line);
        else config.textComponents.push(line);
      } else {
        if (typeof item !== 'string') stale.push(`ignore, entry ${entry}: not readable`);
        else if (leavesApp(item)) stale.push(`ignore, entry ${entry} (${shown(item)}): leaves the app`);
        else {
          config.ignore.push(clip(item, MAX_NAME));
          config.ignoreEntries.push(entry);
        }
      }
    });
  }
  return { config, notChecked: [], stale };
}

/** An entry of `intended`, or its stale line. */
function readIntended(item: unknown, entry: number, checks: Set<string>): ConfigIntended | string {
  if (!isObj(item) || typeof item['check'] !== 'string') return `intended, entry ${entry}: not readable`;
  const check = item['check'];
  if (!checks.has(check)) return `intended, entry ${entry}: unknown check ${shown(check)}`;
  const where = text(item['where']);
  if (where === null) return `intended, entry ${entry}: no where`;
  const reason = text(item['reason']);
  if (reason === null) return `intended, entry ${entry}: no reason`;
  return { check: check as CheckId, where: clip(where, MAX_NAME), reason: shown(reason.trim(), MAX_REASON), entry };
}

/** An entry of `textComponents`, or its stale line. */
function readTextComponent(item: unknown, entry: number): ConfigTextComponent | string {
  if (typeof item === 'string') {
    return text(item) === null ? `textComponents, entry ${entry}: no name` : { name: clip(item, MAX_NAME), entry };
  }
  if (!isObj(item)) return `textComponents, entry ${entry}: not readable`;
  const name = text(item['name']);
  if (name === null) return `textComponents, entry ${entry}: no name`;
  if (!('from' in item)) return { name: clip(name, MAX_NAME), entry };
  const from = text(item['from']);
  if (from === null) return `textComponents, entry ${entry} (${shown(name)}): not readable`;
  return { name: clip(name, MAX_NAME), from: clip(from, MAX_NAME), entry };
}

/**
 * True for an entry that names a text element the scan knows without the
 * config: react-native's `Text`, `TextInput` or `Animated.Text`, or
 * Reanimated's `Animated.Text`. An entry without `from` names a component of
 * the app's own, whatever its name.
 */
function alreadyText(c: ConfigTextComponent): boolean {
  if (c.from === 'react-native') return RN_TEXT_ELEMENTS.includes(c.name);
  return c.from === 'react-native-reanimated' && c.name === 'Animated.Text';
}

/**
 * The stale lines that only the scan can tell, and what of the config was
 * applied. A text component the scan already knows as text, one that no
 * element of the app uses, and an ignore pattern that skipped nothing (or
 * that an earlier entry already names), are stale and are not shown as
 * applied.
 */
export function configAfterScan(
  config: Config,
  usedTextComponents: Set<number>,
  excluded: ExcludedEntry[],
): { stale: string[]; applied: Report['config'] } {
  const stale: string[] = [];
  const textComponents: Report['config']['textComponents'] = [];
  for (const c of config.textComponents) {
    if (alreadyText(c)) stale.push(`textComponents, entry ${c.entry} (${shown(c.name)}): already known as text`);
    else if (usedTextComponents.has(c.entry)) textComponents.push(c.from === undefined ? { name: c.name } : { name: c.name, from: c.from });
    else stale.push(`textComponents, entry ${c.entry} (${shown(c.name)}): no element of the app uses it`);
  }
  const skipped = new Set(excluded.filter((x) => x.config).map((x) => x.what));
  const ignore: string[] = [];
  config.ignore.forEach((pattern, i) => {
    if (skipped.has(pattern) && !ignore.includes(pattern)) ignore.push(pattern);
    else stale.push(`ignore, entry ${config.ignoreEntries[i]} (${shown(pattern)}): skipped nothing`);
  });
  return { stale, applied: { file: config.file, textComponents, ignore } };
}

/**
 * Applies the config's `intended` entries to the findings of the checks. An
 * entry matches a place of a finding of its check when `where` matches the
 * place's file (see `globMatch`) or equals its setting; a place takes the
 * reason of the first entry that matches it. A finding whose every place is
 * matched leaves `findings` for `accepted`, with the distinct reasons of its
 * places as `intended.reason`. A finding with some places matched stays as it
 * is, but for `accepted` on those places: its title, explanation and counts
 * are not touched. An entry that takes no place gives a stale line: it is
 * "already matched" when the places it matches were all taken by earlier
 * entries, and "matches nothing" when it matches no place at all.
 */
export function applyConfig(
  findings: Finding[],
  config: Config,
): { findings: Finding[]; accepted: Finding[]; stale: string[] } {
  if (config.intended.length === 0) return { findings, accepted: [], stale: [] };
  const used = new Set<number>();
  // For an entry that took no place: the first of the entries that took the places it matches.
  const takenBy = new Map<number, number>();
  const kept: Finding[] = [];
  const accepted: Finding[] = [];
  for (const f of findings) {
    let matched = 0;
    const evidence = f.evidence.map((item) => {
      const entries = config.intended.filter(
        (e) => e.check === f.check && (globMatch(e.where, item.file) || (item.setting !== undefined && e.where === item.setting)),
      );
      const entry = entries[0];
      if (!entry) return item;
      matched++;
      used.add(entry.entry);
      for (const later of entries.slice(1)) {
        takenBy.set(later.entry, Math.min(takenBy.get(later.entry) ?? entry.entry, entry.entry));
      }
      return { ...item, accepted: { reason: entry.reason } };
    });
    if (matched === 0) kept.push(f);
    else if (matched < evidence.length) kept.push({ ...f, evidence });
    else {
      const reasons = [...new Set(evidence.map((e) => e.accepted!.reason))];
      accepted.push({ ...f, evidence, intended: { reason: reasons.join(' / ') } });
    }
  }
  const stale = config.intended
    .filter((e) => !used.has(e.entry))
    .map((e) => {
      const head = `intended, entry ${e.entry} (${e.check}, ${shown(e.where)})`;
      const earlier = takenBy.get(e.entry);
      return earlier === undefined ? `${head}: matches nothing` : `${head}: already matched by entry ${earlier}`;
    });
  return { findings: kept, accepted, stale };
}
