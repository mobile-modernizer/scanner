# `orientation-code-outdated`: code that sets the orientation

## What it reads

- The app's native iOS code: every `.swift`, `.m` and `.mm` file under `ios/`
  (default excludes such as `ios/Pods/` are left out). Comments and string
  literals are left out before the file is searched; a string whose whole
  content is `orientation` is kept, because it is the key of
  `setValue:forKey:`.
- The app's JavaScript and TypeScript: calls of the orientation-lock
  libraries `react-native-orientation-locker`, `react-native-orientation` and
  `expo-screen-orientation`.
- The lock file, for the version of each library found.

## Rules

### Native code (platform iOS)

- Setting the orientation through `UIDevice`
  (`[[UIDevice currentDevice] setValue:@(…) forKey:@"orientation"]`,
  `UIDevice.current.setValue(…, forKey: "orientation")`, also when the call
  is written over several lines): rank high, WCAG 1.3.4. A match of
  `setValue … forKey "orientation"` is a place only when it may be a call on
  `UIDevice`:
  - the call's own receiver is `UIDevice.current` (Swift: the text directly
    before `.setValue(`, spaces and line breaks left out, ends with
    `UIDevice.current`) or `[UIDevice currentDevice]` (Objective-C: the
    message is `[[UIDevice currentDevice] setValue:…`, spaces and line breaks
    between its parts allowed): a sure place, title `Orientation code that
    iOS 27 ignores`;
  - otherwise, when the same file names `UIDevice` anywhere outside comments
    and strings: a check-by-hand place with the reason `receiver not read`
    (a variable that holds the device, for example, or a dictionary set on
    the line below one that reads `UIDevice.current.name`);
  - otherwise no place: the call goes to something else, such as a
    dictionary or `UserDefaults`.
- A `UIDevice` place inside a block that runs only on some iOS versions or
  builds is check by hand, with the reason `in a version branch`. Such
  blocks are: the block of an `if #available(…)`, `if (@available(…))`,
  `guard #available(…) else` or `#unavailable(…)`, the `else` blocks that
  follow it, a declaration marked `@available(…)`, and the lines between
  `#if…` and `#endif`.
- The check-by-hand `UIDevice` finding is titled
  `Orientation code that iOS 27 may ignore`; each place's `value` names its
  reasons, joined with `, `.
- `statusBarOrientation` is a place only as a member or a message: after a
  `.` (`[UIApplication sharedApplication].statusBarOrientation`,
  `UIApplication.shared.statusBarOrientation`), before a `]`
  (`[app statusBarOrientation]`), or inside `setStatusBarOrientation`. A
  variable or constant of that name, declared or used, is no place. Rank
  medium, no WCAG criterion. A place is sure when `UIApplication` or
  `sharedApplication` stands on its line or the line directly above, title
  `Deprecated statusBarOrientation in native code`; otherwise it is check by
  hand, title `Possibly deprecated statusBarOrientation in native code`,
  with the reason `receiver not read`. The property is deprecated whether or
  not the line runs on a given iOS version, so a version branch does not
  change this confidence.
- One finding per kind and confidence, with every place as evidence.

### Lock calls in JavaScript

- The library is recognised by where the called name is imported from: a
  default, namespace or `require` import of the library
  (`Orientation.lockToPortrait()`, `SO.lockAsync(…)`), a named or renamed
  import of the method (`lockAsync(…)`), or `require('<library>').method()`.
  Only imports at the top level of a file are followed.
- `react-native-orientation-locker` and `react-native-orientation`:
  `lockToPortrait`, `lockToLandscape`, `lockToLandscapeLeft`,
  `lockToLandscapeRight` and `lockToPortraitUpsideDown` are locks.
  `lockToAllOrientationsButUpsideDown` leaves both orientations open and is
  not a finding.
- `expo-screen-orientation`: `lockAsync(<lock>)` is judged by the argument's
  last member name. `PORTRAIT`, `PORTRAIT_UP`, `PORTRAIT_DOWN`, `LANDSCAPE`,
  `LANDSCAPE_LEFT` and `LANDSCAPE_RIGHT` are locks; `DEFAULT`, `ALL`, `OTHER`
  and `UNKNOWN` are not findings; any other argument (a variable, a call) is
  a value the scan cannot read. `lockPlatformAsync(…)` is always a value the
  scan cannot read.
- A lock method that is referred to without being called (handed to another
  function, `run(ScreenOrientation.lockAsync, …)`; given as a prop,
  `onPress={Orientation.lockToPortrait}`; assigned) may lock the orientation
  when it is called later. This holds for every lock method above, also
  `lockPlatformAsync`. Its evidence's `value` is `used as a value: ` followed
  by the source text of the nearest enclosing call, JSX attribute, assignment
  or variable declaration inside the same function (or of the reference
  itself when there is none), cut to 80 characters.
- Calls that listen, read or unlock are never findings, and neither are
  those methods used as values.
- For each library with at least one lock call that is a lock, a sure
  finding titled `Code that locks the orientation`: rank high, platform
  both, WCAG 1.3.4, every such call as evidence (`setting` is the method).
  The call in the code is a fact; whether it runs is not, so the finding
  says that the code calls the library, not that the app is locked.
- For each library with at least one call whose value the scan cannot read,
  or a lock method used as a value, a check-by-hand finding that the app may
  lock orientation in code, with the same rank and platform, and every such
  place as evidence. Its fix asks the team to check whether the code locks
  the orientation. A library can have both findings.
- When a call sits in a branch of an `if` or a conditional expression inside
  its own function, the evidence's `value` is the nearest test:
  `when: <test>` in the first branch, `when: !(<test>)` in the `else` branch.
- For the same library, a check-by-hand finding (rank medium, platform iOS)
  asks the team to check whether the library, at its version, still sets the
  orientation in a way iOS 27 ignores. The version is the lock file's;
  without one, the exact version declared in `package.json`. Its evidence is
  `package.json` with the library and its version. With neither (a range
  only and no lock file), the text says `<library> (version not read)` and
  the evidence's value is `not read`. The scanner ships no table of library
  versions and never reads `node_modules`.
- This check-by-hand finding is not made for a bare app, or an Expo app with
  native folders, that has no `ios` folder: the report then says that the iOS
  checks were not run. The lock calls in the app's JavaScript are found as
  for every other app.

## Platform facts and sources

- iOS 27: setting `UIDevice.orientation` and `statusBarOrientation` are not
  honoured. UIKit logs that setting `UIDevice.orientation` is not supported
  and names `UIWindowScene.requestGeometryUpdate(_:)` (available from
  iOS 16) in its place. Source: UIKit's messages in the log of an app built
  for iOS 27.
- `UIApplication.statusBarOrientation` is deprecated since iOS 13; Apple names
  the window scene's `interfaceOrientation` in its place. Source: Apple, UIKit
  documentation for `statusBarOrientation`.
- Android 16 (API 36): `setRequestedOrientation()` is ignored on large
  screens (smallest width of 600dp or more) for apps that target API 36.
  Source: developer.android.com/develop/adaptive-apps/guides/app-orientation-aspect-ratio-resizability.
- WCAG 2.2, Success Criterion 1.3.4 Orientation: restricting the orientation
  is allowed only where one orientation is essential.
