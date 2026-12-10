import { lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ExcludedEntry, NotChecked } from '../types.ts';
import { globMatch } from './glob.ts';
import { errorReason, isInside } from './reader.ts';

/** Extensions of the source files the scanner reads. */
export const SOURCE_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'];

/** JavaScript files above this size are not parsed (generated bundles, large data). */
export const MAX_SOURCE_BYTES = 1024 * 1024;

/** Folders excluded by default wherever they are. */
const EXCLUDED_ANYWHERE = new Set([
  'node_modules',
  'vendor',
  '.git',
  '.yarn',
  '__tests__',
  'e2e',
  'storybook',
  '.storybook',
  '__mocks__',
]);

/** Folders excluded by default, relative to the app root. */
const EXCLUDED_AT_ROOT = new Set(['ios/Pods', 'ios/build', 'android/build', 'android/app/build']);

/** File name patterns excluded by default: tests, stories and type declarations. */
const EXCLUDED_FILE_PATTERNS: { pattern: string; test: (name: string) => boolean }[] = [
  { pattern: '*.test.*', test: (n) => /\.test\.[^/]+$/.test(n) },
  { pattern: '*.spec.*', test: (n) => /\.spec\.[^/]+$/.test(n) },
  { pattern: '*.stories.*', test: (n) => /\.stories\.[^/]+$/.test(n) },
  { pattern: '*.d.ts', test: (n) => n.endsWith('.d.ts') },
];

/**
 * The default exclude that the folder at `rel` (relative to the app root)
 * falls under, as written in the report (`__tests__/`, `ios/Pods/`); null
 * when it is not excluded by default.
 */
export function defaultExcludeOfDir(rel: string): string | null {
  const name = rel.slice(rel.lastIndexOf('/') + 1);
  if (EXCLUDED_ANYWHERE.has(name)) return `${name}/`;
  if (EXCLUDED_AT_ROOT.has(rel)) return `${rel}/`;
  return null;
}

/** True when the folder at `rel` (relative to the app root) is excluded by default. */
export function isDefaultExcludedDir(rel: string): boolean {
  return defaultExcludeOfDir(rel) !== null;
}

/** Excluded entries by `what`; a default exclude before an ignore pattern written the same way. */
export function byWhat(a: ExcludedEntry, b: ExcludedEntry): number {
  return a.what < b.what ? -1 : a.what > b.what ? 1 : (a.config ? 1 : 0) - (b.config ? 1 : 0);
}

/** The first of `patterns` that the path matches; a folder is also tried with a final `/`. */
function makeIgnoreMatcher(patterns: string[]): (rel: string, isDir: boolean) => string | null {
  return (rel, isDir) => patterns.find((p) => globMatch(p, rel) || (isDir && globMatch(p, `${rel}/`))) ?? null;
}

export interface WalkResult {
  files: string[];
  /**
   * The files with one of the extensions that an ignore pattern left out, by
   * themselves or below a folder it matched (default excludes below such a
   * folder stay out), sorted.
   */
  ignoredFiles: string[];
  /**
   * One entry per default exclude or ignore pattern that skipped something,
   * sorted by `what`. A default exclude counts the folders and files it
   * skipped; an ignore pattern (`config: true`) counts the files with one of
   * the extensions that it left out, also below a folder it matched.
   */
  excluded: ExcludedEntry[];
  /** One note per folder that could not be listed. */
  notes: NotChecked[];
}

/** True when the folder `under` (relative to `root`) is reached without a symbolic link and lies inside the root. */
function reachable(root: string, under: string): boolean {
  if (under === '') return true;
  let path = root;
  for (const part of under.split('/')) {
    path = join(path, part);
    try {
      if (lstatSync(path).isSymbolicLink()) return false;
    } catch {
      return false;
    }
  }
  try {
    return isInside(realpathSync(root), realpathSync(path));
  } catch {
    return false;
  }
}

/**
 * Lists files below `under` (relative to `root`) whose extension is in
 * `extensions`, skipping default excludes and `extraIgnore` patterns (see
 * `globMatch`). A folder excluded by default is not entered; a folder that a
 * pattern matches is entered only to list its files in `ignoredFiles`.
 * Symbolic links are never followed. Paths are relative to `root`, `/`-separated, sorted.
 * A folder that cannot be listed gives a note.
 */
export function walkFiles(root: string, extensions: string[], extraIgnore: string[] = [], under = ''): WalkResult {
  const ignored = makeIgnoreMatcher(extraIgnore);
  const files: string[] = [];
  const ignoredFiles: string[] = [];
  const excluded = new Map<string, number>();
  // Per ignore pattern that matched a folder or a file: the files it left out.
  const leftOut = new Map<string, number>();
  const notes: NotChecked[] = [];
  const skip = (what: string): void => {
    excluded.set(what, (excluded.get(what) ?? 0) + 1);
  };
  const ignoreFile = (pattern: string, rel: string): void => {
    leftOut.set(pattern, (leftOut.get(pattern) ?? 0) + 1);
    ignoredFiles.push(rel);
  };

  // `inIgnored`: the pattern that matched this folder or one above it; the
  // files found there are left out by it, and default excludes are not counted.
  const visit = (relDir: string, inIgnored: string | null): void => {
    let entries;
    try {
      entries = readdirSync(relDir ? join(root, relDir) : root, { withFileTypes: true });
    } catch (e) {
      notes.push({ what: relDir || '.', reason: errorReason(e, 'list') });
      return;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const rel = relDir ? `${relDir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        const byDefault = defaultExcludeOfDir(rel);
        if (byDefault) {
          if (!inIgnored) skip(byDefault);
          continue;
        }
        if (inIgnored) {
          visit(rel, inIgnored);
          continue;
        }
        const pattern = ignored(rel, true);
        if (pattern) {
          if (!leftOut.has(pattern)) leftOut.set(pattern, 0);
          visit(rel, pattern);
          continue;
        }
        visit(rel, null);
      } else if (e.isFile()) {
        const dot = e.name.lastIndexOf('.');
        if (dot < 0 || !extensions.includes(e.name.slice(dot))) continue;
        const filePattern = EXCLUDED_FILE_PATTERNS.find((p) => p.test(e.name));
        if (filePattern) {
          if (!inIgnored) skip(filePattern.pattern);
          continue;
        }
        const pattern = inIgnored ?? ignored(rel, false);
        if (pattern) {
          ignoreFile(pattern, rel);
          continue;
        }
        files.push(rel);
      }
    }
  };

  const start = under.replace(/\/+$/, '');
  if (reachable(root, start)) visit(start, null);
  const entries: ExcludedEntry[] = [
    ...[...excluded].map(([what, count]) => ({ what, count })),
    ...[...leftOut].map(([what, count]): ExcludedEntry => ({ what, count, config: true })),
  ];
  return {
    files: files.sort(),
    ignoredFiles: ignoredFiles.sort(),
    excluded: entries.sort(byWhat),
    notes,
  };
}

/**
 * The app's own source files. JavaScript files larger than 1 MB are listed in
 * `tooLarge` instead of `files`: they are not parsed. A folder that cannot be
 * listed and a file whose size cannot be read give a note each.
 */
export function listSourceFiles(
  root: string,
  extraIgnore: string[],
): { files: string[]; excluded: ExcludedEntry[]; tooLarge: string[]; notes: NotChecked[] } {
  const { files, excluded, notes } = walkFiles(root, SOURCE_EXTENSIONS, extraIgnore);
  const kept: string[] = [];
  const tooLarge: string[] = [];
  for (const rel of files) {
    let size = 0;
    try {
      size = statSync(join(root, rel)).size;
    } catch (e) {
      notes.push({ what: rel, reason: errorReason(e, 'read') });
      continue;
    }
    (size > MAX_SOURCE_BYTES ? tooLarge : kept).push(rel);
  }
  return { files: kept, excluded, tooLarge, notes };
}
