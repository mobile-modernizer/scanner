import type { ProjectModel } from './types.ts';

/** A version's numbers: major, minor, patch. */
export type VersionNumbers = [number, number, number];

/**
 * The numbers of a version written `major.minor.patch` (a leading `v` or `=`
 * allowed). Null for anything else: a range, a version with a pre-release or
 * build part (`0.77.0-rc.1`), a version with fewer parts. Such a version
 * cannot be judged.
 */
export function parseVersion(text: string): VersionNumbers | null {
  const m = /^=?v?(\d+)\.(\d+)\.(\d+)$/.exec(text.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Negative when `a` is older than `b`, zero when equal, positive when newer; by major, then minor, then patch. */
export function compareVersions(a: VersionNumbers, b: VersionNumbers): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** An exact version such as `0.88.1` or `0.89.0-rc.1`; ranges are not versions. */
export function exactVersion(spec: unknown): string | null {
  if (typeof spec !== 'string') return null;
  const m = /^=?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(spec.trim());
  return m ? m[1]! : null;
}

/**
 * The React Native version of the app and the file it was read from: the lock
 * file's version; without one, the exact version declared in package.json.
 * Null when neither gives a version (a range only, no lock file).
 */
export function reactNativeVersion(model: ProjectModel): { version: string; file: string } | null {
  const locked = model.lock?.versions.get('react-native');
  if (locked && model.lock?.file) return { version: locked, file: model.lock.file };
  const declared = exactVersion(model.lock?.declared.get('react-native'));
  return declared ? { version: declared, file: 'package.json' } : null;
}

/**
 * The React version of the app: the lock file's version of `react`; without
 * one, the exact version declared in package.json. Null when neither gives one.
 */
export function reactVersion(model: ProjectModel): string | null {
  const locked = model.lock?.versions.get('react');
  if (locked && model.lock?.file) return locked;
  return exactVersion(model.lock?.declared.get('react'));
}
