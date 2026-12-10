#!/usr/bin/env node
// Command line: mm-scanner scan [path] [--root <dir>] [--format md,json,sarif]
//   [--out <dir>] [--fail-on high|medium] [--config <file>] [--no-code-text]
// Exit codes: 0 done; 1 a sure, non-accepted finding at or above --fail-on;
// 2 usage error; 3 unexpected error.

import { lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDirectoryPath as isDirectory, isInside, readConfigFile } from './model/reader.ts';
import { renderJson } from './report/json.ts';
import { countLine, renderMarkdown } from './report/markdown.ts';
import { renderSarif } from './report/sarif.ts';
import { scan } from './scan.ts';
import type { ConfigText, Rank, Report } from './types.ts';

const FORMATS = ['md', 'json', 'sarif'] as const;
type Format = (typeof FORMATS)[number];

const USAGE = `Usage: mm-scanner scan [path] [options]

Reads the code and settings of a React Native app and writes a report.
Reads only; makes no network calls.

Options:
  --root <dir>              the app folder, when [path] holds several apps
  --format <list>           comma-separated: md, json, sarif (default: md,json)
  --out <dir>               where to write the reports (default: ./mm-scanner-report)
  --fail-on <high|medium>   exit 1 when a sure finding of that rank or higher remains
  --config <file>           read the config from this file; the app's .mobile-modernizer.yml is not read
  --no-code-text            leave code text out of the evidence
  --help                    show this text
`;

export interface CliArgs {
  path: string;
  root?: string;
  formats: Format[];
  out: string;
  failOn?: 'high' | 'medium';
  /** A config file to read instead of the app's own, as given (relative to the folder the command runs in). */
  config?: string;
  noCodeText: boolean;
}

class UsageError extends Error {}

export function parseArgs(argv: string[]): CliArgs | 'help' {
  const args = [...argv];
  if (args.includes('--help') || args.includes('-h')) return 'help';
  const command = args.shift();
  if (command !== 'scan') throw new UsageError(command ? `unknown command: ${command}` : 'missing command');

  const parsed: CliArgs = { path: '.', formats: ['md', 'json'], out: 'mm-scanner-report', noCodeText: false };
  let pathSeen = false;
  const value = (flag: string): string => {
    const v = args.shift();
    if (v === undefined || v.startsWith('--')) throw new UsageError(`${flag} needs a value`);
    return v;
  };
  while (args.length > 0) {
    const a = args.shift()!;
    switch (a) {
      case '--root':
        parsed.root = value(a);
        break;
      case '--out':
        parsed.out = value(a);
        break;
      case '--format': {
        const list = value(a).split(',').map((s) => s.trim()).filter(Boolean);
        for (const f of list) {
          if (!(FORMATS as readonly string[]).includes(f)) throw new UsageError(`unknown format: ${f}`);
        }
        if (list.length === 0) throw new UsageError('--format needs at least one format');
        parsed.formats = [...new Set(list as Format[])];
        break;
      }
      case '--fail-on': {
        const v = value(a);
        if (v !== 'high' && v !== 'medium') throw new UsageError('--fail-on must be high or medium');
        parsed.failOn = v;
        break;
      }
      case '--config':
        parsed.config = value(a);
        break;
      case '--no-code-text':
        parsed.noCodeText = true;
        break;
      default:
        if (a.startsWith('-')) throw new UsageError(`unknown option: ${a}`);
        if (pathSeen) throw new UsageError(`unexpected argument: ${a}`);
        parsed.path = a;
        pathSeen = true;
    }
  }
  return parsed;
}

/** True when the report holds a sure, non-accepted finding at or above `failOn`. */
export function shouldFail(report: Report, failOn: 'high' | 'medium'): boolean {
  const ranks: Rank[] = failOn === 'high' ? ['high'] : ['high', 'medium'];
  return report.findings.some((f) => f.confidence === 'sure' && ranks.includes(f.rank));
}

/**
 * What the SARIF report puts before each file: the app root's path relative to
 * the folder the command runs in, with a final `/`, when the app lies inside
 * that folder (both as real paths); empty when they are the same folder or
 * when the app lies elsewhere. A path of the machine is never written.
 */
export function sarifBase(appRoot: string, cwd: string = process.cwd()): string {
  let realApp: string;
  let realCwd: string;
  try {
    realApp = realpathSync(appRoot);
    realCwd = realpathSync(cwd);
  } catch {
    return '';
  }
  if (!isInside(realCwd, realApp)) return '';
  const rel = relative(realCwd, realApp).split(sep).join('/');
  return rel === '' ? '' : `${rel}/`;
}

/** True when anything is at the absolute path `p`, a link that leads nowhere included. */
function exists(p: string): boolean {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

export function main(argv: string[]): number {
  let args: CliArgs | 'help';
  try {
    args = parseArgs(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    // One line, so that a build log shows what was wrong; --help gives the usage.
    process.stderr.write(`mm-scanner: ${e.message} (see --help)\n`);
    return 2;
  }
  if (args === 'help') {
    process.stdout.write(USAGE);
    return 0;
  }

  const start = resolve(args.path);
  if (!isDirectory(start)) {
    process.stderr.write(`mm-scanner: not a folder: ${args.path}\n`);
    return 2;
  }

  if (args.root !== undefined && !isDirectory(resolve(start, args.root))) {
    process.stderr.write(`mm-scanner: --root is not a folder: ${args.root}\n`);
    return 2;
  }

  const out = resolve(args.out);
  // Something at that path that is not a folder (a file, a link to no folder): nothing is written.
  if (exists(out) && !isDirectory(out)) {
    process.stderr.write('mm-scanner: --out must name a folder (see --help)\n');
    return 2;
  }

  let config: { name: string; source: ConfigText } | undefined;
  if (args.config !== undefined) {
    // The file is named by its base name only: a path of the machine is never printed or written.
    const given = readConfigFile(args.config);
    if ('reason' in given) {
      process.stderr.write(`mm-scanner: --config: cannot read ${given.name} (see --help)\n`);
      return 2;
    }
    config = given;
  }

  const report = scan({ root: start, rootOverride: args.root, noCodeText: args.noCodeText, config });
  mkdirSync(out, { recursive: true });
  const written: string[] = [];
  for (const format of args.formats) {
    const file = `report.${format}`;
    const text =
      format === 'md'
        ? renderMarkdown(report)
        : format === 'json'
          ? renderJson(report)
          : renderSarif(report, { base: sarifBase(resolve(start, report.app.root)) });
    writeFileSync(join(out, file), text);
    written.push(`${format}: ${join(args.out, file)}`);
  }
  // The count line and the files written; the maker line stands only in report.md.
  process.stdout.write([countLine(report), ...written].map((line) => `${line}\n`).join(''));
  return args.failOn && shouldFail(report, args.failOn) ? 1 : 0;
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  let code: number;
  try {
    code = main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`mm-scanner: unexpected error: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
    code = 3;
  }
  process.exitCode = code;
}
