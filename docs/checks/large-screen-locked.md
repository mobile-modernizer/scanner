# `large-screen-locked`: settings that keep the app from filling large screens

## What it reads

- Android: the app manifest `android/app/src/main/AndroidManifest.xml`:
  `android:screenOrientation`, `android:resizeableActivity`,
  `android:minAspectRatio` and `android:maxAspectRatio` on every
  `<activity>`, and the last three on `<application>`; the opt-out property
  `android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY` on an
  `<activity>` or `<application>`; `android:appCategory` on `<application>`;
  the target SDK from `android/app/build.gradle(.kts)`.
- iOS: `UIRequiresFullScreen` in the app target's `Info.plist`, and the app
  target's `TARGETED_DEVICE_FAMILY`.

## Rules

- `android:screenOrientation` set to one of `portrait`, `landscape`,
  `reversePortrait`, `reverseLandscape`, `sensorPortrait`, `sensorLandscape`,
  `userPortrait`, `userLandscape`: rank high, WCAG 1.3.4. Other values
  (`unspecified`, `user`, `fullSensor`, `behind`, `nosensor`, `locked`, …)
  are not in Android's list and are not findings.
- `android:resizeableActivity="false"`, and any `android:minAspectRatio` or
  `android:maxAspectRatio`: rank medium, no WCAG criterion.
- A value filled in at build time (`${…}`) or taken from a resource (`@…`):
  check by hand, with the value as written.
- The explanation adds one sentence by target SDK. The target SDK is the
  value the check `android-target-sdk` reads, also when it comes from
  `rootProject.ext` in `android/build.gradle`.
  - The orientation lock (`android:screenOrientation`), at 36 or higher: the
    scan reads the property
    `android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY` on the
    activity that holds the lock and on `<application>`. When it is set to
    `true` on either, the sentence is, at target 36: `Your app opts out of
    this with PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY; at target API
    level 37 the opt-out is gone.`; at target 37 or higher: `Your app sets
    PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY, but it targets API level
    <n>: on Android 17 and later the opt-out is ignored, so on tablets and
    unfolded foldables this lock is ignored too.` When it is on neither, or set to another value, the
    sentence is: `Your app targets API level <n>, so on tablets and unfolded
    foldables with Android 16 or later this lock is already ignored.` When
    its value is one the manifest does not show (`${…}`, `@…`) and neither
    is `true`, no sentence is added. In the Markdown report the property's
    name stands in a code span.
  - The other settings, at 36 or higher: without the opt-out, that Android 16
    ignores the setting on large screens; with the opt-out, that Android 17
    removes the opt-out for apps that target API 37.
  - Below 36, every setting: that apps targeting API 36 or later lose the
    lock on large screens.
  - A target SDK the scanner cannot read makes the finding check by hand,
    with the expression as written.
- An app whose `<application>` has `android:appCategory="game"` gets the
  finding without these sentences: Android leaves games out of the change.
- Places with the same attribute, value and opt-out are grouped into one finding.
- Every Android finding carries the store date `play-target-37`.
- `UIRequiresFullScreen` set to true: rank medium, sure, platform iOS; only
  when the device families are unknown or include iPad (the key applies to
  iPad only).
- In an Expo app with its own native folders, the Expo config's
  `orientation`, when the config can be read without running it and the
  value is the same as the manifest's `android:screenOrientation`
  (`portrait` or `landscape`), is added to the Android orientation finding as
  one more place; it changes neither the rank nor the confidence.
- The fix of a finding of an Expo app with native folders ends with the
  sentence described in `docs/report.md` ("An Expo app with its own native
  folders").

## What the explanation says first

- Orientation: `android:screenOrientation="<v>" asks Android to keep the
  activity in one orientation. WCAG 1.3.4 allows restricting orientation only
  where one orientation is essential; only your team can judge that.`
- Maximum aspect ratio: `android:maxAspectRatio="<v>" asks Android to limit
  how wide the activity is drawn and to letterbox it on wider screens.`
- Minimum aspect ratio: `android:minAspectRatio="<v>" asks Android to limit
  how close to square the activity is drawn and to letterbox it on squarer
  screens, such as unfolded foldables.`

## Platform facts and sources

- Android 16 (API 36): on large screens (smallest width of 600dp or more:
  tablets, inner displays of foldables, desktop windowing), apps that target
  API 36 have these ignored: `screenOrientation` portrait, landscape,
  reversePortrait, reverseLandscape, sensorPortrait, sensorLandscape,
  userPortrait, userLandscape; `resizeableActivity` (all values);
  `minAspectRatio` and `maxAspectRatio` (all values); `setRequestedOrientation()`.
  Opt-out at API 36: the property
  `android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY` set to true on
  `<activity>` or `<application>`. Phones under 600dp are not affected.
  Source: developer.android.com/develop/adaptive-apps/guides/app-orientation-aspect-ratio-resizability;
  Android Developers Blog, 23 January 2025.
- Android 17 (API 37): "For apps targeting Android 17 (API level 37) or
  higher, orientation, resizability, and aspect ratio restrictions no longer
  apply on displays whose smallest width is greater than 600dp." Android 17
  removes the opt-out that Android 16 gave.
  Source: developer.android.com/about/versions/17/changes/ff-restrictions-ignored
  ("Restrictions on orientation and resizability are ignored").
- The two sentences of the orientation lock at target 36 or higher rest on
  these two pages: developer.android.com, "App orientation, aspect ratio, and
  resizability" (Android 16 ignores the lock on displays at least 600dp wide
  for apps that target API 36, unless the property is set to true on the
  activity or the application), and developer.android.com, "Restrictions on
  orientation and resizability are ignored" (for apps that target 37 or
  higher the opt-out of Android 16 is removed).
- Games are left out of the large-screen change, by
  `android:appCategory="game"` on `<application>`.
  Source: Android Developers Blog, 13 February 2026, "Prepare your app for the
  resizability and orientation changes in Android 17".
- `android:resizeableActivity="false"`: on small screens the app is kept out
  of multi-window mode; on large screens the platform supports all apps in
  multi-window mode whatever the app declares. Source: developer.android.com,
  "Support multi-window mode" (read as excerpts on 9 December 2026).
- Google Play, August 2027: new apps and app updates must target API level 37
  (store date `play-target-37`).
  Source: developer.android.com/blog/posts/google-play-adaptive-quality-standards.
- Apple: `UIRequiresFullScreen` is deprecated since iPadOS 26; starting in
  iOS 27 and iPadOS 27 it no longer opts an app out of resizing. The key
  applies to iPad only.
  Source: Apple TN3192, "Migrating your iPad app from the deprecated
  UIRequiresFullScreen key" (as quoted on Apple's developer forums).
