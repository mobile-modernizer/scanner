import { posix } from 'node:path';
import type { CheckId, Evidence, Finding, ProjectModel } from '../types.ts';

/**
 * In an Expo app with its own native folders, the native files are what
 * builds; a team that regenerates them with `expo prebuild` writes them anew
 * from the Expo config. Null for any other app.
 */
function expoConfigOfNativeApp(model: ProjectModel): string | null {
  if (model.kind !== 'expo-with-native' || !model.expo) return null;
  return posix.basename(model.expo.file);
}

/**
 * The sentence that ends such a fix; `file` is the Expo config's base name.
 * An Expo config has no key of its own for the iOS deployment target: the
 * `expo-build-properties` config plugin sets it when the native folders are
 * generated.
 */
export function prebuildSentence(file: string, check?: CheckId): string {
  if (check === 'ios-deployment-target') {
    return `If your team regenerates ios and android with expo prebuild, set ios.deploymentTarget of the expo-build-properties plugin in ${file} too.`;
  }
  return `If your team regenerates ios and android with expo prebuild, make the same change in ${file} too.`;
}

/**
 * The findings, each whose places are all native files (under `ios/` or
 * `android/`) with the prebuild sentence at the end of its fix. A place in
 * the Expo config itself is left out of that test: the native files are
 * still what builds.
 */
export function withPrebuildSentence(model: ProjectModel, findings: Finding[]): Finding[] {
  const file = expoConfigOfNativeApp(model);
  if (file === null) return findings;
  const expoFile = model.expo!.file;
  return findings.map((f) => {
    const places = f.evidence.filter((e) => e.file !== expoFile);
    const native = places.length > 0 && places.every((e) => e.file.startsWith('ios/') || e.file.startsWith('android/'));
    return native ? { ...f, fix: `${f.fix} ${prebuildSentence(file, f.check)}` } : f;
  });
}

/**
 * The Expo config's `orientation` as a place of a native orientation lock in
 * an Expo app with native folders: only when the config is read statically
 * and its value is the locked orientation itself (`portrait` or `landscape`).
 */
export function expoOrientationPlace(model: ProjectModel, locked: string): Evidence[] {
  if (expoConfigOfNativeApp(model) === null) return [];
  const o = model.expo!.values.orientation;
  if (!o || (o.value !== 'portrait' && o.value !== 'landscape') || o.value !== locked) return [];
  return [{ file: o.file, line: o.line, setting: o.setting, value: o.value }];
}

/** The Expo config's static `newArchEnabled: false` as a place, in an Expo app with native folders. */
export function expoNewArchPlace(model: ProjectModel): Evidence[] {
  if (expoConfigOfNativeApp(model) === null) return [];
  const n = model.expo!.values.newArchEnabled;
  if (!n || n.value !== false) return [];
  return [{ file: n.file, line: n.line, setting: n.setting, value: 'false' }];
}
