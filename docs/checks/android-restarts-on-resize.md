# `android-restarts-on-resize`: Android restarts the activity when the window changes

## What it reads

- `android:configChanges` of the launcher activity in
  `android/app/src/main/AndroidManifest.xml` (an activity with the `MAIN`
  action and the `LAUNCHER` category, or the target of such an
  `<activity-alias>`).

## Rules

- The attribute lacks one or more of `orientation`, `screenSize`,
  `smallestScreenSize` and `screenLayout` (an absent attribute lacks all
  four): a sure finding, rank medium, platform Android, store date
  `play-adaptive`. The missing values are named in that order. Evidence: the
  manifest at the attribute's line (the activity's line when the attribute is
  absent), with the value as written or `absent`.
- The explanation names rotation only when `orientation` or `screenSize` is
  among the missing values (or the attribute is absent): Android can then
  recreate the activity when the device rotates, folds or unfolds, or when the
  window is resized. When only `smallestScreenSize` or `screenLayout` is
  missing, it names folding, unfolding and resizing, not rotation.
- A value that holds `${` or starts with `@`: a check-by-hand finding with
  the same title, with the value as written. Its explanation says that the
  scan cannot resolve the value and that, without the four values, Android
  destroys and recreates the activity when the window changes.
- No launcher activity, or all four values present: no finding.
- No `android/` folder (also an app with only an Expo config): no finding.

## Platform facts and sources

- Without `orientation`, `screenSize`, `smallestScreenSize` and
  `screenLayout` in `android:configChanges`, Android destroys and recreates
  the activity on rotation, folding, unfolding and resizing. Source:
  developer.android.com, "Handle configuration changes".
- A plain rotation changes `orientation` and `screenSize`; folding, unfolding
  and resizing a window can change `smallestScreenSize` and `screenLayout`.
  Sources: developer.android.com, "Handle configuration changes" and
  "Configuration and continuity".
- React Native's app template declares
  `keyboard|keyboardHidden|orientation|screenLayout|screenSize|smallestScreenSize|uiMode`.
- From April 2027 Google Play asks apps to keep state during rotation,
  folding and resizing (Tier 3 of the adaptive app quality guidelines).
  Source: Android Developers Blog, "Google Play adaptive quality standards".
