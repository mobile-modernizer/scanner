import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import type { ConfigText, NotChecked } from '../types.ts';
import { clip, firstLine } from './util.ts';

/** At most this many characters of a path as written in the app's files are shown in a note. */
const MAX_PATH_TEXT = 80;
/** At most this many characters of an error's first line are shown in a note. */
const MAX_ERROR_TEXT = 120;
/** A config file above this size is not read. */
export const MAX_CONFIG_BYTES = 1024 * 1024;

/** Thrown by the reader for a path it refuses; the refusal has already been noted. */
export class ReadRefused extends Error {
  readonly note: NotChecked;
  constructor(note: NotChecked) {
    super(note.reason);
    this.note = note;
  }
}

/** What failed: reading a file, listing a folder, parsing a file (JSON or another format), or running a check. */
export type Failure = 'read' | 'list' | 'parse' | 'parse-json' | 'check';

/** The error's `code` when it is a system error code (`EACCES`, `ENOENT`, `EISDIR`). */
function errorCode(e: unknown): string | null {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code : null;
}

/** True for an error of the file system: it carries a system error code and the call that failed. */
function isFileSystemError(e: unknown): boolean {
  return errorCode(e) !== null && typeof (e as { syscall?: unknown }).syscall === 'string';
}

/**
 * The reason of a note for an error. No reason holds the error's message,
 * which may name a path of the machine or quote a file's text: a read or a
 * listing names the system error code; a JSON file that cannot be parsed
 * says so in fixed words; another parser's message and a check's error give
 * their first line, without a `:` at its end, cut to 120 characters. A
 * file-system error met while parsing is a read failure. A `RangeError` (a
 * stack too deep) is said as `too deeply nested`.
 */
export function errorReason(e: unknown, failure: Failure): string {
  if (e instanceof ReadRefused) return e.note.reason;
  if (failure === 'check') return `check failed: ${clip(quoted(e), MAX_ERROR_TEXT)}`;
  if (failure === 'list') return `could not list: ${errorCode(e) ?? 'unreadable'}`;
  if (failure === 'read' || isFileSystemError(e)) {
    if (e instanceof RangeError) return 'could not read: too deeply nested';
    return `could not read: ${errorCode(e) ?? 'unreadable'}`;
  }
  if (e instanceof RangeError) return 'could not parse: too deeply nested';
  if (failure === 'parse-json') return 'could not parse: not valid JSON';
  return `could not parse: ${clip(quoted(e), MAX_ERROR_TEXT)}`;
}

/** The first line of an error's message as a note quotes it: without a `:` and spaces at its end. */
function quoted(e: unknown): string {
  return firstLine(e).replace(/\s*:\s*$/, '');
}

/** An entry of a folder, as listed. */
export interface FolderEntry {
  name: string;
  kind: 'file' | 'folder' | 'link' | 'other';
}

/**
 * The one way the scanner reads the scanned app. Every path is relative to
 * the app's root. A path that leaves the root, and a file whose real path
 * lies outside the root's real path (a symbolic link that leads out of the
 * app), are refused: a note is added and the file counts as absent.
 */
export interface AppReader {
  /** The app root, absolute, as given. */
  readonly root: string;
  /** The app root's real path. */
  readonly realRoot: string;
  /** The absolute path of `rel` when it may be read; null when it is absent or refused (a refusal is noted). */
  allowed(rel: string): string | null;
  /** True when `rel` was refused. */
  refused(rel: string): boolean;
  /** True when a file or folder is at `rel` and may be read. */
  exists(rel: string): boolean;
  /** True when a folder is at `rel` and may be read. */
  isDirectory(rel: string): boolean;
  /** The entries of the folder at `rel`, sorted by name; none, with a note, when it cannot be listed. */
  list(rel: string): FolderEntry[];
  /** The size in bytes of the file at `rel`; null when it is absent, refused or its size cannot be read. */
  size(rel: string): number | null;
  /** The file at `rel` as UTF-8 text. Throws `ReadRefused` for a refused path and the file system's error otherwise. */
  readText(rel: string): string;
  /**
   * The path that evidence and notes give for the file at `rel`: its real
   * path relative to the real path of the app's root, `/`-separated, so that
   * it never begins with `..` and is never absolute, however `rel` was
   * written. Null when `rel` is absent or refused.
   */
  evidencePath(rel: string): string | null;
}

/** True when `path` is `dir` or lies below it. */
export function isInside(dir: string, path: string): boolean {
  const r = relative(dir, path);
  return r === '' || (r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r));
}

/** True when a folder is at the absolute path `p`, following symbolic links. */
export function isDirectoryPath(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * A config file given by path (`--config`), read directly and not through an
 * app's reader; a relative path is relative to the folder the process runs
 * in. The file is named by its base name only, never by a path of the
 * machine. A file larger than 1 MB is not read; its text is then left out.
 */
export function readConfigFile(
  path: string,
): { name: string; source: ConfigText } | { name: string; reason: string } {
  const name = basename(path);
  try {
    const full = resolve(path);
    const stat = statSync(full);
    if (!stat.isFile()) return { name, reason: 'not a file' };
    return { name, source: stat.size > MAX_CONFIG_BYTES ? { tooLarge: true } : { text: readFileSync(full, 'utf8') } };
  } catch (e) {
    return { name, reason: errorReason(e, 'read') };
  }
}

function realPath(p: string): string | null {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
}

/** A reader of the app at `root`; its notes are added to `notes`. */
export function createReader(root: string, notes: NotChecked[] = []): AppReader {
  const base = resolve(root);
  const realRoot = realPath(base) ?? base;
  const decided = new Map<string, { abs: string } | { refused: NotChecked } | null>();

  const refuse = (note: NotChecked): { refused: NotChecked } => {
    notes.push(note);
    return { refused: note };
  };

  /**
   * The first folder on the way to `abs` (not `abs` itself) that is a
   * symbolic link whose real path lies outside the app, relative to the root;
   * null when there is none.
   */
  const linkedFolder = (abs: string): string | null => {
    const parts = relative(base, abs).split(sep);
    let path = base;
    for (let i = 0; i < parts.length - 1; i++) {
      path = resolve(path, parts[i]!);
      try {
        if (!lstatSync(path).isSymbolicLink()) continue;
      } catch {
        return null;
      }
      const real = realPath(path);
      if (real !== null && !isInside(realRoot, real)) return parts.slice(0, i + 1).join('/');
    }
    return null;
  };
  const noted = new Set<string>();
  /** The note for a folder that links out of the app, given once for the folder. */
  const linkNote = (folder: string): NotChecked => {
    const note = { what: folder, reason: 'a symbolic link that leaves the app, not followed' };
    if (!noted.has(folder)) {
      noted.add(folder);
      notes.push(note);
    }
    return note;
  };

  const decide = (rel: string): { abs: string } | { refused: NotChecked } | null => {
    if (decided.has(rel)) return decided.get(rel)!;
    let result: { abs: string } | { refused: NotChecked } | null;
    const written = rel.replace(/\\/g, '/');
    if (written.startsWith('/') || /^[A-Za-z]:\//.test(written)) {
      // An absolute path names a place of the machine: it is not written into a note.
      result = refuse({ what: '(an absolute path)', reason: 'the path leaves the app, not read' });
    } else {
      const abs = resolve(base, written);
      if (!isInside(base, abs)) {
        result = refuse({ what: clip(written, MAX_PATH_TEXT), reason: 'the path leaves the app, not read' });
      } else {
        let real: string | null = null;
        let absent = false;
        try {
          real = realpathSync(abs);
        } catch (e) {
          // Absent, or a folder on the way that cannot be searched: then reading the file gives the error.
          absent = errorCode(e) === 'ENOENT' || errorCode(e) === 'ENOTDIR';
        }
        if (absent) {
          // Absent: when a folder on the way links out of the app, that folder is noted.
          const folder = linkedFolder(abs);
          if (folder !== null) linkNote(folder);
          result = null;
        } else if (real !== null && !isInside(realRoot, real)) {
          // A link that leaves the app: the folder on the way that links out, or the file itself.
          const folder = linkedFolder(abs);
          result =
            folder !== null
              ? { refused: linkNote(folder) }
              : refuse({ what: written, reason: 'a symbolic link that leaves the app, not followed' });
        } else result = { abs };
      }
    }
    decided.set(rel, result);
    return result;
  };

  const allowed = (rel: string): string | null => {
    const d = decide(rel);
    return d && 'abs' in d ? d.abs : null;
  };

  return {
    root: base,
    realRoot,
    allowed,
    refused: (rel) => {
      const d = decide(rel);
      return !!d && 'refused' in d;
    },
    exists: (rel) => allowed(rel) !== null,
    isDirectory: (rel) => {
      const abs = allowed(rel);
      return abs !== null && isDirectoryPath(abs);
    },
    list: (rel) => {
      const abs = allowed(rel);
      if (abs === null) return [];
      try {
        return readdirSync(abs, { withFileTypes: true })
          .map((e): FolderEntry => ({
            name: e.name,
            kind: e.isSymbolicLink() ? 'link' : e.isDirectory() ? 'folder' : e.isFile() ? 'file' : 'other',
          }))
          .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      } catch (e) {
        notes.push({ what: rel === '' ? '.' : rel, reason: errorReason(e, 'list') });
        return [];
      }
    },
    size: (rel) => {
      const abs = allowed(rel);
      if (abs === null) return null;
      try {
        return statSync(abs).size;
      } catch {
        return null;
      }
    },
    readText: (rel) => {
      const d = decide(rel);
      if (d && 'refused' in d) throw new ReadRefused(d.refused);
      // An absent file is read anyway, so that the caller gets the file system's error.
      return readFileSync(d ? d.abs : resolve(base, rel), 'utf8');
    },
    evidencePath: (rel) => {
      const abs = allowed(rel);
      if (abs === null) return null;
      // An allowed path's real path lies inside the root's; when it cannot be
      // read, the path as resolved lies inside the root.
      const real = realPath(abs);
      const path = real !== null ? relative(realRoot, real) : relative(base, abs);
      return path === '' ? '.' : path.split(sep).join('/');
    },
  };
}

/**
 * The reader given, or a new one for the root given. Readers made here keep
 * their notes to themselves.
 */
export function readerOf(rootOrReader: string | AppReader): AppReader {
  return typeof rootOrReader === 'string' ? createReader(rootOrReader) : rootOrReader;
}
