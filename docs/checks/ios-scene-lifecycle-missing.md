# `ios-scene-lifecycle-missing`: the app does not use the UIKit scene life cycle

## What it reads

- The app target's `Info.plist` (found from the Xcode project):
  `UIApplicationSceneManifest` and, inside it, `UISceneConfigurations`.
- The app's native files (`.swift`, `.m`, `.mm` under `ios/`, without
  default excludes) for the app delegate's method
  `application(_:configurationForConnecting:options:)`, with comments (`//`
  to the end of the line, `/* … */` blocks) and string literals left out, as
  the check for orientation code reads native files. A file implements the
  method when it holds `configurationForConnectingSceneSession` followed by
  optional spaces and `:` (Objective-C), or `configurationForConnecting`
  followed by spaces, a parameter name and `:` (Swift).

## Rules

- `UIApplicationSceneManifest` is missing: a sure finding, rank high,
  platform iOS, store date `apple-scene`. Evidence: the plist, setting
  `UIApplicationSceneManifest`, value `absent`.
- The key is there, `UISceneConfigurations` is missing or names no
  configuration under any session role, and no native file of the app
  implements the method: a check-by-hand finding, rank high, at the key's
  line.
- The key is there with at least one configuration, or a native file
  implements the method: no finding.
- No app plist (the iOS reader says why under "not checked"), or an app with
  only an Expo config: no finding.
- The search is a text search outside comments and strings: a mention in a
  comment or a string does not count; a method of that shape in code that is
  never called does.

## Platform facts and sources

- An app needs the migration when `UIApplicationSceneManifest` is missing
  from its property list or holds no configuration, or when its app delegate
  does not implement `application(_:configurationForConnecting:options:)`.
  Source: Apple, "Transitioning to the UIKit scene-based life cycle"; Apple
  TN3187, "Migrating to the UIKit scene-based life cycle".
- An app opts in to scenes by adding `UIApplicationSceneManifest` to its
  property list. TN3187 names two conditions under which an app should
  migrate, each by itself: the key is missing or has no configurations; the
  delegate does not implement
  `application(_:configurationForConnecting:options:)`. An app without scene
  configurations in the property list can give them from that method.
  Sources: Apple TN3187 (revision of 16 March 2026) and developer.apple.com,
  "Specifying the scenes your app supports", both read on 9 December 2026.
- "In the next major release following iOS 26, UIScene lifecycle will be
  required when building with the latest SDK; otherwise, your app won't
  launch." Source: Apple TN3187.
- From April 2027 uploads to App Store Connect must be built with the
  iOS 27 SDK or later. Source: developer.apple.com/app-store/submitting.
- React Native 0.88 has the entry points for a scene delegate. Source: React
  Native 0.88 release notes (19 October 2026).
