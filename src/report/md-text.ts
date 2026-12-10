// The only two ways text enters the Markdown report. Every title,
// explanation, fix, reason, file, setting, value and code line goes through
// one of them, because each may hold text from the scanned app: such text must
// be shown as text, on one line, and never make a link, a picture, a heading,
// a table cell or other formatting.

/** Invisible characters: Unicode category Cf (format characters, such as U+202E, U+200B, U+00AD), and U+2028, U+2029, U+0085. */
const INVISIBLE = /[\p{Cf}\u2028\u2029\u0085]/gu;

/** `\u` and four upper-case hexadecimal digits for each UTF-16 unit of `c`. */
function escaped(c: string): string {
  let out = '';
  for (let i = 0; i < c.length; i++) out += `\\u${c.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')}`;
  return out;
}

/**
 * One line of text: line breaks, carriage returns and tabs become one space,
 * and every invisible character (see `INVISIBLE`) is written as the six
 * characters `\u202E`, so that it can neither reorder nor hide text. Used by
 * `asText`, `asCode` and the SARIF message.
 */
export function oneLine(text: string): string {
  return text.replace(/\r\n|[\r\n\t]/g, ' ').replace(INVISIBLE, escaped);
}

/**
 * `text` as one code span. The span is opened and closed by a run of backticks
 * one longer than the longest run inside it, so that it cannot end early;
 * a text that begins or ends with a backtick or a space gets one space of
 * padding on each side, which Markdown takes off again. In a table cell
 * every `|` is written `\|`, so that it does not end the cell.
 */
export function asCode(text: string, where?: 'line' | 'cell'): string {
  let t = oneLine(text);
  if (t === '') t = ' ';
  if (where === 'cell') t = t.replace(/\|/g, '\\|');
  const longest = Math.max(0, ...(t.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = /^[` ]|[` ]$/.test(t) ? ' ' : '';
  return `${fence}${pad}${t}${pad}${fence}`;
}

/**
 * A word that a Markdown renderer may turn into a link, and so goes into a
 * code span: it holds `://` or `www.` (GitHub links both on its own), or an
 * `@` (an e-mail address, or a mention on GitHub), or `#` or `GH-` before a
 * digit (an issue on GitHub), or a `:name:` (an emoji, some drawn as a
 * picture), or it looks like a commit's hash.
 */
function looksLikeLink(word: string): boolean {
  return (
    word.includes('://') ||
    /www\./i.test(word) ||
    word.includes('@') ||
    /#\d/.test(word) ||
    /:[A-Za-z0-9_+-]+:/.test(word) ||
    /GH-\d/.test(word) ||
    looksLikeCommit(word)
  );
}

/**
 * A word that GitHub may link to a commit: 7 to 40 characters of `0-9a-f`
 * with at least one digit and one letter. A word that only adds an opening
 * parenthesis or closing punctuation to such a run counts too.
 */
function looksLikeCommit(word: string): boolean {
  const core = /^\(?([0-9a-f]{7,40})[.,;:!?)]*$/.exec(word)?.[1];
  return core !== undefined && /[0-9]/.test(core) && /[a-f]/.test(core);
}

/** A first word that would begin a list at the start of a line: `-`, `+`, `1.`, `1)`. */
function listMarker(word: string): boolean {
  return /^([-+]|\d{1,9}[.)])$/.test(word);
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

/**
 * `text` as plain text on one line. Words that may make a link, and a first
 * word that would begin a list, are written with `asCode`. In every other word
 * `&`, `<` and `>` are written as HTML entities, and each of
 * `` \ ` * _ [ ] | ~ # $ `` gets a backslash before it (`$` may start math).
 */
export function asText(text: string, where?: 'line' | 'cell'): string {
  const words = oneLine(text)
    .split(' ')
    .filter((w) => w !== '');
  return words
    .map((word, i) =>
      looksLikeLink(word) || (i === 0 && listMarker(word))
        ? spanned(word, where)
        : word.replace(/[&<>\\`*_[\]|~#$]/g, (c) => ESCAPES[c] ?? `\\${c}`),
    )
    .join(' ');
}

/**
 * A word in a code span; the closing punctuation that ends it (`.`, `,`, `;`,
 * `:`, `!`, `?`, `)`) stays outside the span, so that a sentence keeps its
 * full stop. None of these characters is read as Markdown there.
 */
function spanned(word: string, where?: 'line' | 'cell'): string {
  const core = word.replace(/[.,;:!?)]+$/, '');
  return core === '' ? asCode(word, where) : asCode(core, where) + word.slice(core.length);
}
