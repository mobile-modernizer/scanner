# The Markdown report (`report.md`)

The scanner writes `report.md` from the JSON report alone (`report.json`,
see `docs/json-format-v1.md`). Everything the Markdown says is also in the
JSON report. The renderer reads no file of the app.

## Parts, in order

1. **`# Mobile Modernizer scan`** and the scan line: the day of the scan, the
   kind of app and its native platforms, the React Native version (or
   "(version not read)" when the version checks cannot read it: no version,
   a range, a pre-release, a path or a link), the number of source files
   read, and the scanner's version.
2. **`## For the app's owner`**: a summary written so that it can be
   forwarded as it is (see below). It ends with the maker line.
3. **`## Store dates`**: a table with one row for each store date the
   scanner ships with: when, the store, the store's rule as a link to the
   page it was read on, what the scan read in this app for that rule (or
   "—"), and the titles of this app's findings for that date, then those of
   the findings the team accepted, each marked "(accepted)" (or "None" when
   there are neither). A check-by-hand finding is marked "(check by hand)".
   Below the table, the day the dates were read.
4. **`## For the developer`**: one paragraph on how to work through the
   findings; when the team's config file was read and parsed, a line that
   says so ("The team's config file .mobile-modernizer.yml was read; what it
   changed is marked in this report."), or, for a file given with
   `--config`, names that file by its name alone and says that a
   `.mobile-modernizer.yml` in the app was not read; when the config file names
   components as text, a line that names them (see `docs/config.md`); then
   two lists:
   - **`### Findings`**: the sure findings;
   - **`### Check by hand`**: the findings a person decides first.
   Either list says "None." when it is empty.
5. **`## Accepted by the team`**: only when the team's config file accepts
   every place of a finding. For each such finding: its title, the team's
   reason and its places. A place accepted in a finding that has other
   places stays in that finding, and its line ends with "accepted:" and the
   team's reason.
6. **`## Not checked`**: always there. Each note of the scan, with what it is
   about and why; "The scan gave no note." when there is none. Then what the
   scan left out (default excludes and ignore patterns), each with the
   number of folders or files it skipped.
7. **`## Inventory`**: only when there is one. Every `maxFontSizeMultiplier`
   place the scan read, counted by value in rising order, then the places
   with no value (`null` or `undefined`) and the places whose value the scan
   could not read.
8. **`## Stale configuration`**: only when the config file holds lines that
   were not applied.
9. The limits sentence, as the last line.

## The summary for the app's owner

In this order:

- For each store date that this app has findings for, or findings the team
  accepted: the date, the store, the store's rule, and the number and titles
  of the findings, then how many more the team accepted. A date with only
  accepted findings gives their number and titles, marked as accepted by the
  team. A sentence counts the other dates; they are in the table below. When
  no date has a finding or an accepted finding, one sentence says so.
- What the scan could not check, as one block, only when there is something
  to say: with one or two notes, one line for each,
  `Not checked: <what>: <reason>.`; with three or more, how many things could
  not be checked. The notes themselves are listed under "Not checked". When
  the team's config file left out files with `ignore`, one more line says how
  many, and that the patterns are listed under "Left out of the scan".
- The count line, in one block with the two lines that follow it: the
  number of findings, by rank, sure and check-by-hand findings together. With no finding it says that the scan has no finding
  from its checks, and names how many checks it runs. Findings the team
  accepted in its config file are not counted here.
- When the team accepted findings: how many, and that they are listed under
  "Accepted by the team". This line is there also when no finding is left.
- The titles of the sure, high findings that have no store date, at most
  five, and how many more there are.
- The limits sentence.
- How many findings are for a person to check, and how many have a fix that
  starts with a React Native upgrade, each only when there is one.
- The maker line.

The summary never says that the app is without problems: what the scan
could not check is named or counted, findings the team accepted are counted,
and the limits sentence is always there.

## The command line

`--format` takes `md`, `json` and `sarif`, joined with commas; the default is
`md,json`. The reports are written into the folder of `--out`. After a run the
command prints the count line and one line per file written, for example
`md: mm-scanner-report/report.md`. The command prints no maker line.

The exit code is 0 when the scan ran. With `--fail-on high` it is 1 when a
sure, high finding remains in the findings (a finding with at least one place
the team did not accept); with `--fail-on medium`, when a sure finding of
rank medium or high remains. Check-by-hand findings never make it 1. A usage
error (an unknown option, a value `--fail-on` does not take) gives 2 and one
line that names the option.

## Order of findings

Findings that concern a store date come first, in the order of the store
dates table. Then the others. Within each group, high before medium before
low, then in the order in which the scanner runs its checks. The JSON report
keeps its own order.

## A finding

Each finding has the same parts in the same order:

- its title, as a heading;
- a line with the rank, the platform, the WCAG success criteria (when it
  has any), the store date (when it has one) and the finding's id;
- the explanation;
- the fix;
- every place, as `file` or `file:line`, with the setting and the value
  where the place has them, and the code line below it unless the scan ran
  with `--no-code-text`.

When a file holds several places of a finding, the places are grouped: one
line per file, in the order the files first appear, for example
`` `src/One.tsx`: lines 34, 77, 90 — `Dimensions.get` = `screen` ``. The line
numbers are in ascending order. When the places of a file have different
values, each line number carries its value
(`` `src/a.tsx`: line 4 = `1.2`, line 9 = `1.4` ``). A place without a line
stays on its own line. The places of a file that holds an accepted place
stay one per line, each with its own mark, so that the team's reason is not
read as part of a list of line numbers. Places of a file that hold a code
line, or that name different settings, stay one per line. A finding with one place, or whose files hold
one place each, is written one place per line as above. The same holds under
"Check by hand" and "Accepted by the team". The JSON and SARIF reports keep
one entry per place.

## An Expo app with its own native folders

When the app has an Expo config and its own `ios` or `android` folder, the
native files are what builds. The fix of every finding whose places are all
in files under `ios/` or `android/` ends with:
`If your team regenerates ios and android with expo prebuild, make the same change in <file> too.`,
where `<file>` is the Expo config file the scan found (`app.config.ts`,
`app.config.js` or `app.json`). In the Markdown, `ios`, `android`,
`expo prebuild` and the file name stand in code spans. An Expo config has no
key of its own for the iOS deployment target, so the fix of
`ios-deployment-target` ends instead with:
`If your team regenerates ios and android with expo prebuild, set ios.deploymentTarget of the expo-build-properties plugin in <file> too.`;
in the Markdown, `ios.deploymentTarget` and `expo-build-properties` stand in
code spans as well. Where the Expo config
holds the same setting (its `orientation` for an orientation lock, its
`newArchEnabled: false`), and the scan can read it without running the
config, it is one more place of the finding; that place is not counted when
the scan decides whether every place is a native file.

## Text from the app

File names, settings, values, code lines, titles, explanations, fixes and
notes can hold text that comes from the scanned app. In the Markdown such
text is always shown as text, on one line:

- file names, settings, values, code lines and ids stand in code spans; a
  backtick inside cannot end the span early;
- titles, explanations, fixes and reasons are plain text in which the
  characters that Markdown or HTML would read
  (`` & < > \ ` * _ [ ] | ~ # $ ``) are escaped; `$` is escaped because some
  renderers start math with it;
- a word that a renderer might turn into a link (one that holds `://`,
  `www.` or `@`, `#` or `GH-` before a digit, or a `:name:`, and a word of 7
  to 40 characters of `0-9a-f` with at least one digit and one letter, which
  may be taken for a commit), and a first word that would begin a list,
  stand in a code span; the characters `.`, `,`, `;`, `:`, `!`, `?` and `)`
  that end such a word stay outside the span;
- a character that is invisible or changes the direction of text (Unicode
  category Cf, such as U+202E and U+200B, and U+2028, U+2029 and U+0085) is
  written as `\u` and four upper-case hexadecimal digits (`\u202E`), so that
  a reader sees it; the same holds in the SARIF report's messages;
- in the store dates table every `|` is escaped, so that a cell cannot be
  split.

The only links in the report are the store dates' sources, which the
scanner ships with, and the address in the maker line.

## The SARIF report (`report.sarif`)

With `sarif` in `--format`, the scanner writes `report.sarif` in the SARIF
2.1.0 format, which code scanning tools (GitHub's among them) read. Like the
Markdown report, it is made from the JSON report alone.

- **One run.** The tool's name and version are the scanner's, with the
  address `https://mobilemodernizer.ch/`. There is one rule for each
  check that has a result, named as in the list of checks.
- **One result per place.** Code scanning shows one location for each
  result, so a finding with three places gives three results. They share the
  finding's id, which stands in the result's `properties` with the
  confidence, the rank and the store date (when there is one).
- **Levels.** A sure finding of rank high is `error`, medium is `warning`,
  low is `note`. A check-by-hand finding is always `note`, and its message
  begins with "Check by hand:".
- **The message** is the title, the explanation and the fix as plain text,
  and the place's value when it has one ("At this place: …"), on one line;
  an invisible character is written as a `\u` escape, as in the Markdown.
- **Paths.** When the app lies inside the folder the command runs in, each
  file is given relative to that folder (so that the paths of an app in a
  subfolder of a repository fit the repository); otherwise relative to the
  app's root. Each part of a path is percent-encoded. No path is absolute.
- **Left out:** the findings and the places the team accepted in its config
  file; `partialFingerprints` (code scanning fills in its own, and the places
  of one finding would share one); the notes, the inventory and the stale
  configuration lines, which stand in `report.json` and `report.md`.
