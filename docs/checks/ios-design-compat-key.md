# `ios-design-compat-key`: the Liquid Glass opt-out key is set

## What it reads

- The app target's `Info.plist` (found from the Xcode project):
  `UIDesignRequiresCompatibility`.

## Rules

- `UIDesignRequiresCompatibility` is `true`: a sure finding, rank medium,
  platform iOS, store date `apple-design-key`, at the key's line.
- `false` or absent: no finding.
- No app plist, or an app with only an Expo config: no finding.

## Platform facts and sources

- The system ignores `UIDesignRequiresCompatibility` in an app built with the
  iOS 27 SDK, and the app shows the new design. Source: Apple's documentation
  of the key (developer.apple.com/documentation/BundleResources/Information-Property-List/UIDesignRequiresCompatibility),
  as quoted by Apple staff in the developer forums.
