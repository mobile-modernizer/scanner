import { join, resolve } from 'node:path';
import { isDefaultExcludedDir } from './files.ts';
import { readPackageJson } from './package-json.ts';
import type { NotChecked } from '../types.ts';
import { createReader } from './reader.ts';

const MAX_DEPTH = 4;

/** True when the folder's package.json depends on react-native (dependencies or devDependencies). */
export function dependsOnReactNative(dir: string): boolean {
  const pkg = readPackageJson(dir);
  return ['dependencies', 'devDependencies'].some((field) => {
    const deps = pkg?.[field];
    return !!deps && typeof deps === 'object' && 'react-native' in deps;
  });
}

/**
 * Finds the app root. `rootOverride` (relative to `start`) wins. Otherwise the
 * start folder when it is an app; otherwise the apps found below it, down to
 * depth 4, without looking inside an app already found. One app → its root;
 * none or several → the candidates (relative to `start`), so the caller can
 * ask for --root instead of guessing. A folder that cannot be listed is not
 * looked into and gives a note in `notes` (named relative to `start`).
 */
export function locateApp(
  start: string,
  rootOverride?: string,
  notes: NotChecked[] = [],
): { root: string } | { candidates: string[] } {
  const base = resolve(start);
  if (rootOverride !== undefined) return { root: resolve(base, rootOverride) };
  if (dependsOnReactNative(base)) return { root: base };

  // The folders below `start` are read through a reader of `start`; a folder
  // that cannot be listed is not looked into, and the reader notes it.
  const reader = createReader(base, notes);
  const candidates: string[] = [];
  const visit = (rel: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    for (const e of reader.list(rel)) {
      if (e.kind !== 'folder') continue;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (isDefaultExcludedDir(childRel)) continue;
      if (dependsOnReactNative(join(base, childRel))) candidates.push(childRel);
      else visit(childRel, depth + 1);
    }
  };
  visit('', 1);
  candidates.sort();
  return candidates.length === 1 ? { root: join(base, candidates[0]!) } : { candidates };
}
