# `android-target-sdk`: the target SDK is below 36

## What it reads

- The target SDK from `android/app/build.gradle` or `build.gradle.kts`
  (`targetSdkVersion` or `targetSdk`): a literal, or `rootProject.ext.X`
  followed into a literal of `android/build.gradle(.kts)`. Anything else (a
  version catalogue, a property, a variable) is kept as written.
- Every target SDK line of the file is read, outside comments: a line that
  starts with `targetSdkVersion` or `targetSdk`, also after the openers of
  blocks on the same line (`tablet { targetSdkVersion 34 }`). A product
  flavour can set its own target SDK, so the file can hold several.
- Long lines are read in time that grows with their length only, and every
  value from a Gradle file that a report shows is cut to 80 characters.

## Rules

- Read as a number below 36: a sure finding, rank high, platform Android,
  store date `play-target-36`, at the line where the number was read.
- Not resolved: a check-by-hand finding, rank high, with the expression as
  written.
- Several lines that give the same value: read as one line, the first.
- Several lines that give different values (a value the scan cannot resolve
  differs from every other, unless it is written the same way): the target
  SDK is not resolved, for this check and for every check that reads it.
  When at least one value is below 36 or cannot be resolved: a check-by-hand
  finding, rank high, store date `play-target-36`, titled `The target SDK
  differs inside the build file`, with one evidence item per line; which
  value holds depends on the build variant. When every value is 36 or
  higher: no finding.
- No target SDK line found: no finding; a note under "not checked"
  (`android target sdk`).
- 36 or higher: no finding. The store-dates table shows what the app
  targets.
- No `android/` folder (also an app with only an Expo config): no finding.

## Platform facts and sources

- Since 31 August 2026 new apps and app updates on Google Play must target
  API level 36 or higher; existing apps must target API level 35 or higher to
  stay available to new users. Wear OS, TV, Automotive and XR apps have other
  levels. Source: Play Console Help, "Target API level requirements"
  (support.google.com/googleplay/android-developer/answer/11926878).
