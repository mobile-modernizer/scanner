import type { Report } from '../types.ts';

/** The JSON report (formatVersion 1), the source of truth for every other format. */
export function renderJson(report: Report): string {
  return JSON.stringify(report, null, 2) + '\n';
}
