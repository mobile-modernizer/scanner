import { readerOf, type AppReader } from './reader.ts';

/** The app's package.json as an object, or null when it is missing or not a JSON object. */
export function readPackageJson(rootOrReader: string | AppReader): Record<string, unknown> | null {
  const reader = readerOf(rootOrReader);
  if (!reader.exists('package.json')) return null;
  try {
    const v: unknown = JSON.parse(reader.readText('package.json'));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
