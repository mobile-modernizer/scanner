// True when `path` matches `pattern`. Both are `/`-separated paths relative
// to the app's root. The whole path must match, and upper and lower case
// differ.
//
// - `*` stands for any run of characters without `/`.
// - `**/` at the start of the pattern or directly after a `/` stands for no
//   folder or any number of folders: `**/x` matches `x`, `a/x` and `a/b/x`.
// - `**` anywhere else stands for any run of characters.
// - Every other character stands for itself.
// - A pattern that ends in `/` also matches everything below that folder.
// - A pattern that holds no `/`, or none but a final one, is read as if `**/`
//   stood before it: `*.snap` matches a file of that name at any depth, and
//   `generated/` a folder of that name at any depth.
//
// The match is not built on a regular expression: a pattern written by
// anyone must not make a scan slow. It walks the pattern once, keeping for
// each position of the path whether the pattern so far matches up to there,
// so its time grows with the pattern's length times the path's length.
export function globMatch(pattern: string, path: string): boolean {
  let p = pattern;
  if (!p.slice(0, -1).includes('/')) p = `**/${p}`;
  if (p.endsWith('/')) p = `${p}**`;
  const n = path.length;
  // matches[j]: the pattern read so far matches the first j characters of the path.
  let matches = new Uint8Array(n + 1);
  matches[0] = 1;
  for (let i = 0; i < p.length; i++) {
    const next = new Uint8Array(n + 1);
    if (p[i] === '*') {
      const start = i;
      // A run of three or more `*` reads as `**`.
      while (p[i + 1] === '*') i++;
      const any = i > start;
      if (any && p[i + 1] === '/' && (start === 0 || p[start - 1] === '/')) {
        // `**/`: no folder, or any run of characters that ends with a `/`.
        i++;
        let reached = 0;
        for (let j = 0; j <= n; j++) {
          next[j] = matches[j]! || (reached && path[j - 1] === '/') ? 1 : 0;
          reached = reached || matches[j]! ? 1 : 0;
        }
      } else {
        next[0] = matches[0]!;
        for (let j = 1; j <= n; j++) {
          next[j] = matches[j]! || (next[j - 1]! && (any || path[j - 1] !== '/')) ? 1 : 0;
        }
      }
    } else {
      const c = p[i];
      for (let j = 1; j <= n; j++) next[j] = matches[j - 1]! && path[j - 1] === c ? 1 : 0;
    }
    matches = next;
  }
  return matches[n] === 1;
}
