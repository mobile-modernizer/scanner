export interface MaskOptions {
  /** Blank the content of string literals too (their quotes stay). */
  strings?: boolean;
  /** With `strings`, a double-quoted string whose content this accepts is kept. */
  keepString?: (content: string) => boolean;
}

/**
 * A Swift or Objective-C file with its comments (`//` to the end of the line,
 * `/* … *\/` blocks) blanked out with spaces, line breaks kept, so that
 * offsets, lines and columns stay those of the file. String literals are
 * read so that a `//` inside one is no comment; with `strings` their content
 * is blanked as well. Swift block comments nest; Objective-C ones do not.
 */
export function maskNative(text: string, swift: boolean, options: MaskOptions = {}): string {
  const out = text.split('');
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '/' && next === '/') {
      let j = text.indexOf('\n', i);
      if (j < 0) j = text.length;
      blank(i, j);
      i = j;
    } else if (c === '/' && next === '*') {
      let depth = 1;
      let j = i + 2;
      while (j < text.length && depth > 0) {
        if (text[j] === '*' && text[j + 1] === '/') {
          depth--;
          j += 2;
        } else if (swift && text[j] === '/' && text[j + 1] === '*') {
          depth++;
          j += 2;
        } else {
          j++;
        }
      }
      blank(i, j);
      i = j;
    } else if (swift && text.startsWith('"""', i)) {
      let j = i + 3;
      while (j < text.length && !text.startsWith('"""', j)) j += text[j] === '\\' ? 2 : 1;
      j = Math.min(j + 3, text.length);
      if (options.strings) blank(i, j);
      i = j;
    } else if (c === '"' || (!swift && c === "'")) {
      let j = i + 1;
      while (j < text.length && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      const end = Math.min(j + 1, text.length);
      const kept = c === '"' && !!options.keepString?.(text.slice(i + 1, j));
      if (options.strings && !kept) blank(i + 1, end - 1);
      i = end;
    } else {
      i++;
    }
  }
  return out.join('');
}
