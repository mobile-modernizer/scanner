import { posix } from 'node:path';
import type { AliasInfo, BabelNode, ImportGraph, ParsedFile } from '../types.ts';
import { aliasCandidates } from './aliases.ts';
import { moduleExportName, requiredModule } from './util.ts';

/** Extensions tried for an import without one, in Metro's default order. */
const RESOLVE_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'];
/**
 * Platform variants tried after the plain file. The scan covers both
 * platforms, so the plain file wins where Metro would pick a platform file.
 */
const PLATFORM_SUFFIXES = ['', '.native', '.ios', '.android'];

interface Binding {
  source: string;
  name: string;
}


/** The names a file imports at its top level: ES imports and `const … = require('…')`. */
function collectBindings(file: ParsedFile): Map<string, Binding> {
  const out = new Map<string, Binding>();
  for (const stmt of file.program.body) {
    if (stmt.type === 'ImportDeclaration') {
      const source = stmt.source.value;
      for (const s of stmt.specifiers) {
        if (s.type === 'ImportDefaultSpecifier') out.set(s.local.name, { source, name: 'default' });
        else if (s.type === 'ImportNamespaceSpecifier') out.set(s.local.name, { source, name: '*' });
        else out.set(s.local.name, { source, name: moduleExportName(s.imported) });
      }
    } else if (stmt.type === 'VariableDeclaration') {
      for (const d of stmt.declarations) {
        const source = requiredModule(d.init);
        if (source === null) continue;
        if (d.id.type === 'Identifier') {
          out.set(d.id.name, { source, name: '*' });
        } else if (d.id.type === 'ObjectPattern') {
          for (const p of d.id.properties) {
            if (p.type === 'ObjectProperty' && !p.computed && p.value.type === 'Identifier') {
              out.set(p.value.name, { source, name: moduleExportName(p.key) });
            }
          }
        }
      }
    }
  }
  return out;
}

export function buildImportGraph(
  sourceFiles: string[],
  ast: (rel: string) => ParsedFile | null,
  aliases: AliasInfo = { rules: [], roots: [], files: [] },
): ImportGraph {
  const known = new Set(sourceFiles);
  const bindings = new Map<string, Map<string, Binding>>();

  const bindingsOf = (rel: string): Map<string, Binding> => {
    let b = bindings.get(rel);
    if (!b) {
      const file = ast(rel);
      b = file ? collectBindings(file) : new Map();
      bindings.set(rel, b);
    }
    return b;
  };

  /** The app file a path relative to the app root stands for: as written, with an extension, as a platform file, or as a folder's index. */
  const resolvePath = (base: string): string | null => {
    if (base.startsWith('../') || base === '..') return null;
    const tries: string[] = [base];
    // TypeScript projects often import `./x.js` for the file `./x.ts`.
    const jsExt = /\.(m|c)?jsx?$/.exec(base);
    if (jsExt) {
      const stem = base.slice(0, -jsExt[0].length);
      tries.push(`${stem}.ts`, `${stem}.tsx`);
    }
    const stem = base === '.' ? '' : base;
    for (const dirOrFile of [stem, stem ? `${stem}/index` : 'index']) {
      for (const suffix of PLATFORM_SUFFIXES) {
        for (const ext of RESOLVE_EXTENSIONS) tries.push(`${dirOrFile}${suffix}${ext}`);
      }
    }
    return tries.find((t) => known.has(t)) ?? null;
  };

  const isRelative = (source: string): boolean =>
    source.startsWith('./') || source.startsWith('../') || source === '.' || source === '..';

  const resolveImport = (fromRel: string, source: string): string | null => {
    if (isRelative(source)) return resolvePath(posix.normalize(posix.join(posix.dirname(fromRel), source)));
    if (source.startsWith('/')) return null;
    // A name that no alias or root folder leads to a file of the app is a package.
    for (const candidate of aliasCandidates(aliases, source)) {
      const file = resolvePath(candidate);
      if (file !== null) return file;
    }
    return null;
  };

  const importedName = (fromRel: string, localName: string): { from: string | null; name: string; pkg?: string } => {
    const b = bindingsOf(fromRel).get(localName);
    if (!b) return { from: fromRel, name: localName };
    if (isRelative(b.source)) return { from: resolveImport(fromRel, b.source), name: b.name };
    const file = resolveImport(fromRel, b.source);
    if (file !== null) return { from: file, name: b.name };
    return { from: null, name: b.name, pkg: b.source };
  };

  return { resolveImport, importedName };
}
