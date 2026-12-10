import { SaxesParser } from 'saxes';
import type { AndroidInfo, Evidence, ManifestAttrs, NotChecked, ResourceItem } from '../types.ts';
import { errorReason, readerOf, type AppReader } from './reader.ts';

const ANDROID_NS = 'http://schemas.android.com/apk/res/android';
const TOOLS_NS = 'http://schemas.android.com/tools';
/** Android 16's opt-out from the large-screen override of orientation and resizability. */
const OPT_OUT_PROPERTY = 'android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY';
const MANIFEST = 'android/app/src/main/AndroidManifest.xml';
const GRADLE_PROPERTIES = 'android/gradle.properties';
const RES = 'android/app/src/main/res';

type Activity = AndroidInfo['activities'][number];

/**
 * A function that gives the line (1-based) of the `<` that opens the tag the
 * parser is reading, from the parser's position. `parser.line` at
 * `opentagstart` is the line after the tag's name, which is the next line when
 * the name is followed by a line break. Tags come in order, so lines are
 * counted on from the previous tag.
 */
function tagLines(text: string): (position: number) => number {
  let offset = 0;
  let line = 1;
  return (position) => {
    const lt = text.lastIndexOf('<', Math.max(0, position - 1));
    if (lt < offset) return line;
    for (; offset < lt; offset++) if (text.charCodeAt(offset) === 10) line++;
    return line;
  };
}

/** Reads the app manifest's <application> and <activity> elements, with the line of every attribute. */
export function readManifest(text: string): Pick<AndroidInfo, 'activities' | 'application'> {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const parser = new SaxesParser({ xmlns: true, position: true });
  const lineOfTag = tagLines(clean);
  const application: AndroidInfo['application'] = { attrs: {}, optOut: false };
  const activities: Activity[] = [];
  const aliasLaunchers: string[] = [];

  const path: string[] = [];
  let attrLines = new Map<string, number>();
  let tagLine = 1;
  let activity: Activity | null = null;
  let alias: { target: string } | null = null;
  let filter: { main: boolean; launcher: boolean } | null = null;

  parser.on('opentagstart', () => {
    tagLine = lineOfTag(parser.position);
    attrLines = new Map();
  });
  parser.on('attribute', (attr) => {
    attrLines.set(attr.name, parser.line);
  });
  parser.on('opentag', (tag) => {
    const attrs: ManifestAttrs = {};
    for (const a of Object.values(tag.attributes)) {
      if (a.prefix === 'xmlns' || a.name === 'xmlns') continue;
      const key = a.uri === ANDROID_NS ? `android:${a.local}` : a.uri === TOOLS_NS ? `tools:${a.local}` : a.name;
      attrs[key] = { value: a.value, line: attrLines.get(a.name) ?? tagLine };
    }
    const parent = path[path.length - 1];
    const name = tag.local;
    path.push(name);

    if (name === 'application' && parent === 'manifest') {
      application.attrs = attrs;
    } else if (name === 'activity' && parent === 'application') {
      activity = { name: attrs['android:name']?.value ?? '', launcher: false, attrs, optOut: false, line: tagLine };
      activities.push(activity);
    } else if (name === 'activity-alias' && parent === 'application') {
      alias = { target: attrs['android:targetActivity']?.value ?? '' };
    } else if (name === 'intent-filter' && (parent === 'activity' || parent === 'activity-alias')) {
      filter = { main: false, launcher: false };
    } else if (filter && parent === 'intent-filter') {
      const v = attrs['android:name']?.value;
      if (name === 'action' && v === 'android.intent.action.MAIN') filter.main = true;
      if (name === 'category' && v === 'android.intent.category.LAUNCHER') filter.launcher = true;
    } else if (name === 'property' && attrs['android:name']?.value === OPT_OUT_PROPERTY) {
      const value = attrs['android:value']?.value ?? '';
      const on = value === 'true';
      if (parent === 'activity' && activity) {
        activity.optOut = on;
        activity.optOutValue = value;
      }
      if (parent === 'application') {
        application.optOut = on;
        application.optOutValue = value;
      }
    }
  });
  parser.on('closetag', (tag) => {
    path.pop();
    const name = tag.local;
    if (name === 'intent-filter' && filter) {
      if (filter.main && filter.launcher) {
        if (alias) aliasLaunchers.push(alias.target);
        else if (activity) activity.launcher = true;
      }
      filter = null;
    } else if (name === 'activity') {
      activity = null;
    } else if (name === 'activity-alias') {
      alias = null;
    }
  });

  parser.write(clean).close();

  // An <activity-alias> that is the launcher makes its target activity the launcher.
  for (const target of aliasLaunchers) {
    for (const a of activities) if (a.name === target) a.launcher = true;
  }
  return { activities, application };
}

/** Removes line comments and block comments, keeping line breaks and text inside strings. */
export function stripGradleComments(text: string): string {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      out += c;
      if (c === '\\') {
        out += text[++i] ?? '';
      } else if (c === quote) {
        quote = null;
      }
    } else if (c === '"' || c === "'") {
      quote = c;
      out += c;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        if (text[i] === '\n') out += '\n';
        i++;
      }
      i++;
    } else {
      out += c;
    }
  }
  return out;
}

function firstExisting(reader: AppReader, rels: string[]): string | null {
  return rels.find((r) => reader.exists(r)) ?? null;
}

/**
 * A target SDK line: `targetSdkVersion 34`, `targetSdk = 34`,
 * `targetSdkVersion(34)`, also after the openers of blocks on the same line
 * (`tablet { targetSdkVersion 34 }`). The value is a greedy group and its end
 * is trimmed in code, so that a long line takes time in proportion to its length.
 */
const TARGET_SDK_LINE = /^\s*(?:[\w.]+\s*\{\s*)*(targetSdkVersion|targetSdk)\b\s*(=\s*|\(\s*|\s+)(.+)$/;
/** At most this many characters of a value from a Gradle file are shown. */
const MAX_GRADLE_TEXT = 80;
/** A longer expression is no reference to an extra property and is not looked into. */
const MAX_EXT_EXPRESSION = 200;

/** A value from a Gradle file as shown in a report: at most 80 characters. */
function cut(text: string): string {
  return text.length > MAX_GRADLE_TEXT ? text.slice(0, MAX_GRADLE_TEXT - 1) + '…' : text;
}

/** `text` without the characters of `chars` at its end; linear in the text's length. */
function trimEndOf(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text[end - 1]!)) end--;
  return text.slice(0, end);
}

/** The name `X` in `rootProject.ext.X`, `rootProject.ext.get("X")`, `rootProject.extra["X"] as Int` and the like. */
function rootExtName(expr: string): string | null {
  if (expr.length > MAX_EXT_EXPRESSION) return null;
  const e = expr.replace(/\s+as\s+Int$/, '').replace(/\.toInteger\(\)$/, '').trim();
  const m =
    /^rootProject\.(?:ext|extra)\.(\w+)$/.exec(e) ??
    /^rootProject\.(?:ext|extra)\.get\(\s*["'](\w+)["']\s*\)$/.exec(e) ??
    /^rootProject\.(?:ext|extra)\[\s*["'](\w+)["']\s*\]$/.exec(e);
  return m ? m[1]! : null;
}

/** The last assignment of extra property `name` in the root Gradle file: its value as written and its line. */
function findRootExt(text: string, name: string): { value: string; line: number } | null {
  // Lines are trimmed at the end first, so that no pattern has to find where
  // trailing spaces begin; each pattern's value is a greedy group.
  const lines = stripGradleComments(text).split('\n').map((l) => l.trimEnd());
  const escaped = name.replace(/[$]/g, '\\$&');
  const anywhere = [
    new RegExp(`\\bext\\.${escaped}\\s*=\\s*(.+)$`),
    new RegExp(`\\bset\\(\\s*["']${escaped}["']\\s*,\\s*(.+)\\)$`),
    new RegExp(`\\bextra\\[\\s*["']${escaped}["']\\s*\\]\\s*=\\s*(.+)$`),
    new RegExp(`\\bval\\s+${escaped}\\s+by\\s+extra\\(\\s*(.+)\\)$`),
  ];
  const inBlock = new RegExp(`^\\s*${escaped}\\s*=\\s*(.+)$`);
  let found: { value: string; line: number } | null = null;
  let depth = 0;
  // Brace depth just outside the `ext {` block being read; -1 when not in one.
  let extDepth = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (extDepth >= 0 && depth === extDepth + 1) {
      const m = inBlock.exec(line);
      if (m) found = { value: m[1]!.trim(), line: i + 1 };
    }
    for (const re of anywhere) {
      const m = re.exec(line);
      if (m) found = { value: m[1]!.trim(), line: i + 1 };
    }
    const opensExt = /\b(ext|extra\.apply)\s*\{/.test(line);
    for (const c of line) {
      if (c === '{') {
        if (opensExt && extDepth < 0) extDepth = depth;
        depth++;
      } else if (c === '}') {
        depth--;
        if (depth === extDepth) extDepth = -1;
      }
    }
  }
  return found;
}

/** One target SDK line, resolved where it can be. */
interface TargetSdkLine {
  value: number | null;
  /** The line as written in the app's build file. */
  written: Evidence;
  /** Where the value was read: the line itself, or the root build file's extra property. */
  evidence: Evidence;
}

/**
 * The target SDK from `android/app/build.gradle(.kts)`: a literal, or
 * `rootProject.ext.X` followed into a literal of `android/build.gradle(.kts)`.
 * Anything else (variables, version catalogs, properties) is unresolved and
 * reported as written. Every target SDK line is read: when the lines give
 * different values (a product flavour can set its own), the target SDK is
 * not resolved, its expression is the values as written, and `lines` holds
 * every line.
 */
export function readTargetSdk(rootOrReader: string | AppReader): AndroidInfo['targetSdk'] {
  const reader = readerOf(rootOrReader);
  const appGradle = firstExisting(reader, ['android/app/build.gradle', 'android/app/build.gradle.kts']);
  if (!appGradle) return { value: null, resolved: false, evidence: { file: 'android/app/build.gradle' } };

  let rootText: string | undefined;
  const rootGradleText = (): { file: string; text: string } | null => {
    const file = firstExisting(reader, ['android/build.gradle', 'android/build.gradle.kts']);
    if (!file) return null;
    if (rootText === undefined) rootText = reader.readText(file);
    return { file, text: rootText };
  };

  const found: TargetSdkLine[] = [];
  const lines = stripGradleComments(reader.readText(appGradle)).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = TARGET_SDK_LINE.exec(lines[i]!);
    if (!m) continue;
    const setting = m[1]!;
    let expr = trimEndOf(m[3]!, ' \t\r};').trim();
    if (m[2]!.startsWith('(') && expr.endsWith(')')) expr = expr.slice(0, -1).trim();
    if (expr === '') continue;
    const written: Evidence = { file: appGradle, line: i + 1, setting, value: cut(expr) };

    if (/^\d+$/.test(expr)) {
      found.push({ value: Number(expr), written, evidence: written });
      continue;
    }
    const extName = rootExtName(expr);
    const rootGradle = extName ? rootGradleText() : null;
    const def = extName && rootGradle ? findRootExt(rootGradle.text, extName) : null;
    if (def && rootGradle && /^\d+$/.test(def.value)) {
      found.push({
        value: Number(def.value),
        written,
        evidence: { file: rootGradle.file, line: def.line, setting: `ext.${extName}`, value: cut(def.value) },
      });
      continue;
    }
    found.push({ value: null, written, evidence: written });
  }

  if (found.length === 0) return { value: null, resolved: false, evidence: { file: appGradle, setting: 'targetSdkVersion' } };
  const first = found[0]!;
  // A value the scan cannot resolve differs from every other, unless it is
  // written the same way: then it is one value the scan cannot resolve.
  const same = found.every((l) =>
    first.value !== null ? l.value === first.value : l.value === null && l.written.value === first.written.value,
  );
  if (same) return { value: first.value, resolved: first.value !== null, evidence: first.evidence };
  return {
    value: null,
    resolved: false,
    evidence: { ...first.written, value: found.map((l) => l.written.value).join(', ') },
    lines: found.map((l) => ({ value: l.value, evidence: l.written })),
  };
}

/**
 * Reads `gradle.properties` text: `key=value` and `key = value`. A line that
 * starts with `#` or `!` is a comment; a later line for the same key wins.
 * Lines without `=` are left out.
 */
export function readGradleProperties(text: string): Record<string, { value: string; line: number }> {
  const values: Record<string, { value: string; line: number }> = {};
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (line === '' || line.startsWith('#') || line.startsWith('!')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    values[line.slice(0, eq).trim()] = { value: line.slice(eq + 1).trim(), line: i + 1 };
  }
  return values;
}

/** The `<item name="…">` elements of a resource file, with the line of each opening tag and the text content trimmed. */
export function readResourceItems(file: string, text: string): ResourceItem[] {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const parser = new SaxesParser({ position: true });
  const lineOfTag = tagLines(clean);
  const items: ResourceItem[] = [];
  let tagLine = 1;
  let open: ResourceItem | null = null;
  parser.on('opentagstart', () => {
    tagLine = lineOfTag(parser.position);
  });
  parser.on('opentag', (tag) => {
    const name = tag.attributes['name'];
    if (tag.name === 'item' && typeof name === 'string' && !open) open = { file, line: tagLine, name, value: '' };
  });
  parser.on('text', (t) => {
    if (open) open.value += t;
  });
  parser.on('closetag', (tag) => {
    if (tag.name === 'item' && open) {
      items.push({ ...open, value: open.value.trim() });
      open = null;
    }
  });
  parser.write(clean).close();
  return items;
}

/** The `values` and `values-*` folders of the app's main resources, sorted, and their `*.xml` files, sorted. */
function resourceFiles(reader: AppReader): string[] {
  if (!reader.isDirectory(RES)) return [];
  const files: string[] = [];
  for (const { name: folder } of reader.list(RES)) {
    if (folder !== 'values' && !folder.startsWith('values-')) continue;
    if (!reader.isDirectory(`${RES}/${folder}`)) continue;
    for (const { name } of reader.list(`${RES}/${folder}`)) {
      if (name.endsWith('.xml')) files.push(`${RES}/${folder}/${name}`);
    }
  }
  return files;
}

/** Reads the Android side of the app: the app manifest, the target SDK, gradle.properties and the resource values. */
export function readAndroid(rootOrReader: string | AppReader): { info: AndroidInfo | null; notChecked: NotChecked[] } {
  const reader = readerOf(rootOrReader);
  if (!reader.isDirectory('android')) return { info: null, notChecked: [] };
  const notChecked: NotChecked[] = [];
  let manifest: string | null = null;
  let parts: Pick<AndroidInfo, 'activities' | 'application'> = { activities: [], application: { attrs: {}, optOut: false } };

  if (reader.exists(MANIFEST)) {
    manifest = MANIFEST;
    try {
      parts = readManifest(reader.readText(MANIFEST));
    } catch (e) {
      notChecked.push({ what: MANIFEST, reason: errorReason(e, 'parse') });
    }
  } else if (!reader.refused(MANIFEST)) {
    notChecked.push({ what: MANIFEST, reason: 'app manifest not found' });
  }

  let targetSdk: AndroidInfo['targetSdk'];
  try {
    targetSdk = readTargetSdk(reader);
  } catch (e) {
    targetSdk = { value: null, resolved: false, evidence: { file: 'android/app/build.gradle' } };
    notChecked.push({ what: 'android/app/build.gradle', reason: errorReason(e, 'read') });
  }
  let gradleProperties: AndroidInfo['gradleProperties'] = null;
  if (reader.exists(GRADLE_PROPERTIES)) {
    try {
      gradleProperties = { file: GRADLE_PROPERTIES, values: readGradleProperties(reader.readText(GRADLE_PROPERTIES)) };
    } catch (e) {
      notChecked.push({ what: GRADLE_PROPERTIES, reason: errorReason(e, 'read') });
    }
  }

  const resourceItems: ResourceItem[] = [];
  for (const file of resourceFiles(reader)) {
    try {
      resourceItems.push(...readResourceItems(file, reader.readText(file)));
    } catch (e) {
      notChecked.push({ what: file, reason: errorReason(e, 'parse') });
    }
  }
  return { info: { manifest, ...parts, targetSdk, gradleProperties, resourceItems }, notChecked };
}
