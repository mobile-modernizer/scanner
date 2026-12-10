# Import aliases

Many apps import their own files through shortened names instead of
relative paths: `import { Body } from 'components'` or
`import { format } from '#/lib/format'`. The scan follows such names to the
app's files, so that a component or a constant imported this way is known
as it would be through a relative path. No config file of the app is
executed: config files written in JavaScript are parsed, and only plain
values (string, array and object literals) are read.

## What is read

- **TypeScript:** `tsconfig.json` at the app's root, or `jsconfig.json` when
  there is no `tsconfig.json`. The file is read as JSON with comments: `//`
  and `/* … */` comments outside strings and a comma before `}` or `]` are
  taken off. From `compilerOptions`:
  - `baseUrl`, relative to the app's root. When it is set, a bare name is
    also looked up from it (`"baseUrl": "."` and `import x from 'lib/x'`
    leads to `lib/x.ts`).
  - `paths`. Each key may hold one `*`; its targets are tried in order and
    are relative to `baseUrl`, or to the app's root without `baseUrl`. A key
    with more than one `*`, or a target that is not a string, is skipped.
- **Babel:** the first that exists of `babel.config.js`, `babel.config.cjs`,
  `babel.config.mjs`, `babel.config.ts`, `.babelrc.js`, `.babelrc` and
  `.babelrc.json` at the app's root. The JavaScript forms are parsed; the
  two JSON forms are read as JSON with comments. Anywhere in the file, an
  array whose first element is the string `module-resolver` or
  `babel-plugin-module-resolver` and whose second element is an object
  gives:
  - `alias`: each property with a plain key and a string value. An alias
    `k` applies to `k` and to `k/<rest>`. A key that starts with `^` is a
    regular expression and is skipped. A value that is not a relative path
    (`./…` or `../…`) names a package, not a file of the app, and is
    skipped.
  - `root`: a string, or an array of strings: folders from which bare names
    are resolved. A value with `*` is skipped.

  Whatever is not a literal (a spread, a function call, a variable, a
  conditional) is skipped; the plain parts around it are still read.

A file that cannot be parsed is listed under "not checked" with the reason
`could not parse: …`, gives no aliases, and the scan goes on.

## How a name is resolved

An import whose name does not start with `.` is tried against these
candidates, in this order:

1. Babel aliases, longest key first; the rest of the name after the key is
   added to the target.
2. TypeScript keys without `*` that equal the name.
3. TypeScript keys with `*`, the longest text before the `*` first; the `*`
   of the target takes the part of the name that the key's `*` matched.
4. Each root folder (TypeScript's `baseUrl`, Babel's `root`) followed by the
   name.

Each candidate is resolved as a relative path of the app is: the path as
written, then with each source extension (`.js`, `.jsx`, `.ts`, `.tsx`,
`.mjs`, `.cjs`), with `.native`, `.ios` and `.android` before the
extension, and the same for an `index` file in a folder of that name. The
first candidate that is a file of the app is the result. When none is, the
name is a package, as it was without aliases: an alias never turns a
package into a file of the app unless the app has a file at the aliased
path.

## Not read

- `extends` in `tsconfig.json` (a base config's `paths` are not seen).
- The `imports` field of `package.json` (`#name` subpath imports).
- Metro's resolver settings in `metro.config.js`.
- Babel aliases written as regular expressions.
