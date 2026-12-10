import { parse as parseYaml, parseAllDocuments } from 'yaml';
import type { LockInfo } from '../types.ts';
import { readPackageJson } from './package-json.ts';
import { errorReason, readerOf, type AppReader } from './reader.ts';

/** Lock files, in the order they are looked for in the app root. */
const LOCK_FILES = ['npm-shrinkwrap.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb'];

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Ranges declared in package.json: dependencies, then devDependencies. */
function declaredRanges(pkg: Obj | null): Map<string, string> {
  const out = new Map<string, string>();
  for (const field of ['devDependencies', 'dependencies']) {
    const deps = pkg?.[field];
    if (!isObj(deps)) continue;
    for (const [name, range] of Object.entries(deps)) if (typeof range === 'string') out.set(name, range);
  }
  return out;
}

/** The package name of a lock entry's descriptor: `react-native@^0.85.0` → `react-native`, `@scope/pkg@npm:1` → `@scope/pkg`. */
function descriptorName(descriptor: string): string {
  const at = descriptor.indexOf('@', descriptor.startsWith('@') ? 1 : 0);
  return at < 0 ? descriptor : descriptor.slice(0, at);
}

/**
 * Chooses a version among lock entries `{ descriptors, version }` for package
 * `name` declared with `range`: the entry whose descriptor carries that range;
 * otherwise the only version present; otherwise none.
 */
function chooseVersion(entries: { descriptors: string[]; version: string }[], name: string, range: string): string | undefined {
  const mine = entries.filter((e) => e.descriptors.some((d) => descriptorName(d) === name));
  const exact = mine.find((e) => e.descriptors.some((d) => d === `${name}@${range}` || d === `${name}@npm:${range}`));
  if (exact) return exact.version;
  const versions = [...new Set(mine.map((e) => e.version))];
  return versions.length === 1 ? versions[0] : undefined;
}

function readNpm(text: string, declared: Map<string, string>): Map<string, string> {
  const lock: unknown = JSON.parse(text);
  const out = new Map<string, string>();
  if (!isObj(lock)) return out;
  const packages = isObj(lock['packages']) ? lock['packages'] : null;
  const dependencies = isObj(lock['dependencies']) ? lock['dependencies'] : null;
  for (const name of declared.keys()) {
    // lockfileVersion 2 and 3: top-level install under node_modules/<name>; version 1: dependencies.<name>.
    const entry = packages?.[`node_modules/${name}`] ?? dependencies?.[name];
    if (isObj(entry) && typeof entry['version'] === 'string') out.set(name, entry['version']);
  }
  return out;
}

function readYarnClassic(text: string, declared: Map<string, string>): Map<string, string> {
  const entries: { descriptors: string[]; version: string }[] = [];
  let current: { descriptors: string[]; version: string } | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^[^\s#].*:$/.test(line)) {
      const descriptors = line
        .slice(0, -1)
        .split(/,\s*/)
        .map((d) => d.trim().replace(/^"(.*)"$/, '$1'));
      current = { descriptors, version: '' };
      entries.push(current);
    } else if (current) {
      const m = /^\s+version\s+"?([^"\s]+)"?\s*$/.exec(line);
      if (m) current.version = m[1]!;
    }
  }
  return pick(entries.filter((e) => e.version), declared);
}

function readYarnBerry(text: string, declared: Map<string, string>): Map<string, string> {
  const doc: unknown = parseYaml(text, { schema: 'failsafe' });
  const entries: { descriptors: string[]; version: string }[] = [];
  if (isObj(doc)) {
    for (const [key, value] of Object.entries(doc)) {
      if (key === '__metadata' || !isObj(value) || value['version'] == null) continue;
      const descriptors = key.split(/,\s*/).map((d) => d.trim());
      if (descriptors.some((d) => d.includes('@workspace:'))) continue;
      entries.push({ descriptors, version: String(value['version']) });
    }
  }
  return pick(entries, declared);
}

function pick(entries: { descriptors: string[]; version: string }[], declared: Map<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [name, range] of declared) {
    const v = chooseVersion(entries, name, range);
    if (v) out.set(name, v);
  }
  return out;
}

/** pnpm versions carry peer suffixes: `0.86.1(react@19.2.0)` (v6+) or `0.70.0_react@18.2.0` (v5). */
function pnpmVersion(v: unknown): string | null {
  const raw = isObj(v) ? v['version'] : v;
  if (typeof raw !== 'string' || raw.startsWith('link:') || raw.startsWith('file:')) return null;
  return raw.replace(/\(.*$/, '').replace(/_.*$/, '');
}

/**
 * A pnpm lock file may hold several YAML documents (pnpm writes one for its
 * own package-manager dependencies before the app's). The document used is
 * the one that gives a version to the most declared packages; on a tie, the later one.
 */
function readPnpm(text: string, declared: Map<string, string>): Map<string, string> {
  const docs = parseAllDocuments(text, { schema: 'failsafe' });
  if (!Array.isArray(docs)) return new Map();
  let best = new Map<string, string>();
  for (const doc of docs) {
    if (doc.errors.length > 0) throw doc.errors[0];
    const versions = readPnpmDocument(doc.toJS(), declared);
    if (versions.size >= best.size) best = versions;
  }
  return best;
}

function readPnpmDocument(doc: unknown, declared: Map<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  if (!isObj(doc)) return out;
  // v6 and later: importers['.']; v5 and earlier: top-level dependency sections.
  const importer = isObj(doc['importers']) && isObj(doc['importers']['.']) ? doc['importers']['.'] : doc;
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const deps = importer[section];
    if (!isObj(deps)) continue;
    for (const name of declared.keys()) {
      const v = pnpmVersion(deps[name]);
      if (v && !out.has(name)) out.set(name, v);
    }
  }
  return out;
}

/** bun.lock is JSON with trailing commas. */
function withoutTrailingCommas(text: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inString) {
      out += c;
      if (c === '\\') out += text[++i] ?? '';
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === ',' && /^\s*[}\]]/.test(text.slice(i + 1, i + 200))) {
      // dropped
    } else {
      out += c;
    }
  }
  return out;
}

function readBunText(text: string, declared: Map<string, string>): Map<string, string> {
  const lock: unknown = JSON.parse(withoutTrailingCommas(text));
  const out = new Map<string, string>();
  const packages = isObj(lock) && isObj(lock['packages']) ? lock['packages'] : null;
  for (const name of declared.keys()) {
    const entry = packages?.[name];
    const id = Array.isArray(entry) ? entry[0] : null;
    if (typeof id === 'string' && id.lastIndexOf('@') > 0) out.set(name, id.slice(id.lastIndexOf('@') + 1));
  }
  return out;
}

/**
 * Reads the app's lock file: the resolved version of every package declared
 * in package.json. A binary `bun.lockb` is not decoded (`binary: true`).
 */
export function readLock(rootOrReader: string | AppReader): LockInfo {
  const reader = readerOf(rootOrReader);
  const declared = declaredRanges(readPackageJson(reader));
  const file = LOCK_FILES.find((f) => reader.exists(f)) ?? null;
  const info: LockInfo = { file, binary: false, versions: new Map(), declared };
  if (!file) return info;
  if (file === 'bun.lockb') {
    info.binary = true;
    return info;
  }
  try {
    const text = reader.readText(file).replace(/^﻿/, '');
    if (file === 'yarn.lock') {
      info.versions = /^__metadata:/m.test(text) ? readYarnBerry(text, declared) : readYarnClassic(text, declared);
    } else if (file === 'pnpm-lock.yaml') {
      info.versions = readPnpm(text, declared);
    } else if (file === 'bun.lock') {
      info.versions = readBunText(text, declared);
    } else {
      info.versions = readNpm(text, declared);
    }
  } catch (e) {
    const json = file.endsWith('.json') || file === 'bun.lock';
    info.error = errorReason(e, json ? 'parse-json' : 'parse');
  }
  return info;
}
