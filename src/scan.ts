import { relative, resolve, sep } from 'node:path';
import scannerPackage from '../package.json' with { type: 'json' };
import { ALL_CHECKS } from './checks/index.ts';
import { withPrebuildSentence } from './checks/expo-note.ts';
import { designKeyEntry } from './checks/ios-design-compat-key.ts';
import { sceneDeclaration } from './checks/ios-scene-lifecycle-missing.ts';
import { locateApp } from './model/locate.ts';
import { applyConfig, configAfterScan, loadConfig, parseConfig } from './config.ts';
import { buildModel } from './model/model.ts';
import { createReader, errorReason } from './model/reader.ts';
import { usedTextComponents } from './model/text-components.ts';
import { STORE_DATES } from './store-dates.ts';
import { parseVersion, reactNativeVersion } from './version.ts';
import type {
  Confidence,
  Finding,
  InventoryItem,
  NotChecked,
  ProjectModel,
  Rank,
  Report,
  ReportStoreDate,
  ScanOptions,
  StoreDateId,
} from './types.ts';

const RANK_ORDER: Record<Rank, number> = { high: 0, medium: 1, low: 2 };
const CONFIDENCE_ORDER: Record<Confidence, number> = { sure: 0, 'check-by-hand': 1 };

/**
 * The React Native version as the version checks read it: the lock file's,
 * otherwise the exact version of package.json, and only when it is a plain
 * `major.minor.patch`; otherwise null.
 */
function readableReactNative(model: ProjectModel): string | null {
  const rn = reactNativeVersion(model);
  return rn && parseVersion(rn.version) ? rn.version : null;
}

export function compareFindings(a: Finding, b: Finding): number {
  return (
    RANK_ORDER[a.rank] - RANK_ORDER[b.rank] ||
    CONFIDENCE_ORDER[a.confidence] - CONFIDENCE_ORDER[b.confidence] ||
    (a.check < b.check ? -1 : a.check > b.check ? 1 : 0) ||
    (a.evidence[0]?.file ?? '').localeCompare(b.evidence[0]?.file ?? '') ||
    (a.evidence[0]?.line ?? 0) - (b.evidence[0]?.line ?? 0)
  );
}

function countFindings(findings: Finding[]): Record<Rank, Record<Confidence, number>> {
  const counts: Record<Rank, Record<Confidence, number>> = {
    high: { sure: 0, 'check-by-hand': 0 },
    medium: { sure: 0, 'check-by-hand': 0 },
    low: { sure: 0, 'check-by-hand': 0 },
  };
  for (const f of findings) counts[f.rank][f.confidence]++;
  return counts;
}

function withoutCodeText(f: Finding): Finding {
  return { ...f, evidence: f.evidence.map(({ text: _text, ...e }) => e) };
}

/** What the app has that a store date is about, for example `targets API 36`; null when it cannot be read. */
function appForStoreDate(id: StoreDateId, model: ProjectModel | null): string | null {
  if (id === 'play-target-36' || id === 'play-target-37') {
    const sdk = model?.android?.targetSdk;
    return sdk?.resolved && sdk.value !== null ? `targets API ${sdk.value}` : null;
  }
  if (id === 'play-16kb') {
    // The version the 16 KB check judges, only when the scan can read it; the
    // finding's title says when it could not.
    const rn = model ? readableReactNative(model) : null;
    return rn ? `React Native ${rn}` : null;
  }
  if (id === 'apple-sdk-27') {
    const target = model?.ios?.setting('IPHONEOS_DEPLOYMENT_TARGET');
    return target?.resolved && target.values.length === 1 ? `deployment target iOS ${target.values[0]}` : null;
  }
  if (id === 'apple-scene') {
    // As the scene check reads it. A configuration given only in code by the
    // app delegate fits neither text, so nothing is said.
    const declaration = model ? sceneDeclaration(model) : null;
    if (declaration === 'declared') return 'scene configuration declared';
    if (declaration === 'absent' || declaration === 'no-configuration') return 'no scene configuration';
    return null;
  }
  if (id === 'apple-design-key') {
    // As the Liquid Glass check reads it; a value other than true or false says nothing.
    const entry = model ? designKeyEntry(model) : undefined;
    if (entry === null) return 'opt-out key not set';
    if (entry?.value === true) return 'opt-out key set';
    if (entry?.value === false) return 'opt-out key set to false';
    return null;
  }
  return null;
}

/** Every store date, with what the app has and the ids of the findings and the accepted findings that concern it. */
function storeDates(model: ProjectModel | null, findings: Finding[], accepted: Finding[]): ReportStoreDate[] {
  return STORE_DATES.map((d) => ({
    ...d,
    app: appForStoreDate(d.id, model),
    findings: findings.filter((f) => f.storeDate === d.id).map((f) => f.id),
    accepted: accepted.filter((f) => f.storeDate === d.id).map((f) => f.id),
  }));
}

function emptyReport(now: Date): Report {
  return {
    formatVersion: 1,
    scanner: { name: scannerPackage.name, version: scannerPackage.version, checks: [] },
    scannedAt: now.toISOString(),
    app: { root: '.', kind: 'unknown', platforms: [], reactNative: null },
    summary: { counts: countFindings([]), filesRead: 0, excluded: [] },
    storeDates: storeDates(null, [], []),
    findings: [],
    accepted: [],
    notChecked: [],
    inventory: [],
    staleConfig: [],
    config: { file: null, textComponents: [], ignore: [] },
  };
}

/** Scans the app at or below `opts.root` and returns the report. Reads only; writes nothing. */
export function scan(opts: ScanOptions): Report {
  const now = opts.now ?? new Date();
  const start = resolve(opts.root);
  const report = emptyReport(now);
  // A config file given on the command line is named by its base name only.
  const given = opts.config ? { commandLineFile: opts.config.name } : {};
  report.config = { ...report.config, ...given };

  // Notes made while the app is located (a folder that cannot be listed).
  const locateNotes: NotChecked[] = [];
  const located = locateApp(start, opts.rootOverride, locateNotes);
  if ('candidates' in located) {
    report.notChecked.push({
      what: 'app',
      reason:
        located.candidates.length > 0
          ? `several apps found, use --root: ${located.candidates.join(', ')}`
          : 'no React Native app found (no package.json depending on react-native)',
    });
    report.notChecked = onceEach([...report.notChecked, ...locateNotes]);
    return report;
  }

  // The config file is read before the model is built: its ignore patterns
  // and text components change what the model holds. Its reader keeps its
  // notes to itself; loadConfig gives every note about the file. A file given
  // on the command line takes the place of the app's own, which is not read.
  const loaded = opts.config
    ? parseConfig(opts.config.source, opts.config.name)
    : loadConfig(createReader(located.root));
  const model = buildModel({ root: located.root }, loaded.config);
  // Every source file is parsed up front, so that a file no parser can read
  // is listed under "not checked" whichever checks run.
  let filesRead = 0;
  for (const rel of model.sourceFiles) if (model.ast(rel)) filesRead++;

  const found: Finding[] = [];
  const checkNotChecked: NotChecked[] = [];
  const inventory: InventoryItem[] = [];
  for (const check of ALL_CHECKS) {
    report.scanner.checks.push(check.id);
    try {
      const r = check.run(model);
      found.push(...r.findings);
      checkNotChecked.push(...r.notChecked);
      inventory.push(...r.inventory);
    } catch (e) {
      checkNotChecked.push({ what: check.id, reason: errorReason(e, 'check') });
    }
  }
  found.sort(compareFindings);
  // Accepted places are marked before anything is counted: an accepted
  // finding is not counted, and is listed apart beside its store date.
  const { findings, accepted, stale } = applyConfig(withPrebuildSentence(model, found), model.config);
  const afterScan = configAfterScan(model.config, usedTextComponents(model), model.excluded);

  report.app = {
    root: relative(start, model.root).split(sep).join('/') || '.',
    kind: model.kind,
    platforms: model.platforms,
    reactNative: readableReactNative(model),
  };
  report.summary = { counts: countFindings(findings), filesRead, excluded: model.excluded };
  report.storeDates = storeDates(model, findings, accepted);
  report.inventory = inventory;
  const roots = [model.root, model.realRoot];
  const clean = withoutRoot(roots);
  report.findings = findings.map((f) => cleanFinding(f, roots, opts.noCodeText));
  report.accepted = accepted.map((f) => cleanFinding(f, roots, opts.noCodeText));
  report.staleConfig = [...loaded.stale, ...afterScan.stale, ...stale];
  report.config = { ...afterScan.applied, ...given };
  report.notChecked = onceEach([...locateNotes, ...loaded.notChecked, ...model.notChecked, ...checkNotChecked].map((n) => ({ what: clean(n.what), reason: clean(n.reason) })));
  return report;
}

/**
 * A function that replaces every absolute form of the app root (as given,
 * and its real path) by `.`: the last guard that no text of a report names a
 * place of the machine. The longer form is replaced first, so that a path
 * that holds the other is not left half replaced.
 */
function withoutRoot(roots: string[]): (text: string) => string {
  const forms = [...new Set(roots)].filter((r) => r !== '' && r !== '/').sort((a, b) => b.length - a.length);
  return (text) => forms.reduce((t, form) => t.split(form).join('.'), text);
}

/**
 * A finding as the report holds it: in each place, the file, the value and
 * the code line with every absolute form of the app root (`roots`) replaced
 * by `.`; with `noCodeText`, the places hold no code line.
 */
export function cleanFinding(f: Finding, roots: string[], noCodeText = false): Finding {
  const clean = withoutRoot(roots);
  return {
    ...f,
    evidence: (noCodeText ? withoutCodeText(f) : f).evidence.map((e) => ({
      ...e,
      file: clean(e.file),
      ...(e.value !== undefined ? { value: clean(e.value) } : {}),
      ...(e.text !== undefined ? { text: clean(e.text) } : {}),
    })),
  };
}

/** The notes, each `what` and `reason` kept once, in the order first given. */
function onceEach(notes: NotChecked[]): NotChecked[] {
  const seen = new Set<string>();
  return notes.filter((n) => {
    const key = `${n.what}\n${n.reason}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
