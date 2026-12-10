# JSON report, format version 1

`report.json` is the source of truth of a scan. The Markdown and SARIF
reports are made from it. Field order inside objects is not significant.

Conventions:

- Every path is relative to the app root and uses `/` as separator.
- Lines and columns: lines are 1-based; a column, when given, is 0-based.
- Ranks: `high`, `medium`, `low`. Confidence: `sure`, `check-by-hand`.

## Top level

| Field | Type | Meaning |
|---|---|---|
| `formatVersion` | `1` | The version of this format. A change that breaks readers raises it. |
| `scanner` | object | `name` and `version` of the scanner that wrote the report, and `checks`: the ids of the checks the scan ran, in the order they ran (empty when no app was found, so no check ran). The Markdown report counts its checks and orders its findings by this list. |
| `scannedAt` | string | Time of the scan, ISO 8601 in UTC (`1970-01-01T00:00:00.000Z`). |
| `app` | object | What was scanned; see below. |
| `summary` | object | Counts and coverage; see below. |
| `storeDates` | ReportStoreDate[] | The store dates the scanner ships with, always all of them, in a fixed order; see below. |
| `findings` | Finding[] | Findings, sorted by rank (high first), then confidence (sure first), then check id, then the first evidence's file and line. A finding is here when at least one of its places is not accepted by the team; a place that is accepted carries `accepted`. |
| `accepted` | Finding[] | Findings whose every place the team accepted in the config file (`intended`, see `docs/config.md`), each with `intended.reason`, in the same order as `findings`. They do not count in `summary.counts`, are in no `storeDates[].findings` (a dated one is in `storeDates[].accepted`) and do not count for `--fail-on`. |
| `notChecked` | NotChecked[] | What the scan could not check, with the reason (a file that could not be parsed, a binary file, an app that could not be located, a check that failed). |
| `inventory` | InventoryItem[] | Places a check counts without making each one a finding (for example every `maxFontSizeMultiplier` with its value). |
| `staleConfig` | string[] | Entries of the config file `.mobile-modernizer.yml` that were not applied, one line each (see `docs/config.md`). |
| `config` | object | What of the config file was applied; see below. |

## `app`

| Field | Type | Meaning |
|---|---|---|
| `root` | string | The app root, relative to the folder the scan started in (`.` when they are the same). |
| `kind` | `bare` \| `expo` \| `expo-with-native` \| `unknown` | `bare`: native folders, no Expo config. `expo`: Expo config and no `ios/` or `android/` folder. `expo-with-native`: both. `unknown`: neither. |
| `platforms` | (`ios` \| `android`)[] | Platforms the app has. |
| `reactNative` | string \| null | The React Native version as the version checks read it: from the lock file when one is read, otherwise the version declared in `package.json` when it is an exact version; `null` when there is none, or when it is not a plain `major.minor.patch` (a range, a pre-release, a path or a link). |

## `config`

| Field | Type | Meaning |
|---|---|---|
| `file` | string \| null | `.mobile-modernizer.yml` when the config file was read, or the base name of the file given with `--config` when that file was read; `null` when there is none, or when it could not be read or parsed (then a note says why). |
| `commandLineFile` | string, optional | The base name of the config file given on the command line with `--config`, also when it could not be parsed. Present only with that option; the app's own `.mobile-modernizer.yml` was then not read. |
| `textComponents` | object[] | The entries of `textComponents` that name at least one element of the app, each `{ "name": string, "from"?: string }`. Text props on these components count as on React Native's `Text`. |
| `ignore` | string[] | The ignore patterns that skipped something. Each is also an entry of `summary.excluded`. |

## `summary`

| Field | Type | Meaning |
|---|---|---|
| `counts` | object | `counts[rank][confidence]`: number of findings (not places) in `findings`. |
| `filesRead` | number | Number of the app's source files that were read and parsed. |
| `excluded` | ExcludedEntry[] | What was left out, one entry per default exclude or ignore pattern, sorted by `what`. |

## ExcludedEntry

| Field | Type | Meaning |
|---|---|---|
| `what` | string | A default exclude as the scanner names it (a folder ending in `/`, such as `__tests__/` or `ios/Pods/`, or a file pattern such as `*.test.*`), or an ignore pattern as written in the configuration. |
| `count` | number | For a default exclude: how many folders or files it left out; a folder counts once, whatever it holds. For an ignore pattern of the config file (`config: true`): how many source and native files it left out, also those below a folder it matched (files that a default exclude leaves out are not counted; symbolic links are not followed). A pattern that matched only folders without such files has the count 0. |
| `config` | `true`, optional | Set when the entry is an ignore pattern of the config file's `ignore`. |

## ReportStoreDate

The rows come from `data/store-dates.json` of the scanner version that wrote
the report: rules as the stores announced them, read on the day given. A date
that moves is corrected by a new scanner version. The scanner says what the
app's setting is and what the rule says; it does not judge the app against the rule.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `play-target-36`, `play-16kb`, `apple-sdk-27`, `apple-scene`, `apple-design-key`, `play-adaptive` or `play-target-37`, in this order. |
| `store` | `App Store` \| `Google Play` | The store. |
| `when` | string | The date as announced, in words (`from April 2027`). |
| `rule` | string | The rule, in words. |
| `source` | string | Where the rule was read. |
| `readOn` | string | The day it was read (`YYYY-MM-DD`). |
| `app` | string \| null | What this app has that the rule is about: `targets API <n>` on the two Play target rows when the target SDK was read, `React Native <version>` on `play-16kb` when the version of `react-native` is known (from the lock file, otherwise the exact version declared in `package.json`; the version the 16 KB check judges) and is written `major.minor.patch`, so that a version the scan could not read is never printed; `deployment target iOS <v>` on `apple-sdk-27` when the app target's `IPHONEOS_DEPLOYMENT_TARGET` was read as one value; on `apple-scene`, as the scene check reads the app target's `Info.plist`, `scene configuration declared` when `UIApplicationSceneManifest` names a scene configuration and `no scene configuration` when the key is absent or names none and the app delegate gives none in code (when the app delegate gives one in code, `null`); on `apple-design-key`, `opt-out key set` when `UIDesignRequiresCompatibility` is true, `opt-out key set to false` when it is false, `opt-out key not set` when it is absent (any other value, `null`); otherwise `null`. The two Apple rows are `null` when the scan read no `Info.plist` of the app target. |
| `findings` | string[] | The ids of the findings in `findings` whose `storeDate` is this row's id. |
| `accepted` | string[] | The ids of the findings in `accepted` (accepted by the team) whose `storeDate` is this row's id. |

## Finding

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Stable fingerprint: the first 16 hex characters of SHA-256 over the check id, the first evidence's file and a key built from the code or setting (not the line number). It survives edits elsewhere in the file. |
| `check` | string | The check id, for example `ios-orientation-locked`. |
| `title` | string | The finding in plain words. |
| `rank` | `high` \| `medium` \| `low` | How much it matters. |
| `confidence` | `sure` \| `check-by-hand` | `sure`: the scanner read the fact itself. `check-by-hand`: a person needs to look. |
| `platform` | `ios` \| `android` \| `both` | Where it applies. |
| `wcag` | string[] | WCAG success criteria concerned, for example `["1.3.4"]`; may be empty. |
| `evidence` | Evidence[] | Every place the finding rests on; one finding may group several places. |
| `explanation` | string | One line: why this matters. |
| `fix` | string | One or two sentences: what to change and where. Where the right change is the team's judgment, what to decide. |
| `storeDate` | string, optional | The id of the store date (see `storeDates`) this finding concerns, given only when the finding's setting is what the store's rule is about. |
| `upgrade` | `true`, optional | Given only on a sure finding whose fix begins with an upgrade of React Native: every sure finding of `react-native-version`, the sure finding of `android-16kb-react-native`, and the sure finding of `new-architecture-off` titled `The New Architecture is switched off` (rank medium). Never on a check-by-hand finding. |
| `intended` | object, optional | Only in `accepted`: `{ "reason": string }`, the distinct reasons of its places, joined with ` / `. |

## Evidence

| Field | Type | Meaning |
|---|---|---|
| `file` | string | The file. |
| `line` | number, optional | The line. |
| `column` | number, optional | The column. |
| `setting` | string, optional | A setting's name, for example `UISupportedInterfaceOrientations`. |
| `value` | string, optional | The setting's value or a condition, as written. |
| `text` | string, optional | At most one line of code text. Left out with `--no-code-text`. |
| `accepted` | object, optional | `{ "reason": string }` when an entry of the config file's `intended` accepts this place: the entry's reason, on one line, at most 300 characters. |

## NotChecked

| Field | Type | Meaning |
|---|---|---|
| `what` | string | A file or folder, a check id, `app`, `native settings`, `ios` or `android`. `native settings`: an app with only an Expo config, whose native projects are generated at build time (the reason names the Expo version from the lock file; without one, the exact version declared for `expo` in `package.json`; otherwise `unknown`), or an app with no `ios` folder, no `android` folder and no Expo config; in both cases the checks of native settings were not run. `ios` or `android`: a React Native app, or an Expo app with native folders, that has no folder for that platform (reason `the app has no ios folder; the iOS checks were not run` or the same for Android); `ios` is also the note when the app target's Info.plist could not be determined. A path that leaves the app is given as written, cut to 80 characters; an absolute path is given as `(an absolute path)`. |
| `reason` | string | Why it was not checked. |

The same `what` and `reason` are given once. No note holds an error's
message as the system gives it (it may name a place of the machine or quote
a file's text); a reason that comes from an error is one of:

- `could not read: <code>`: a file could not be read; `<code>` is the system's error code (`EACCES`, `ENOENT`, `EISDIR`), or `unreadable` when there is none, or `too deeply nested`.
- `could not list: <code>`: a folder could not be listed.
- `could not parse: not valid JSON`: a JSON file (`tsconfig.json`, `package-lock.json`, `app.json` and the like).
- `could not parse: too deeply nested`: a file nested too deeply for a parser.
- `could not parse: <first line of the parser's error>`, at most 120 characters, for any other format; a `:` at the end of that line is left out.
- `check failed: <first line of the error>`, at most 120 characters; a `:` at the end of that line is left out.

The scan reads only files inside the app. Two reasons say that it did not:

- `the path leaves the app, not read`: a path written in a file of the app (for example `INFOPLIST_FILE`) leads out of the app's folder.
- `a symbolic link that leaves the app, not followed`: a file whose real path lies outside the app's folder. Such a file counts as absent. When the link is a folder on the way to the file (`android/app` linked to a folder elsewhere), the note names that folder, once, and the notes that follow from the missing file stay.

A folder that cannot be listed while the scan looks for the app below the
folder it started in gives a note too; its `what` is relative to that folder.

Before the report is written, every `what`, `reason`, `evidence.file`,
`evidence.value` and `evidence.text` has the app root's absolute path (as
given, and as its real path) replaced by `.`.

## InventoryItem

| Field | Type | Meaning |
|---|---|---|
| `check` | string | The check that counted the place. |
| `file` | string | The file. |
| `line` | number | The line. |
| `value` | number \| string \| null | The value, when it could be resolved. |
| `resolved` | boolean | Whether `value` was resolved. |

Only `font-size-capped` writes inventory items so far: one item for every
`maxFontSizeMultiplier` attribute on any JSX element and for every global
default (`Text.defaultProps.maxFontSizeMultiplier`, also for `TextInput`),
whatever its value and whatever the component, also when the place is a
finding. `value` is the number when the value is a number (`resolved: true`);
`null` with `resolved: true` for `null` or `undefined`; `null` with
`resolved: false` for a value the scan cannot read or one that is not a
number. Items are in the order of the source files, then of the places in a
file; global defaults follow the attributes.
