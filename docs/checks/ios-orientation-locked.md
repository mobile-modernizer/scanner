# `ios-orientation-locked`: iPhone or iPad limited to one orientation

## What it reads

- The app target's `Info.plist` (found from the Xcode project; extension and
  test targets are left out): `UISupportedInterfaceOrientations` (iPhone) and
  `UISupportedInterfaceOrientations~ipad` (iPad).
- The app target's `TARGETED_DEVICE_FAMILY` build setting (1 = iPhone,
  2 = iPad, 3 = Apple TV, 4 = Apple Watch, 7 = Apple Vision).
- The app's native files (`.swift`, `.m`, `.mm` under `ios/`, default
  excludes left out, also the files that an `ignore` pattern of the config
  file leaves out), with comments and string literals left out, for the
  app delegate's method `application(_:supportedInterfaceOrientationsFor:)`:
  `supportedInterfaceOrientationsForWindow` (Objective-C), or
  `supportedInterfaceOrientationsFor` followed by spaces, a parameter name
  and `:` (Swift).
- For an app with only an Expo config (no `ios/` or `android/` folder): the
  config's `orientation` key.

## Rules

- A list that holds only portrait values (`UIInterfaceOrientationPortrait`,
  `UIInterfaceOrientationPortraitUpsideDown`) or only landscape values
  (`UIInterfaceOrientationLandscapeLeft`, `UIInterfaceOrientationLandscapeRight`)
  is a finding: rank high, sure, platform iOS, WCAG 1.3.4.
- One finding per device: an iPhone finding only when the device families are
  unknown or include iPhone; an iPad finding only when they are unknown or
  include iPad.
- The iPad's list is `UISupportedInterfaceOrientations~ipad` when present.
  When it is absent, `UISupportedInterfaceOrientations` applies to iPad too:
  if the device families include iPad, the iPad finding shows that key, with
  `(applies to iPad: no ~ipad list)` after its value. If the device families
  are unknown, there is no iPad finding.
- When at least one native file implements the app delegate's orientations
  method, every finding that comes from the plist is check by hand (rank,
  platform and WCAG as above), titled `<iPhone | iPad> may be limited to
  <portrait | landscape>`: while the app runs, UIKit takes the app's
  orientations from that method, not from the list. Its evidence is the
  plist's key and, for each native file that implements the method (at most
  three), the file, the line and `setting:
  'application(_:supportedInterfaceOrientationsFor:)'`. The method's name in
  a comment or a string does not count.
- When no native file that could be read implements the method, and at least
  one native file could not be read, every finding that comes from the plist
  is check by hand in the same way: the file that could not be read may
  implement the method. The explanation names the first such file and how
  many more there are. The evidence is the plist's key and, for each file
  that could not be read (at most three), the file with `setting: 'not
  read'`; the note for the file stays under "Not checked". When a file that
  could be read implements the method, files that could not be read are
  added to the evidence in the same way.
- A config file's `ignore` does not keep this check from reading a native
  file: reading more can only make a finding less sure.
- A missing key is not a finding: iOS defaults apply.
- Expo: `orientation` set to `portrait` or `landscape` is a finding for both
  platforms. A value set in code, or a spread after it that may override it,
  is listed under "not checked" with the expression. A config the scanner
  cannot read as an object is listed under "not checked" with its plugins.
- When native folders exist, they are the evidence. The Expo config's
  `orientation`, when the config can be read without running it and the
  value is the same lock as the plist's (`portrait` or `landscape`), is added
  to the finding as one more place; it changes neither the rank nor the
  confidence. A config that cannot be read that way adds no place.
- The fix of a finding of an Expo app with native folders ends with the
  sentence described in `docs/report.md` ("An Expo app with its own native
  folders").

## Why it matters

WCAG 1.3.4 "Orientation" allows restricting the display orientation only
where one orientation is essential. Only the team can judge that; a team that
decides one orientation is essential records the reason in
`.mobile-modernizer.yml`.

The explanation of an iPhone finding (and of an Expo finding) adds what the
lock means on iPhone Duo: the lock holds on the outer display only; on the
inner display an app built with the iOS 27 SDK gets a wide window and turns
with the device, so the screens have to work in the other orientations. The
explanation of an iPad finding is the WCAG sentence alone.

## Sources

- W3C, WCAG 2.2, Success Criterion 1.3.4 Orientation.
- Apple, Information Property List: `UISupportedInterfaceOrientations`; when
  the `~ipad` key is absent, the base key applies to iPad.
- Apple, Xcode build settings: `TARGETED_DEVICE_FAMILY`.
- Apple, `UIApplicationDelegate`,
  `application(_:supportedInterfaceOrientationsFor:)` (developer.apple.com,
  read on 9 December 2026): the method returns the whole set of interface
  orientations the app supports, and that set is intersected with the view
  controller's. When the delegate does not implement the method, the app
  uses the plist's values as its default interface orientations.
- iPhone Duo: Apple's support engineers, "A Summary of the iPhone Duo Group
  Lab" (Apple developer forums, thread 847644): the outer display keeps a
  portrait or landscape lock; on the inner display an app built with the
  iOS 27 SDK gets a wide window and turns with the device.
- iPhone Duo: a test by Mobile Modernizer on the iPhone Duo simulator,
  iOS 27.2, on 3 December 2026, with the same result.
