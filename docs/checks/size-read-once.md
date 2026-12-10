# `size-read-once`: screen size read once

## What it reads

Calls of `Dimensions.get(…)` in the app's JavaScript and TypeScript, where
`Dimensions` is React Native's: imported from `react-native` by name, under
another name (`import { Dimensions as D }`), by `require('react-native')`, or
as `<namespace>.Dimensions` of a namespace import of `react-native`. An
object called `Dimensions` from anywhere else (for example the app's own
module) is not read.

## Rules

- **Sure:** the read has no enclosing function: a top-level `const`, a
  top-level `StyleSheet.create({...})`, or any other expression that runs when
  the file loads. The value never changes after rotation, folding or resizing.
- **Not a finding:** the nearest enclosing function is the callback of
  `Dimensions.addEventListener('change', …)`; the size is read again on each change.
- **Check by hand:** inside any other function or component, or in a class
  field or static block. Whether the value is read again depends on when that
  code runs.
- One finding per confidence, with every place as evidence (file, line,
  column, and the first argument, such as `window` or `screen`). Rank medium,
  platform both, WCAG 1.3.4.
- A module-level read used only for something that is fine to fix at
  start-up (for example the pixel density) is not told apart: the size it
  reads is still out of date after a change, so it stays sure.

## Sources

- React Native, `Dimensions`: the values can change (for example on rotation
  or on foldable devices), and `useWindowDimensions()` is the recommended way
  to read the window's size in a component because it updates.
- W3C, WCAG 2.2, Success Criterion 1.3.4 Orientation: content must not be
  restricted to one orientation; a layout fixed to the size read at start-up
  does not follow a change of orientation.
