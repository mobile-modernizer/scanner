# The config file `.mobile-modernizer.yml`

A team can keep one config file at the root of its app:
`.mobile-modernizer.yml`. The scanner reads it as data, like every other
file of the app. A config file never stops a scan: a file that cannot be
read gives one note under "Not checked" and the scan runs without it, and an
entry that cannot be applied gives one stale line and is left out. When the
file was read and parsed, the developer part of the Markdown report says so
in one line.

The file is read only when it lies inside the app: a symbolic link that leads
out of the app is not followed. A file larger than 1 MB is not read. It is
parsed as YAML 1.2 (the defaults of the `yaml` package: no custom tags, at
most 100 aliases); a file whose top level is not a mapping of keys is not
used.

The file has four keys. Each holds a list.

## `intended`

Places of a check that the team accepts, each with its reason.

```yaml
intended:
  - check: ios-orientation-locked
    where: ios/App/Info.plist
    reason: Portrait is essential for the camera screen.
```

An entry needs `check` (a check id, as in `docs/checks/`), `where` and
`reason`. `where` is a path pattern (see "Patterns" below) matched against
the file of each place of a finding of that check, or a setting's name
(`android:screenOrientation`) that a place names. A place takes the reason of
the first entry that matches it.

A where that equals a setting's name, such as maxFontSizeMultiplier, matches every place of the check with that setting, in every file.

An entry accepts places, not whole findings:

- When every place of a finding is accepted, the finding moves to "Accepted
  by the team" (`accepted` in the JSON report) with its reason; when its
  places have different reasons, they are joined with ` / `. It is not
  counted, it is listed beside no store date, and it does not make
  `--fail-on` fail.
- When only some places are accepted, the finding stays as it is, with its
  title, its explanation and its counts. Each accepted place is marked with
  its reason. The finding is counted, and `--fail-on` still fails on it.

A check-by-hand finding is accepted in the same way: this is where a team
records the result of its own check.

## `textComponents`

Components the scan cannot follow on its own, which the team names as text.
Text props on such a component (`allowFontScaling`, `maxFontSizeMultiplier`)
are taken as they are taken on React Native's `Text`.

```yaml
textComponents:
  - name: Text
    from: src/components/Typography
  - name: Label
    from: "@acme/ui"
  - Caption
```

An entry is a name, or a mapping with `name` and, if wanted, `from`. An
element is the named component when its name is imported under the entry's
name (`import { Label } from '@acme/ui'`, also as `UI.Label` after
`import * as UI from '@acme/ui'`), or is a default import or a top-level
declaration of the same file with that name. With `from`, the component must
come from that package, or from the app file that `from` names (its path from
the app's root, with or without its extension and a final `/index`). Without
`from`, any component of that name counts. Where the scan cannot tell where a
name comes from, the element is not the named component.

The Markdown report names the components the config file names as text,
because findings on them rest on the team's word.

## `ignore`

Paths the scan leaves out.

```yaml
ignore:
  - src/legacy/**
  - ios/Generated/
```

The patterns are applied to the app's source files and to its iOS native
code files, in the same way as the default excludes. A pattern that matches a
folder leaves out everything below it: for example `src/*` matches the files
directly in `src` and the folders inside `src`, and so leaves out every
source file below `src`. Each pattern is listed under "Left out of the scan"
with the number of source and native files it left out, and the summary for
the app's owner says how many files the config file left out in all. Settings files that the scan
reads by name (the Info.plist, the Android manifest, Gradle files, the
Podfile, lock files, the Expo config and the import alias configs) are read
whatever a pattern says; a setting is accepted through `intended`. A pattern
that is an absolute path or holds a `..` part is not applied.

`ignore` does not keep the scan from reading native files to see whether a
finding is less sure: the search for the app delegate's orientations method
and for its scene configuration method reads every native file of `ios/`.

## `pressables`

Read and not used yet: it belongs to a check that is not built. It gives no
stale line.

```yaml
pressables:
  - AppButton
```

## Patterns

A pattern is a path relative to the app's root, with `/` between folders.
Every character stands for itself except the forms below, and upper and lower
case differ. The whole path must match.

- `*` stands for any run of characters without `/`. Example: `src/*.tsx`
  matches `src/App.tsx`, not `src/a/App.tsx`.
- `**/` at the start of the pattern or directly after a `/` stands for no
  folder or any number of folders. Example: `src/**/App.tsx` matches
  `src/App.tsx` and `src/a/b/App.tsx`.
- `**` anywhere else stands for any run of characters, `/` included.
  Example: `src/legacy/**` matches every file below `src/legacy`.
- A pattern that ends in `/` also matches everything below that folder.
  Example: `src/legacy/` matches `src/legacy/Old.tsx` and
  `src/legacy/a/Old.tsx`.
- A pattern that holds no `/`, or none but a final one, matches at any depth,
  as if `**/` stood before it. Example: `*.snap` matches `c.snap` and
  `a/b/c.snap`; `generated/` matches everything below any folder named
  `generated`; `Info.plist` matches `ios/App/Info.plist`. It matches whole
  names only: `plist` does not match `ios/App/Info.plist`.
- A pattern with a `/` before its end is matched from the app's root.
  Example: `src/*.tsx` does not match `a/src/b.tsx`.

## Stale lines

A stale line names an entry of the config file that was not applied, so that
the team can correct or remove it. The lines are listed under "Stale
configuration" in the Markdown report and in `staleConfig` in the JSON
report. Each is one of:

- `unknown key: <key>`
- `<key>: not a list`
- `intended, entry <i>: not readable` (the entry is not a mapping with a `check`)
- `intended, entry <i>: unknown check <check>`
- `intended, entry <i>: no where`
- `intended, entry <i>: no reason`
- `intended, entry <i> (<check>, <where>): matches nothing`
- `intended, entry <i> (<check>, <where>): already matched by entry <j>` (every
  place the entry matches was already accepted by earlier entries; `<j>` is
  the first of them)
- `textComponents, entry <i>: no name`
- `textComponents, entry <i>: not readable` (the entry is neither a name nor a mapping)
- `textComponents, entry <i> (<name>): not readable` (its `from` is not a text)
- `textComponents, entry <i> (<name>): no element of the app uses it`
- `textComponents, entry <i> (<name>): already known as text` (the entry names
  `Text`, `TextInput` or `Animated.Text` from `react-native`, or
  `Animated.Text` from `react-native-reanimated`, which the scan takes as text
  without the config; an entry without `from` names a component of the app's
  own and is never stale for this reason)
- `ignore, entry <i>: not readable` (the entry is not a text)
- `ignore, entry <i> (<pattern>): leaves the app`
- `ignore, entry <i> (<pattern>): skipped nothing`

`<i>` counts the entries of a key from 1. A name, a pattern and a `where` are
shown with at most 80 characters, a reason with at most 300, on one line.

## A config file outside the app: `--config <file>`

`--config <file>` names a config file to read instead of the app's own; a
relative path is relative to the folder the command runs in. The file is
read directly, not through the app, and with the same rules as above (size,
YAML, notes, stale lines). The app's own `.mobile-modernizer.yml` is then not
read. Notes and the line of the Markdown report name the file by its name
alone, never by its path. A file that does not exist or cannot be read ends
the command with exit code 2 and the line
`mm-scanner: --config: cannot read <name> (see --help)`, before anything is
written.
