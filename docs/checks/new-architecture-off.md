# `new-architecture-off`: the New Architecture is switched off

## What it reads

- `android/gradle.properties`: `newArchEnabled`, its value trimmed (a line
  that starts with `#` or `!` is a comment; a later line for the same key
  wins): `false` in any letter case is a **plain** place (`value` as
  written); exactly `true` is nothing; anything else (`0`, `no`, `True`, an
  empty value, a `${…}`) is an **uncertain** place.
- `ios/Podfile`, without its comments (from a `#` outside a string to the
  line's end, and `=begin`/`=end` blocks):
  - a **plain** place: a line that starts at the first column with
    `ENV['RCT_NEW_ARCH_ENABLED']` (either quote), then `=`, then `'0'` or
    `"0"`, and nothing after it but spaces; or a line that holds
    `:new_arch_enabled => false` or `new_arch_enabled: false`;
  - a **conditional** place: any other line that assigns `'0'` or `"0"` to
    that entry with `=` or `||=`: an indented line (inside an `if … end`
    block), a line with more text after the value (`if …`, `unless …`), or
    a `||=` assignment. Evidence `value`: the line as written, trimmed, at
    most 80 characters;
  - not a place: a line that assigns anything else to the entry (an
    expression, a variable, `'1'`).
- `ios/Podfile.properties.json` (written by Expo's prebuild): the key
  `newArchEnabled` with the value `false`, at the key's line. An
  Expo-generated Podfile sets `ENV['RCT_NEW_ARCH_ENABLED']` from an
  expression that reads this file, so the Podfile line alone does not say
  what is set.
- For an app with only an Expo config: the static `newArchEnabled` key at the
  config's root, equal to `false`.
- For an Expo app with its own `ios` or `android` folder: the same key, read
  only when the config can be read without running it, is added to the
  finding as one more place when it is `false`. The native files stay what
  the finding is about: this place changes neither the platform, the rank
  nor the confidence, and on its own it makes no finding.
- The React Native version: the lock file's; without one, the exact version
  declared in `package.json`.

## Rules

- One finding with every place as evidence. Platform: `android` for
  `gradle.properties` only, `ios` for the Podfile only, `both` for both or
  for an Expo config. No WCAG criterion, no store date.
- React Native 0.82.0 or later: plain and conditional places together give
  one sure finding, rank low (the setting is ignored).
- Below 0.82.0, or no version known, with at least one plain place: one
  finding with the plain places as evidence; sure, rank medium below 0.82.0
  (the app runs on the legacy architecture); check by hand, rank medium,
  without a version (no version, a range only, or a version with a
  pre-release part). The sure finding's explanation says that the app runs
  on the legacy architecture, that React Native 0.82 and later run only on
  the New Architecture, so any upgrade past 0.81 includes moving to it, and
  that every native library the app uses must support it. The check-by-hand
  finding's explanation ends with the sentence `Any upgrade past React
  Native 0.81 includes moving to the New Architecture; every native library
  the app uses must support it.`
- Below 0.82.0, or no version known, with no plain place and at least one
  conditional place: check by hand, rank medium, platform iOS: the New
  Architecture may be switched off, under a condition the scan cannot read.
- An uncertain place: from React Native 0.82.0 on, nothing. Below 0.82.0,
  or no version known: with a plain place, one more evidence item of the
  finding; with a conditional place and no plain place, one more evidence
  item of the conditional finding (platform `both`); alone, a check-by-hand
  finding, rank medium, platform Android, titled `newArchEnabled has a value
  the scan cannot judge`.
- No such place, or only commented lines: no finding.
- Versions are compared by their numbers: major, then minor, then patch.

## Platform facts and sources

- On Android the New Architecture is on when `newArchEnabled` exists and its
  text gives `true` under Kotlin's `toBoolean()`, which holds only for the
  word `true` in any letter case. Source: github.com/facebook/react-native,
  branch `0.81-stable`, `ProjectUtils.kt` of the Gradle plugin (read on
  9 December 2026; earlier versions of the plugin were not read). Several
  libraries' build files compare with the exact text `true` (read as
  excerpts: `react-native-safe-area-context` 5.7.0, `react-native-webview`
  13.16.1). So a value such as `True` may switch the New Architecture on in
  React Native and leave it off in a library.

- React Native 0.82 and later run only on the New Architecture and ignore
  the setting. The release notes of 0.82 (8 October 2025) advise to move to
  0.81 first and switch the New Architecture on there.
- In a project with `ios/Podfile.properties.json`, `"newArchEnabled":
  "false"` in that file switches the New Architecture off on iOS; the
  Podfile Expo generates sets `ENV['RCT_NEW_ARCH_ENABLED']` from an
  expression that reads the file. Sources: docs.expo.dev, "React Native's
  New Architecture"; an Expo-generated Podfile quoted in CocoaPods issue
  12261.
