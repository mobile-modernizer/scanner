# `font-scaling-off`: text scaling switched off

## What it reads

- Every JSX attribute `allowFontScaling` in the app's source files, on any
  element. An attribute without a value (`<Text allowFontScaling />`) is
  `true`. The value is resolved as other values are: a literal, a `const` in
  the same file, a constant imported from another file of the app, a member
  of an object built from literals.
- Which element carries it:
  - react-native's `Text`, `TextInput` and `Animated.Text`, under any import
    name, also as `RN.Text` with a namespace or default import of
    `react-native`;
  - `Animated.Text` of react-native-reanimated, where `Animated` is the
    library's default import or a namespace import, under any name: the
    library's built-in animated version of react-native's `Text`
    (docs.swmansion.com, Reanimated, "createAnimatedComponent" and
    "Glossary"). `Animated.Text` of any other package is not known as text;
  - the app's own text components: a component declared at the top level of
    a source file (a function declaration, or a `const` holding an arrow
    function or a function expression, also inside `forwardRef(…)`,
    `React.forwardRef(…)`, `memo(…)` or `React.memo(…)`) whose returned JSX
    root is one of the elements above, or another text component of the app,
    **with a props spread** (see "Props spreads" below), so that the props
    given to the component reach the text. Every `return` that returns JSX
    must return such a root. Wrappers of wrappers are found, up to five
    levels. A component is found through the app's imports (named, default
    and namespace imports, re-exports, and import aliases as described in
    `docs/import-aliases.md`) or in the same file;
  - a forwarder of `allowFontScaling` (see "Props handed on" below);
  - anything else is a component the scan does not know as text:
    `styled(Text)`, a library's `Text`, a wrapper that does not spread its
    own props onto the text (a spread of another object, such as
    `{...defaults}`, is not enough).
- Global defaults: `Text.defaultProps.allowFontScaling = …` and
  `TextInput.defaultProps.allowFontScaling = …`, and the key
  `allowFontScaling` in an object literal assigned to `Text.defaultProps` or
  `TextInput.defaultProps`, where `Text` and `TextInput` are react-native's
  (a TypeScript cast such as `(Text as any)` is taken off).
- The React version: the lock file's version of `react`; without one, the
  exact version declared in `package.json`.

Not read: props passed through a spread at the place of use
(`<Text {...rest} />`), elements made with `React.createElement`, and
defaults set in any other way.

## Props spreads

A spread attribute `{...X}` inside a component is a **props spread** when
`X` is, and no scope between the component and the spread declares the
same name again:

- the component's first parameter (`props`);
- the rest element of the object pattern that is the first parameter
  (`({ style, ...rest })`);
- the rest element of an object pattern declared with `const` or `let`
  directly in the component's body from one of those
  (`const { style, ...rest } = props`).

For a component inside `forwardRef(…)` or `memo(…)` the first parameter is
that of the inner function. Any other spread (`{...defaults}`,
`{...styles.text}`, `{...getProps()}`) does not make a text component.

## Attributes before a spread

An attribute written before a spread on the same element
(`<Text allowFontScaling={false} {...props} />`) is only a default: the spread can
replace it. Such a place is never evidence of a sure finding. Where its
value would make it evidence of a finding, it is evidence of the
check-by-hand finding of places, and its `value` is the value it would
have had followed by ` before a spread` (`false before a spread`,
`false on Label before a spread`). It is in the inventory as any place is.
An attribute written after the last spread of its element is read as
before. A rest element never holds the keys its pattern takes out before
it, so in `({ allowFontScaling: value, ...rest })` the spread `{...rest}` cannot
replace `allowFontScaling={value}` and does not count.

## Props handed on

Many components take a text prop and hand it on to the text inside:

```tsx
function Label({ allowFontScaling = false, ...rest }) {
  return (
    <View>
      <Text allowFontScaling={allowFontScaling} {...rest} />
    </View>
  );
}
```

- **Own prop:** inside a component declared at the top level (as above), a
  name bound by destructuring the component's first parameter, also when
  renamed (`{ allowFontScaling: value = false }`, given under the name `allowFontScaling`), or
  `p.allowFontScaling` when the first parameter is the identifier `p`.
- **Hand-on:** an attribute `allowFontScaling={X}` or
  `maxFontSizeMultiplier={X}` whose `X` is an own prop of the enclosing
  component, where no scope between the component and the attribute
  declares the name of `X` again (a parameter of an inner function, a
  `const`, `let` or `var`, a function or class declaration, a `catch`
  parameter, also through destructuring), and no spread that may hold the
  prop follows the attribute on the same element. A hand-on is not a place:
  it is in no finding and not in the inventory. An attribute that fails one
  of these conditions is an ordinary place whose value the scan cannot
  read.
- **Forwarder:** a component is a forwarder of a prop when it has a hand-on
  of that prop, whose own prop is given under the same name, on
  react-native's text element, on one of the app's text components, or on
  a forwarder of that prop. Forwarders of forwarders are found, up to five
  levels. A use of a forwarder with the prop (`<Label allowFontScaling={v} />`) is a
  place on a known text element.
- **Default place:** when the own prop of a hand-on has a default in the
  parameter list, the default is a place of its own, at the default's line,
  and follows the rules below as any place does. Its evidence `value` is
  `<v> (default of <component>)`; when the prop is handed on to something
  the scan does not know as text, `<v> (default of <component>) on
  <receiver>`.
- Anything else stays as it is: a local variable or an expression as the
  value (`allowFontScaling={scale}` where `scale` is computed in the component) is not
  a hand-on; the scan cannot read it, so it is a check-by-hand place. A
  hand-on to a component the scan does not know (one chosen at run time)
  makes no forwarder, so the uses of the component stay check by hand.

## Rules

Platform both, WCAG 1.4.4, rank high, no store date.

- `false` on a known text element: one sure finding with every such place as
  evidence (`setting: 'allowFontScaling'`, `value: 'false'`). When the same
  element also sets `maxFontSizeMultiplier`, the place's value is
  `false, with maxFontSizeMultiplier <value as written>` (at most 80
  characters), so that the fix can take both: the limit applies only when
  `allowFontScaling` is on, so `font-size-capped` gives no finding for it
  while scaling is off. The limit stays in that check's inventory. Where the
  `allowFontScaling` place is check by hand, nothing changes.
- A value the scan cannot read, a value that is not a boolean, or `false` on
  a component the scan does not know as text: one check-by-hand finding with
  every such place as evidence; `value` is the value as written, or
  `false on <component>`.
- `true`, `null` or `undefined`: nothing.
- A global default `false`: one finding per component (`Text`, `TextInput`),
  with the default's place as evidence
  (`setting: '<component>.defaultProps.allowFontScaling'`):
  - with React below 19.0.0: sure;
  - with React 19.0.0 or later, or no React version: check by hand.
- A global default whose value the scan cannot read: one more evidence item
  of the check-by-hand finding of places, with
  `value: '<component>.defaultProps: <value as written>'`.

- Several global defaults of `allowFontScaling` for the same component whose
  values are not all equal (a value the scan cannot read differs from every
  other): which line applies depends on the order in which the app loads
  its files, so none of them gives a global-default finding. Each that would
  give a finding is one more evidence item of the check-by-hand finding of
  places, with
  `value: '<component>.defaultProps: <value as written> (one of <n> defaults that differ)'`.
  Defaults with equal values are one finding with every default as
  evidence. The inventory lists every default.
- The check-by-hand finding of places names, at each place, why the scan is
  not sure: a value it cannot read, a component it does not know as text, a
  spread written after the attribute, or global defaults that differ.

## Platform facts and sources

- `allowFontScaling` says whether fonts scale to respect the Text Size
  accessibility settings; its default is `true`. Source: reactnative.dev,
  "Text".
- `maxFontSizeMultiplier` is the largest scale a font can reach when
  `allowFontScaling` is on. Source: reactnative.dev, "Text".
- WCAG success criterion 1.4.4 "Resize Text": text can be resized up to
  200 percent without loss of content or functionality (captions and images
  of text excepted).
- React 19 removed `defaultProps` for function components; class components
  keep it. Source: react.dev, "React 19 Upgrade Guide" (25 April 2024).
  Whether React Native's `Text` of a given version still takes a default set
  this way was not read, so with React 19 or later a global default is a
  check by hand.
