import {
  beforeSpread,
  handOns,
  TEXT_PROPS,
  textTarget,
  unreadHandOns,
  type HandOn,
} from '../model/text-components.ts';
import { clip, propertyName, sourceText as nodeText, unwrap } from '../model/util.ts';
import { jsxAttr, jsxName, walk } from '../model/walk.ts';
import { compareVersions, parseVersion, reactVersion } from '../version.ts';
import type { BabelNode, ParsedFile, ProjectModel, Resolved, TextProp } from '../types.ts';

export type { TextProp };
const DEFAULT_COMPONENTS = new Set(['Text', 'TextInput']);
const MAX_SOURCE = 80;

/**
 * A text prop written on a JSX element, or the default of a component's
 * parameter that the component hands on to text (then `defaultOf` is set).
 */
export interface TextPropPlace {
  file: string;
  line: number;
  prop: TextProp;
  /** The element's name as written; for a default place, the element the prop is handed on to. */
  component: string;
  /**
   * True when the element is react-native's text element, one of the app's
   * text components, or a forwarder of the prop.
   */
  known: boolean;
  value: Resolved;
  /** The value as written, at most 80 characters. */
  source: string;
  /** On a default place: the name of the component whose parameter default this is. */
  defaultOf?: string;
  /**
   * True when a spread attribute that may hold the prop follows the attribute
   * on the same element: the spread can replace the value, so the place is
   * never evidence of a sure finding.
   */
  beforeSpread?: boolean;
  /** The same number for every place read from one JSX element; unique within a scan. A default place has a number of its own. */
  element: number;
}

/** A global default: `Text.defaultProps.<prop> = …`, or `<prop>` in an object assigned to `Text.defaultProps`. */
export interface TextDefaultPlace {
  file: string;
  line: number;
  prop: TextProp;
  component: 'Text' | 'TextInput';
  value: Resolved;
  source: string;
}

/** The source text of a node, cut to 80 characters. */
function sourceText(file: ParsedFile, node: BabelNode): string {
  return clip(nodeText(file, node), MAX_SOURCE);
}

function isTextProp(name: string | null): name is TextProp {
  return name !== null && (TEXT_PROPS as string[]).includes(name);
}

/** `Text` or `TextInput` when `node` (a type cast around it taken off) is react-native's; otherwise null. */
function reactNativeComponent(model: ProjectModel, file: string, node: BabelNode): 'Text' | 'TextInput' | null {
  const n = unwrap(node);
  if (n.type === 'Identifier') {
    const imported = model.imports.importedName(file, n.name);
    if (imported.pkg === 'react-native' && DEFAULT_COMPONENTS.has(imported.name)) return imported.name as 'Text' | 'TextInput';
    return null;
  }
  const member = propertyName(n);
  if (member === null || !DEFAULT_COMPONENTS.has(member)) return null;
  const object = unwrap((n as BabelNode & { object: BabelNode }).object);
  if (object.type !== 'Identifier') return null;
  const imported = model.imports.importedName(file, object.name);
  return imported.pkg === 'react-native' && (imported.name === '*' || imported.name === 'default')
    ? (member as 'Text' | 'TextInput')
    : null;
}

/** The component whose `defaultProps` `node` is (`Text.defaultProps`, a cast taken off), or null. */
function defaultPropsOf(model: ProjectModel, file: string, node: BabelNode): 'Text' | 'TextInput' | null {
  const n = unwrap(node);
  if (propertyName(n) !== 'defaultProps') return null;
  return reactNativeComponent(model, file, (n as BabelNode & { object: BabelNode }).object);
}

/**
 * The default places of a file: one per parameter default that a component
 * hands on, at the default's line. When the component hands the same prop
 * on more than once, the place is known only when every receiver is known,
 * and names the first receiver that is not.
 */
function defaultPlaces(
  model: ProjectModel,
  file: string,
  parsed: ParsedFile,
  hands: HandOn[],
  nextElement: () => number,
): TextPropPlace[] {
  const groups = new Map<BabelNode, HandOn[]>();
  for (const h of hands) {
    if (h.own.default) groups.set(h.own.default, [...(groups.get(h.own.default) ?? []), h]);
  }
  const out: TextPropPlace[] = [];
  for (const [node, list] of groups) {
    for (const prop of TEXT_PROPS) {
      const of = list.filter((h) => h.prop === prop);
      if (of.length === 0) continue;
      const unknown = of.find((h) => !textTarget(model, file, h.element, prop).known);
      out.push({
        file,
        line: node.loc?.start.line ?? 0,
        prop,
        component: jsxName((unknown ?? of[0]!).element),
        known: !unknown,
        value: model.resolve(file, node),
        source: sourceText(parsed, node),
        defaultOf: of[0]!.component,
        element: nextElement(),
      });
    }
  }
  return out;
}

/** What `collectTextProps` found, per model: both text checks read the same result. */
const collected = new WeakMap<ProjectModel, { places: TextPropPlace[]; defaults: TextDefaultPlace[] }>();

/**
 * Every `allowFontScaling` and `maxFontSizeMultiplier` attribute on a JSX
 * element of the app's source (an attribute without a value is `true`), and
 * every global default of react-native's `Text` or `TextInput`. A hand-on (a
 * component handing its own prop on) is not a place; the default of its
 * parameter, when there is one, is. Props passed through a spread and
 * `React.createElement` calls are not read. Collected once per model; the
 * result is shared and must not be changed.
 */
export function collectTextProps(model: ProjectModel): { places: TextPropPlace[]; defaults: TextDefaultPlace[] } {
  let found = collected.get(model);
  if (!found) {
    found = collectAll(model);
    collected.set(model, found);
  }
  return found;
}

function collectAll(model: ProjectModel): { places: TextPropPlace[]; defaults: TextDefaultPlace[] } {
  const places: TextPropPlace[] = [];
  const defaults: TextDefaultPlace[] = [];
  let elements = 0;
  const nextElement = (): number => ++elements;
  for (const file of model.sourceFiles) {
    const parsed = model.ast(file);
    if (!parsed) continue;
    const hands = handOns(model, file);
    const handed = new Set(hands.map((h) => h.attr));
    const unread = unreadHandOns(model, file);
    const filePlaces: TextPropPlace[] = defaultPlaces(model, file, parsed, hands, nextElement);
    walk(parsed.program, (node) => {
      if (node.type === 'JSXElement') {
        let element = 0;
        for (const prop of TEXT_PROPS) {
          const attr = jsxAttr(node, prop);
          if (!attr || handed.has(attr.node)) continue;
          const { known, name } = textTarget(model, file, node, prop);
          const source = attr.expr ? sourceText(parsed, attr.expr) : 'true';
          const place: TextPropPlace = {
            file,
            line: attr.line,
            prop,
            component: name,
            known,
            // An own prop that is no hand-on: the scan cannot read what it holds.
            value: unread.has(attr.node)
              ? { kind: 'unknown', expr: source }
              : attr.expr
                ? model.resolve(file, attr.expr)
                : { kind: 'value', value: true },
            source,
            element: element || (element = nextElement()),
          };
          if (beforeSpread(model, file, node, attr.node, prop)) place.beforeSpread = true;
          filePlaces.push(place);
        }
        return;
      }
      if (node.type !== 'AssignmentExpression' || node.operator !== '=') return;
      // `Text.defaultProps.allowFontScaling = false`
      const prop = propertyName(unwrap(node.left));
      if (isTextProp(prop)) {
        const component = defaultPropsOf(model, file, (unwrap(node.left) as BabelNode & { object: BabelNode }).object);
        if (component) {
          defaults.push({
            file,
            line: node.loc?.start.line ?? 0,
            prop,
            component,
            value: model.resolve(file, node.right),
            source: sourceText(parsed, node.right),
          });
        }
        return;
      }
      // `Text.defaultProps = { ...Text.defaultProps, allowFontScaling: false }`
      const component = defaultPropsOf(model, file, node.left);
      const right = unwrap(node.right);
      if (!component || right.type !== 'ObjectExpression') return;
      for (const p of right.properties) {
        if (p.type !== 'ObjectProperty' || p.computed) continue;
        const key = p.key.type === 'Identifier' ? p.key.name : p.key.type === 'StringLiteral' ? p.key.value : null;
        if (!isTextProp(key)) continue;
        defaults.push({
          file,
          line: p.loc?.start.line ?? 0,
          prop: key,
          component,
          value: model.resolve(file, p.value),
          source: sourceText(parsed, p.value as BabelNode),
        });
      }
    });
    // In line order; the sort is stable, so places on one line keep their order.
    places.push(...filePlaces.sort((a, b) => a.line - b.line));
  }
  return { places, defaults };
}

/**
 * A place's value for the evidence: `<v>`, `<v> (default of <C>)`, followed
 * by ` on <receiver>` when `on` is set, and by ` before a spread` when a
 * spread follows the attribute.
 */
export function placeValue(place: TextPropPlace, v: string, on: boolean): string {
  let value = place.defaultOf ? `${v} (default of ${place.defaultOf})` : v;
  if (on) value = `${value} on ${place.component}`;
  return place.beforeSpread ? `${value} before a spread` : value;
}

/** True when the place is evidence of the sure finding "Text scaling is switched off". */
export function scalingSurelyOff(place: TextPropPlace): boolean {
  return (
    place.prop === 'allowFontScaling' &&
    place.known &&
    !place.beforeSpread &&
    place.value.kind === 'value' &&
    place.value.value === false
  );
}

/**
 * The `maxFontSizeMultiplier` places on elements whose text scaling is surely
 * switched off, keyed by element. The limit applies only when
 * `allowFontScaling` is on (reactnative.dev, "Text"), so on such an element
 * it does nothing.
 */
export function limitsWhereScalingOff(places: TextPropPlace[]): Map<number, TextPropPlace> {
  const off = new Set(places.filter(scalingSurelyOff).map((p) => p.element));
  const limits = new Map<number, TextPropPlace>();
  for (const p of places) {
    if (p.prop === 'maxFontSizeMultiplier' && off.has(p.element) && !limits.has(p.element)) limits.set(p.element, p);
  }
  return limits;
}

/** Two resolved values are equal when both are read and the same; a value the scan cannot read equals none. */
function sameValue(a: Resolved, b: Resolved): boolean {
  return a.kind === 'value' && b.kind === 'value' && a.value === b.value;
}

/**
 * The global defaults of one prop, grouped by component. A group whose
 * values are not all equal (a value the scan cannot read differs from every
 * other) is marked `differ`: which line applies depends on the order in
 * which the app loads its files.
 */
export function defaultGroups(
  defaults: TextDefaultPlace[],
  prop: TextProp,
): { component: TextDefaultPlace['component']; list: TextDefaultPlace[]; differ: boolean }[] {
  const groups = new Map<TextDefaultPlace['component'], TextDefaultPlace[]>();
  for (const d of defaults) {
    if (d.prop === prop) groups.set(d.component, [...(groups.get(d.component) ?? []), d]);
  }
  return [...groups].map(([component, list]) => ({
    component,
    list,
    differ: list.some((d) => !sameValue(d.value, list[0]!.value)) || (list.length > 1 && list[0]!.value.kind !== 'value'),
  }));
}

/** The evidence value of a global default the scan cannot judge. */
export function defaultValue(d: TextDefaultPlace, of: number, differ: boolean): string {
  return differ ? `${d.component}.defaultProps: ${d.source} (one of ${of} defaults that differ)` : `${d.component}.defaultProps: ${d.source}`;
}

/**
 * Whether a global default set through `defaultProps` takes effect: sure only
 * below React 19. React 19 removed `defaultProps` for function components
 * (react.dev, "React 19 Upgrade Guide"); whether React Native's `Text` of a
 * given version still takes such a default was not read.
 */
export function defaultsApply(model: ProjectModel): { sure: boolean; react: string } {
  const version = reactVersion(model);
  const numbers = version ? parseVersion(version) : null;
  return {
    sure: !!numbers && compareVersions(numbers, [19, 0, 0]) < 0,
    react: version ? `React ${version}` : 'an unknown React version',
  };
}
