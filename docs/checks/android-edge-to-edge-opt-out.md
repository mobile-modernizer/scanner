# `android-edge-to-edge-opt-out`: the app opts out of edge-to-edge

## What it reads

- Every `<item name="…">` of the `*.xml` files in the `values` and
  `values-*` folders of `android/app/src/main/res/`, with its text content.
- The target SDK, for one sentence of the explanation.

## Rules

- An item named `android:windowOptOutEdgeToEdgeEnforcement` with the value
  `true`: a sure finding, rank medium, platform Android, no store date, with
  every such item as evidence. When the target SDK was read, the explanation
  ends with `This app targets API <n>.`
- A value that starts with `@` (another resource) or holds `${`: a
  check-by-hand finding with the same title and fix, with the value as
  written; the explanation adds that the scan cannot resolve it.
- `false`, any other value, or no such item: no finding.
- No `android/` folder (also an app with only an Expo config): no finding.

## Platform facts and sources

- `android:windowOptOutEdgeToEdgeEnforcement` lets an app that targets API 35
  opt out of edge-to-edge. For apps that target API 36 it is deprecated and
  disabled on Android 16. Source: developer.android.com, Android 16
  behaviour changes.
