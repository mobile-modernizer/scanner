# `android-16kb-react-native`: React Native's Android libraries and 16 KB pages

## What it reads

- The React Native version: the lock file's; without one, the exact version
  declared in `package.json`.
- The scanner's own table `data/react-native-16kb.json`. For the newest
  release of each series from 0.71 to 0.80, for 0.76.0 and 0.77.0, and for
  0.88.2, it records the smallest load-segment alignment of every arm64-v8a
  and x86_64 `.so` file in the release packages `react-android` and
  `hermes-android`, read from the files on Maven Central
  (repo1.maven.org/maven2/com/facebook/react/) on 8 December 2026. The first
  aligned release is 0.77.0; the oldest release read is 0.71.19.

## Rules

- The app's platforms do not include Android: no finding. An app with only
  an Expo config builds for both platforms.
- From 0.71.0 (the series of the oldest release read) to below 0.77.0: a
  sure finding, rank high, platform Android, store date `play-16kb`.
  Evidence: the file the version came from, setting `react-native`, the
  version.
- Below 0.71.0: check by hand, rank high. Those versions were not read; they
  are older than the first aligned release.
- No version, a range only, or a version with a pre-release part
  (`0.77.0-rc.1`): check by hand, rank high, with the value as written.
- 0.77.0 or later: no finding.
- Versions are compared by their numbers: major, then minor, then patch.

## What this check does not see

- Only the load-segment alignment of React Native's published libraries was
  read. Libraries of other packages and the app's own native code are not
  part of this check.
- An app that builds React Native from source is not recognised; the check
  goes by the version number only.
- How the app behaves on a device with 16 KB pages cannot be read from
  files. Check the built release file, and run the app on a 16 KB device or
  emulator.

## Platform facts and sources

- From 1 February 2027, app updates on Google Play that do not support 16 KB
  memory page sizes can no longer be released. This applies to apps that
  target Android 15 (API level 35) or higher, on 64-bit devices. Source:
  developer.android.com/guide/practices/page-sizes.
