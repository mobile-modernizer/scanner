import { posix } from 'node:path';
import xcode from 'xcode';
import type { BuildSetting, ExcludedEntry, IosInfo, NotChecked, ReadPlist } from '../types.ts';
import { walkFiles } from './files.ts';
import { BinaryPlist, readPlist } from './plist.ts';
import { errorReason, readerOf, type AppReader } from './reader.ts';

const APPLICATION = 'com.apple.product-type.application';

function unquote(v: unknown): string {
  return typeof v === 'string' ? v.replace(/^"(.*)"$/, '$1') : '';
}

/** `*.xcodeproj/project.pbxproj` files directly in `ios/`, relative to `ios/`. */
function findProjects(reader: AppReader): string[] {
  return reader
    .list('ios')
    .map((e) => e.name)
    .filter((name) => name.endsWith('.xcodeproj') && reader.exists(`ios/${name}/project.pbxproj`))
    .map((name) => `${name}/project.pbxproj`);
}

/** A path of the iOS folder as written in a note: an absolute path is not written. */
function iosPath(p: string): string {
  return p.startsWith('/') ? '(an absolute path)' : `ios/${p}`;
}

type Settings = Record<string, unknown>;

/** An application target with, per build configuration, its own settings and the project's. */
interface AppTarget {
  project: string;
  name: string;
  configs: { target: Settings; project: Settings }[];
}

/** SDKs of targets that are not for iPhone or iPad. */
const OTHER_SDKS = new Set(['appletvos', 'watchos', 'xros', 'macosx']);

/** A build setting's value as text; the xcode package gives unquoted integers as numbers. */
function settingText(v: unknown): string | null {
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return unquote(v);
  if (Array.isArray(v)) return v.map(settingText).filter((x) => x !== null).join(' ');
  return null;
}

/** The value of `name` in one configuration: target level first, then project level. */
function configValue(config: AppTarget['configs'][number], name: string): string | null {
  return settingText(config.target[name]) ?? settingText(config.project[name]);
}

function buildSetting(target: AppTarget, name: string): BuildSetting | null {
  const values = new Set<string>();
  for (const config of target.configs) {
    const v = configValue(config, name);
    if (v !== null) values.add(v);
  }
  if (values.size === 0) return null;
  const list = [...values];
  return { values: list, resolved: !list.some((v) => v.includes('$(') || v.includes('${')) };
}

/**
 * True when the target is built for neither iPhone nor iPad: its target-level
 * SDKROOT names another platform in every configuration, or its target-level
 * TARGETED_DEVICE_FAMILY is resolved in every configuration and holds neither
 * 1 (iPhone) nor 2 (iPad).
 */
function isOtherPlatform(target: AppTarget): boolean {
  if (target.configs.length === 0) return false;
  const sdks = target.configs.map((c) => settingText(c.target['SDKROOT']));
  if (sdks.every((sdk) => sdk !== null && OTHER_SDKS.has(sdk))) return true;
  const families = target.configs.map((c) => settingText(c.target['TARGETED_DEVICE_FAMILY']));
  return families.every(
    (f) => f !== null && !f.includes('$') && !f.split(',').some((x) => x.trim() === '1' || x.trim() === '2'),
  );
}

/**
 * The application targets of one Xcode project, with their build
 * configurations. The xcode package opens the file itself: it is given the
 * path only when the reader allows it.
 */
function appTargets(reader: AppReader, rel: string): AppTarget[] {
  const path = reader.allowed(`ios/${rel}`);
  if (path === null) return [];
  const project = xcode.project(path).parseSync();
  const targets = project.pbxNativeTargetSection() ?? {};
  const lists = project.pbxXCConfigurationList() ?? {};
  const configs = project.pbxXCBuildConfigurationSection() ?? {};
  const projects = project.pbxProjectSection() ?? {};

  type List = { buildConfigurations?: { value: string }[] } | undefined;
  type Config = { name?: unknown; buildSettings?: Settings } | undefined;
  const configsOf = (listId: unknown): { name: string; settings: Settings }[] =>
    ((lists[unquote(listId)] as List)?.buildConfigurations ?? []).map((ref) => {
      const config = configs[ref.value] as Config;
      return { name: unquote(config?.name), settings: config?.buildSettings ?? {} };
    });

  const rootId = project.hash.project.rootObject;
  const rootProject = (rootId ? projects[rootId] : undefined) as { buildConfigurationList?: unknown } | undefined;
  const projectConfigs = new Map(configsOf(rootProject?.buildConfigurationList).map((c) => [c.name, c.settings]));

  const out: AppTarget[] = [];
  for (const [id, raw] of Object.entries(targets)) {
    if (id.endsWith('_comment') || !raw || typeof raw !== 'object') continue;
    const target = raw as { productType?: unknown; buildConfigurationList?: unknown; name?: unknown };
    if (unquote(target.productType) !== APPLICATION) continue;
    out.push({
      project: rel,
      name: unquote(target.name),
      configs: configsOf(target.buildConfigurationList).map((c) => ({
        target: c.settings,
        project: projectConfigs.get(c.name) ?? {},
      })),
    });
  }
  return out;
}

/**
 * The INFOPLIST_FILE values of the given targets, relative to `ios/`.
 * `$(SRCROOT)/` is the folder that holds the project, which is `ios/`; other
 * build-setting variables are kept as written.
 */
function plistPaths(targets: AppTarget[]): string[] {
  const paths = new Set<string>();
  for (const target of targets) {
    for (const config of target.configs) {
      const file = configValue(config, 'INFOPLIST_FILE');
      if (!file) continue;
      paths.add(file.replace(/^(\$\(SRCROOT\)|\$\{SRCROOT\})\//, '').replace(/^\.\//, ''));
    }
  }
  return [...paths].sort();
}

/** The device families of the app target from TARGETED_DEVICE_FAMILY (1 = iPhone, 2 = iPad); null when unset or unresolved. */
export function iosDeviceFamilies(info: IosInfo): ('iphone' | 'ipad')[] | null {
  const setting = info.setting('TARGETED_DEVICE_FAMILY');
  if (!setting || !setting.resolved) return null;
  const codes = new Set(setting.values.flatMap((v) => v.split(',').map((x) => x.trim())));
  const families: ('iphone' | 'ipad')[] = [];
  if (codes.has('1')) families.push('iphone');
  if (codes.has('2')) families.push('ipad');
  return families;
}

/**
 * A Podfile's lines without their comments: from a `#` outside a single- or
 * double-quoted string to the line's end (the text before it loses its
 * trailing spaces), and every line from `=begin` to `=end`.
 */
export function podfileLines(text: string): string[] {
  const out: string[] = [];
  let inBlock = false;
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  // A line break at the end of the file closes the last line; it starts no new one.
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  for (const line of lines) {
    if (inBlock) {
      if (/^=end\b/.test(line)) inBlock = false;
      out.push('');
      continue;
    }
    if (/^=begin\b/.test(line)) {
      inBlock = true;
      out.push('');
      continue;
    }
    let quote: string | null = null;
    let cut = -1;
    for (let i = 0; i < line.length; i++) {
      const c = line[i]!;
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = null;
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === '#') {
        cut = i;
        break;
      }
    }
    out.push(cut < 0 ? line : line.slice(0, cut).trimEnd());
  }
  return out;
}

/**
 * The top-level keys of a Podfile.properties.json whose values are strings,
 * booleans or numbers, each value as text with the first line that holds the
 * key in quotes. Throws when the text is not JSON.
 */
export function podfilePropertyValues(text: string): Record<string, { value: string; line: number }> {
  const clean = text.replace(/^\uFEFF/, '');
  const parsed: unknown = JSON.parse(clean);
  const values: Record<string, { value: string; line: number }> = {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return values;
  const lines = clean.split(/\r?\n/);
  for (const [key, v] of Object.entries(parsed)) {
    if (typeof v !== 'string' && typeof v !== 'boolean' && typeof v !== 'number') continue;
    const quoted = JSON.stringify(key);
    const at = lines.findIndex((l) => l.includes(quoted));
    values[key] = { value: String(v), line: at + 1 };
  }
  return values;
}

/**
 * Reads the iOS side of the app: the app target's Info.plist, the native
 * source files and the Podfile. The ignore patterns of `extraIgnore` apply to
 * the native source files only (`leftOut`: the native files each pattern left out); the
 * settings files, and the native files searched for a method that makes a
 * finding less sure (`searchedNativeFiles`), are read whatever they say.
 */
export function readIos(
  rootOrReader: string | AppReader,
  extraIgnore: string[] = [],
): { info: IosInfo | null; notChecked: NotChecked[]; leftOut: ExcludedEntry[] } {
  const reader = readerOf(rootOrReader);
  if (!reader.isDirectory('ios')) return { info: null, notChecked: [], leftOut: [] };
  const notChecked: NotChecked[] = [];

  const projects = findProjects(reader);
  let found: string[] = [];
  let app: AppTarget | null = null;
  if (projects.length > 0) {
    const targets: AppTarget[] = [];
    for (const rel of projects) {
      try {
        targets.push(...appTargets(reader, rel).filter((t) => !isOtherPlatform(t)));
      } catch (e) {
        notChecked.push({ what: `ios/${rel}`, reason: errorReason(e, 'parse') });
      }
    }
    found = plistPaths(targets);
    if (targets.length === 1) app = targets[0]!;
  } else {
    const plists = walkFiles(reader.root, ['.plist'], [], 'ios');
    notChecked.push(...plists.notes);
    found = plists.files.filter((f) => f.endsWith('/Info.plist')).map((f) => f.slice('ios/'.length));
  }

  // Without a project file, no plist is chosen: an extension's plist may look like the app's.
  let appPlist = projects.length > 0 && found.length === 1 ? found[0]! : null;
  const candidates = appPlist ? [] : found;
  if (!appPlist) {
    notChecked.push({
      what: 'ios',
      reason:
        `the app target's Info.plist could not be determined` +
        (candidates.length > 0 ? `; candidates: ${candidates.map(iosPath).join(', ')}` : ''),
    });
  }

  let plist: ReadPlist | null = null;
  let plistFile: string | null = null;
  if (appPlist) {
    // An absolute path is handed to the reader as written, which refuses it.
    const rel = appPlist.startsWith('/') ? appPlist : `ios/${appPlist}`;
    const what = iosPath(appPlist);
    if (appPlist.includes('$(') || appPlist.includes('${')) {
      notChecked.push({ what, reason: 'Info.plist path uses a build setting the scanner cannot resolve' });
    } else if (reader.refused(rel)) {
      // Noted by the reader; the checks see no app plist.
    } else if (!reader.exists(rel)) {
      notChecked.push({ what, reason: 'Info.plist named by the Xcode project not found' });
    } else {
      // The reader allowed the path: from here on the plist is named by the path of the file read.
      plistFile = reader.evidencePath(rel)!;
      appPlist = posix.relative('ios', plistFile);
      try {
        plist = readPlist(reader.readText(rel));
      } catch (e) {
        notChecked.push({
          what: plistFile,
          reason: e instanceof BinaryPlist ? 'binary plist: not read' : errorReason(e, 'parse'),
        });
      }
    }
  }

  const native = walkFiles(reader.root, ['.swift', '.m', '.mm'], extraIgnore, 'ios');
  notChecked.push(...native.notes);
  const nativeFiles = native.files;
  const searchedNativeFiles = [...native.files, ...native.ignoredFiles].sort();
  const settings = new Map<string, BuildSetting | null>();
  const setting = (name: string): BuildSetting | null => {
    if (!app) return null;
    if (!settings.has(name)) settings.set(name, buildSetting(app, name));
    return settings.get(name)!;
  };
  let podfile: IosInfo['podfile'] = null;
  if (reader.exists('ios/Podfile')) {
    try {
      podfile = { file: 'ios/Podfile', lines: podfileLines(reader.readText('ios/Podfile')) };
    } catch (e) {
      notChecked.push({ what: 'ios/Podfile', reason: errorReason(e, 'read') });
    }
  }
  let podfileProperties: IosInfo['podfileProperties'] = null;
  const propertiesFile = 'ios/Podfile.properties.json';
  if (reader.exists(propertiesFile)) {
    try {
      podfileProperties = { file: propertiesFile, values: podfilePropertyValues(reader.readText(propertiesFile)) };
    } catch (e) {
      notChecked.push({ what: propertiesFile, reason: errorReason(e, 'parse-json') });
    }
  }
  return {
    info: {
      appPlist,
      plistFile,
      candidates,
      plist,
      nativeFiles,
      searchedNativeFiles,
      project: app?.project ?? null,
      target: app?.name ?? null,
      setting,
      podfile,
      podfileProperties,
    },
    notChecked,
    leftOut: native.excluded.filter((x) => x.config),
  };
}
