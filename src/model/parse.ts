import { parse as babelParse, type ParserOptions, type ParserPlugin } from '@babel/parser';
import { parse as hermesParse } from 'hermes-parser';
import type { File } from '@babel/types';
import type { ParseFailure, ParsedFile } from '../types.ts';
import { errorReason } from './reader.ts';

const BABEL_OPTIONS: ParserOptions = {
  sourceType: 'unambiguous',
  allowReturnOutsideFunction: true,
  allowImportExportEverywhere: true,
  errorRecovery: false,
};

/**
 * Babel plugin sets to try, in order, by file extension. TypeScript files get
 * the TypeScript plugin (with JSX for .tsx; a .ts file is tried without JSX
 * first, since `<T>x` is a type assertion there). Other files may hold Flow:
 * Flow + JSX first, then JSX only; hermes-parser is the last resort for Flow
 * syntax that Babel does not know.
 */
function babelAttempts(rel: string): ParserPlugin[][] {
  if (rel.endsWith('.tsx')) return [['typescript', 'jsx']];
  if (rel.endsWith('.ts')) return [['typescript'], ['typescript', 'jsx']];
  return [['flow', 'jsx'], ['jsx']];
}

/**
 * Decorator plugins the parser offers, tried in this order when a plugin set
 * fails: the legacy (TypeScript `experimentalDecorators` / MobX style) form
 * first, which also accepts parameter decorators, then the standard proposal.
 */
const DECORATOR_PLUGINS: ParserPlugin[] = ['decorators-legacy', 'decorators'];

function isTypeScript(rel: string): boolean {
  return rel.endsWith('.ts') || rel.endsWith('.tsx');
}

/**
 * Parses one source file. A byte order mark is removed first; CRLF counts as
 * one line break. On failure, `error` is the reason for the note, made from
 * the first attempt's error.
 */
export function parseFile(rel: string, text: string): ParsedFile | ParseFailure {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let firstError: { error: unknown } | undefined;

  const attempts = babelAttempts(rel);
  // The same plugin sets again with decorators switched on.
  for (const decorators of DECORATOR_PLUGINS) attempts.push(...babelAttempts(rel).map((p) => [...p, decorators]));

  for (const plugins of attempts) {
    try {
      const file = babelParse(clean, { ...BABEL_OPTIONS, plugins });
      return { rel, program: file.program, text: clean, parser: 'babel' };
    } catch (e) {
      firstError ??= { error: e };
    }
  }

  if (!isTypeScript(rel)) {
    try {
      const file = hermesParse(clean, {
        babel: true,
        sourceType: 'unambiguous',
        allowReturnOutsideFunction: true,
      }) as File;
      return { rel, program: file.program, text: clean, parser: 'hermes' };
    } catch (e) {
      firstError ??= { error: e };
    }
  }

  return { rel, error: firstError ? errorReason(firstError.error, 'parse') : 'could not parse: unknown parser error' };
}
