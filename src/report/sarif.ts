// The SARIF 2.1.0 report (report.sarif), made from the JSON report alone: it
// reads no file and no model. Code scanning shows one location per result,
// so each place of a finding is a result of its own. The finding's id goes
// into `properties`, not into `partialFingerprints`: the places of one
// finding share it, and a reader that honours fingerprints would fold them
// into one.

import { ALL_CHECKS } from '../checks/index.ts';
import type { CheckId, Evidence, Finding, Rank, Report } from '../types.ts';
import { WEBSITE } from '../website.ts';
import { oneLine } from './md-text.ts';

/** The name of each check, as a SARIF rule's short description. */
export const RULE_NAMES: Record<CheckId, string> = {
  'ios-orientation-locked': 'iOS orientations limited to one',
  'large-screen-locked': 'Locks that keep the app from rotating or resizing',
  'orientation-code-outdated': 'Code that locks or sets the orientation',
  'size-read-once': 'Screen size read once',
  'font-scaling-off': 'Text scaling switched off',
  'font-size-capped': 'Text size limits below 2×',
  'tappable-unlabelled': 'Tappable elements without a role or a label',
  'react-native-version': 'React Native version and the maintained series',
  'ios-scene-lifecycle-missing': 'UIKit scene life cycle not declared',
  'ios-design-compat-key': 'UIDesignRequiresCompatibility set',
  'ios-deployment-target': 'iOS deployment target below 15',
  'android-target-sdk': 'Android target SDK below 36',
  'android-edge-to-edge-opt-out': 'Opt-out of edge-to-edge on Android',
  'android-restarts-on-resize': 'Activity restarts when the window changes',
  'new-architecture-off': 'New Architecture switched off',
  'android-16kb-react-native': "React Native's Android libraries and 16 KB pages",
  'android-16kb-library': 'Libraries and 16 KB pages',
  'android-16kb-packaging': 'Packaging and 16 KB pages',
};

/** A sure finding's level by rank. A check-by-hand finding is always `note`: the scan is not sure of it. */
const LEVEL: Record<Rank, 'error' | 'warning' | 'note'> = { high: 'error', medium: 'warning', low: 'note' };

/** `path` with each of its parts percent-encoded. */
function uri(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

function message(f: Finding, e: Evidence): string {
  let text = `${f.title}. ${f.explanation} Fix: ${f.fix}`;
  if (f.confidence === 'check-by-hand') text = `Check by hand: ${text}`;
  if (e.value !== undefined) text += ` At this place: ${e.value}.`;
  // One line of plain text, invisible characters written as \u escapes.
  return oneLine(text);
}

function result(f: Finding, e: Evidence, base: string): Record<string, unknown> {
  const physicalLocation: Record<string, unknown> = { artifactLocation: { uri: uri(`${base}${e.file}`) } };
  if (e.line !== undefined) physicalLocation['region'] = { startLine: e.line };
  return {
    ruleId: f.check,
    level: f.confidence === 'sure' ? LEVEL[f.rank] : 'note',
    message: { text: message(f, e) },
    locations: [{ physicalLocation }],
    properties: {
      findingId: f.id,
      confidence: f.confidence,
      rank: f.rank,
      ...(f.storeDate !== undefined ? { storeDate: f.storeDate } : {}),
    },
  };
}

/**
 * The SARIF report: one run, one result for each place of a finding that the
 * team did not accept, in the order of the findings. Accepted findings give
 * no result. `options.base` is put before every file: `''`, or a relative
 * folder that ends in `/` (the app's folder, seen from where the command ran).
 */
export function renderSarif(report: Report, options: { base: string }): string {
  const results: Record<string, unknown>[] = [];
  const withResults = new Set<CheckId>();
  for (const f of report.findings) {
    for (const e of f.evidence) {
      if (e.accepted) continue;
      results.push(result(f, e, options.base));
      withResults.add(f.check);
    }
  }
  const order = ALL_CHECKS.map((c) => c.id);
  const position = (id: CheckId): number => (order.includes(id) ? order.indexOf(id) : order.length);
  const rules = [...withResults]
    .sort((a, b) => position(a) - position(b) || (a < b ? -1 : a > b ? 1 : 0))
    .map((id) => ({ id, shortDescription: { text: RULE_NAMES[id] } }));
  const log = {
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: report.scanner.name,
            version: report.scanner.version,
            informationUri: WEBSITE,
            rules,
          },
        },
        results,
      },
    ],
  };
  return `${JSON.stringify(log, null, 2)}\n`;
}
