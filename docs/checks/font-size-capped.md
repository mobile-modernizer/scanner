# `font-size-capped`: text size limits below 2

## What it reads

- Every JSX attribute `maxFontSizeMultiplier` in the app's source files, on
  any element, with its value resolved as other values are (a literal, a
  `const` in the same file, a constant imported from another file of the
  app, a member of an object built from literals).
- Which element carries it, as `font-scaling-off` reads it: react-native's
  `Text`, `TextInput` and `Animated.Text`, react-native-reanimated's
  `Animated.Text` (its default or namespace import), or one of the app's own text
  components (a component whose returned JSX root is a text element with a
  props spread, so that its props reach the text; see "Props spreads"
  below), or a forwarder of
  `maxFontSizeMultiplier` (see "Props handed on" below); anything else is a
  component the scan does not know as text. Components are found through
  the app's imports, including import aliases (`docs/import-aliases.md`).
- Global defaults: `Text.defaultProps.maxFontSizeMultiplier = …` and
  `TextInput.defaultProps.maxFontSizeMultiplier = …`, and the key
  `maxFontSizeMultiplier` in an object literal assigned to
  `Text.defaultProps` or `TextInput.defaultProps` (react-native's; a
  TypeScript cast is taken off).
- The React version: the lock file's version of `react`; without one, the
  exact version declared in `package.json`.

Not read: props passed through a spread at the place of use, elements made
with `React.createElement`, and defaults set in any other way.

## Inventory

Every place (a default place included, at the default's line) and every
global default is one item of the report's `inventory`, whatever its value and component: `value` is the number, or
`null`; `resolved` is false when the scan cannot read the value or it is not
a number. See `docs/json-format-v1.md`.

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
(`<Text maxFontSizeMultiplier={1.2} {...props} />`) is only a default: the spread can
replace it. Such a place is never evidence of a sure finding. Where its
value would make it evidence of a finding, it is evidence of the
check-by-hand finding of places, and its `value` is the value it would
have had followed by ` before a spread` (`1.2 before a spread`,
`1.2 on Label before a spread`). It is in the inventory as any place is.
An attribute written after the last spread of its element is read as
before. A rest element never holds the keys its pattern takes out before
it, so in `({ maxFontSizeMultiplier: value, ...rest })` the spread `{...rest}` cannot
replace `maxFontSizeMultiplier={value}` and does not count.

## Props handed on

Many components take a text prop and hand it on to the text inside:

```tsx
function Label({ maxFontSizeMultiplier = 1.5, ...rest }) {
  return (
    <View>
      <Text maxFontSizeMultiplier={maxFontSizeMultiplier} {...rest} />
    </View>
  );
}
```

- **Own prop:** inside a component declared at the top level (as above), a
  name bound by destructuring the component's first parameter, also when
  renamed (`{ maxFontSizeMultiplier: value = 1.5 }`, given under the name `maxFontSizeMultiplier`), or
  `p.maxFontSizeMultiplier` when the first parameter is the identifier `p`.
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
  levels. A use of a forwarder with the prop (`<Label maxFontSizeMultiplier={v} />`) is a
  place on a known text element.
- **Default place:** when the own prop of a hand-on has a default in the
  parameter list, the default is a place of its own, at the default's line,
  and follows the rules below as any place does. Its evidence `value` is
  `<v> (default of <component>)`; when the prop is handed on to something
  the scan does not know as text, `<v> (default of <component>) on
  <receiver>`.
- Anything else stays as it is: a local variable or an expression as the
  value (`maxFontSizeMultiplier={scale}` where `scale` is computed in the component) is not
  a hand-on; the scan cannot read it, so it is a check-by-hand place. A
  hand-on to a component the scan does not know (one chosen at run time)
  makes no forwarder, so the uses of the component stay check by hand.

## Rules

Platform both, WCAG 1.4.4, no store date.

- A number `v` with `1 <= v < 2` on a known text element is a sure place.
  The sure places make at most two findings, by rank:
  - every place with `v < 1.5`: one finding, rank high, titled
    `Text size capped below 1.5×`;
  - every place with `1.5 <= v`: one finding, rank medium, titled
    `Text size capped below 2×`.
  Each place keeps its value in the evidence (`setting: 'maxFontSizeMultiplier'`,
  `value: '<v>'`, or `<v> (default of <component>)`); the evidence is ordered
  by value, then file, then line. The explanation names the distinct values
  in rising order with the number of places of each (`1 (2 places), 1.2 (1 place)`).
  When a place of the high finding has the value 1, the explanation adds that
  text there does not grow at all. A global default of 1 says the same in its
  own finding.
- A limit on an element whose text scaling is surely switched off (the same
  element holds an `allowFontScaling` place of the sure finding of
  `font-scaling-off`) does nothing, because `maxFontSizeMultiplier` applies only
  when `allowFontScaling` is on. It is in no finding of this check, sure or
  check by hand; it stays in the inventory, and the place of the scaling
  finding names it (`false, with maxFontSizeMultiplier <value as written>`).
  Where the `allowFontScaling` place is check by hand, or the element sets no
  `allowFontScaling`, the limit is judged as any other place.
- `0` (no maximum), a number of 2 or more, `null` or `undefined` (inherit):
  inventory only.
- A value the scan cannot read, a value that is not a number, a number below
  1 other than 0, or a number `1 <= v < 2` on a component the scan does not
  know as text: one check-by-hand finding, rank medium, with every such
  place as evidence; `value` is the value as written, or `<v> on <component>`.
  A numeric literal below 1 other than 0 (with a unary minus where written,
  such as `0.9`, `-1` or `.5`) has the value
  `<v>, a value React Native's documentation gives no meaning for`, with `<v>`
  as written. `Infinity`, `NaN`, strings and other expressions keep the value
  as written.
- A global default with a number `1 <= v < 2`: one finding per component
  (`Text`, `TextInput`), ranked by the value as above; sure with React below
  19.0.0, check by hand with React 19.0.0 or later or no React version. When
  a component has several such defaults with the same value, every one is
  evidence.
- A global default of `0`, of 2 or more, `null` or `undefined`: inventory
  only. A global default the scan cannot read, or below 1 other than 0: one
  more evidence item of the check-by-hand finding, with
  `value: '<component>.defaultProps: <value as written>'`.

- Several global defaults of `maxFontSizeMultiplier` for the same component whose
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
  spread written after the attribute, global defaults that differ, or a value
  React Native's documentation gives no meaning for.

## Platform facts and sources

- `maxFontSizeMultiplier` is the largest scale a font can reach when
  `allowFontScaling` is on: `null` or `undefined` inherits from the parent
  node or the global default (0); `0` means no maximum; a value of 1 or more
  sets the maximum. Source: reactnative.dev, "Text" (version 0.80 of the
  page). A value below 1 other than 0 is not documented, so the scan does not
  judge it. Because the limit applies
  only when `allowFontScaling` is on, a limit next to `allowFontScaling={false}`
  on the same element does nothing.
- WCAG success criterion 1.4.4 "Resize Text": text can be resized up to 200
  percent without loss of content or functionality (captions and images of
  text excepted). A maximum below 2 keeps text from growing to 200 percent.
- React 19 removed `defaultProps` for function components; class components
  keep it. Source: react.dev, "React 19 Upgrade Guide" (25 April 2024).
  Whether React Native's `Text` of a given version still takes a default set
  this way was not read, so with React 19 or later a global default is a
  check by hand.
