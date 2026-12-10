# `react-native-version`: how far the React Native version is behind

## What it reads

- The app's React Native version: the lock file's version of
  `react-native`; without one, the exact version declared in `package.json`.
- The scanner's own release table, `data/react-native-releases.json`: the
  React Native releases (`x.y.0` versions with their dates) and the time the
  table was made (`generatedAt`). The table ships with each scanner version;
  the scan makes no network call. A report says "as of" the table's date, so
  a newer release that came out after that date is not known to the scan.

A series is a major and minor number (`0.88`). From the table's versions
that are plain `major.minor.patch` versions, the newest series `<a>` and the
next two, `<b>` and `<c>`, are the maintained series.

## Rules

Platform both, no WCAG criterion, no store date.

- The app's series is older than `<c>`: sure, rank high. The title says how
  many minor releases the app is behind the newest series (the difference of
  the minor numbers) and the table's date.
- The app's series is `<b>` or `<c>`: sure, rank medium, with the same title.
- The app's series is `<a>`: no finding.
- The app's series is newer than `<a>`: no finding, and a note under
  "not checked" that the version is newer than the release table.
- No version, a range only, or a version with a pre-release part: check by
  hand, rank medium. Evidence: the file and the version or range as written.
- A table with fewer than three series: no finding, and a note under
  "not checked".

## Platform facts and sources

- React Native maintains its latest three minor series. For a version in
  the unsupported stage no new releases are to be expected; only very
  important regressions might be exceptions. Source: reactnative.dev,
  "Releases Overview".
- The release table names npm as its source (its `source` field); its date
  is the file's `generatedAt`. Only a new scanner version changes the table.
