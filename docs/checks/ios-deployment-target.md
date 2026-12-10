# `ios-deployment-target`: the iOS deployment target is below 15

## What it reads

- `IPHONEOS_DEPLOYMENT_TARGET` of the app target's build configurations in
  the Xcode project: for each configuration the target-level value,
  otherwise the project-level value of the configuration with the same name.

## Rules

- Every value is a version number and every one has a major number below
  15: a sure finding, rank high, platform iOS, store date `apple-sdk-27`. The
  title names the values. Evidence: the project file, setting
  `IPHONEOS_DEPLOYMENT_TARGET`, value the distinct values joined with `, `.
- Every value is a version number, some have a major number below 15 and
  some do not: a check-by-hand finding, rank high, store date
  `apple-sdk-27`, titled `The iOS deployment target differs between build
  configurations`, with the same evidence. What counts is the configuration
  that builds the upload, which the project file does not say.
- A value holds a build-setting variable (`$(…)`, `${…}`) or is not a
  version number: a check-by-hand finding, rank high, with the values as
  written.
- The setting is set nowhere: no finding; a note under "not checked"
  (`ios deployment target`).
- 15 or higher: no finding.
- No app target in a project file, or an app with only an Expo config: no
  finding and no note of this check.
- The Podfile's `platform` line is named in the fix; this check does not
  read it.
- In an Expo app with its own `ios` or `android` folder, the fix ends with:
  if the team regenerates `ios` and `android` with `expo prebuild`, set
  `ios.deploymentTarget` of the `expo-build-properties` plugin in the Expo
  config file (named by its file name) too.

## Platform facts and sources

- From April 2027 apps uploaded to App Store Connect must be built with the
  iOS 27 SDK or later and target iOS 15 or later. Source:
  developer.apple.com/app-store/submitting.
- Expo's `expo-build-properties` config plugin sets native build properties
  from the app config; its `ios.deploymentTarget` sets the iOS deployment
  target when the native folders are generated.
