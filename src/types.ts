// Shared types of the scanner. The JSON report (formatVersion 1) is documented
// field by field in docs/json-format-v1.md.

export type CheckId =
  | 'ios-orientation-locked'
  | 'large-screen-locked'
  | 'orientation-code-outdated'
  | 'size-read-once'
  | 'font-scaling-off'
  | 'font-size-capped'
  | 'tappable-unlabelled'
  | 'react-native-version'
  | 'ios-scene-lifecycle-missing'
  | 'ios-design-compat-key'
  | 'ios-deployment-target'
  | 'android-target-sdk'
  | 'android-edge-to-edge-opt-out'
  | 'android-restarts-on-resize'
  | 'new-architecture-off'
  | 'android-16kb-react-native'
  | 'android-16kb-library'
  | 'android-16kb-packaging';

/** The store dates of data/store-dates.json. */
export type StoreDateId =
  | 'play-target-36'
  | 'play-16kb'
  | 'apple-sdk-27'
  | 'apple-scene'
  | 'apple-design-key'
  | 'play-adaptive'
  | 'play-target-37';

/** A store's rule with its date, as announced and read on `readOn`. */
export interface StoreDate {
  id: StoreDateId;
  store: 'App Store' | 'Google Play';
  /** The date as text, for example `from April 2027`. */
  when: string;
  rule: string;
  source: string;
  /** The day the rule was read at its source (YYYY-MM-DD). */
  readOn: string;
}

/** A store date in a report: what this app has, and the findings that concern the date. */
export interface ReportStoreDate extends StoreDate {
  /** What the app has, for example `targets API 36`; null when the scanner cannot say. */
  app: string | null;
  /** Ids of the findings (not the accepted ones) whose `storeDate` is this date. */
  findings: string[];
  /** Ids of the accepted findings (`Report.accepted`) whose `storeDate` is this date. */
  accepted: string[];
}

export type Rank = 'high' | 'medium' | 'low';
export type Confidence = 'sure' | 'check-by-hand';
export type Platform = 'ios' | 'android' | 'both';

/** One place that supports a finding. Paths are relative to the app root and `/`-separated; lines are 1-based. */
export interface Evidence {
  file: string;
  line?: number;
  column?: number;
  setting?: string;
  value?: string;
  text?: string;
  /** Set when an entry of the team's config file accepts this place: the entry's reason. */
  accepted?: { reason: string };
}

export interface Finding {
  id: string;
  check: CheckId;
  title: string;
  rank: Rank;
  confidence: Confidence;
  platform: Platform;
  wcag: string[];
  evidence: Evidence[];
  explanation: string;
  /** What to change and where; where the change is the team's judgment, what to decide. */
  fix: string;
  /** The store date this finding concerns, when its setting is what the rule is about. */
  storeDate?: StoreDateId;
  /** Set on a sure finding whose fix begins with an upgrade of React Native. */
  upgrade?: true;
  /** Only on an accepted finding: the distinct reasons of its places, joined with ` / `. */
  intended?: { reason: string };
}

export interface NotChecked {
  what: string;
  reason: string;
}

export interface InventoryItem {
  check: CheckId;
  file: string;
  line: number;
  value: number | string | null;
  resolved: boolean;
}

export interface CheckResult {
  findings: Finding[];
  notChecked: NotChecked[];
  inventory: InventoryItem[];
}

export interface Check {
  id: CheckId;
  run(model: ProjectModel): CheckResult;
}

/** The text of a config file, or that the file is larger than 1 MB and was not read. */
export type ConfigText = { text: string } | { tooLarge: true };

export interface ScanOptions {
  /** The folder the scan starts in: the app itself, or a folder above it. */
  root: string;
  /** The app folder, relative to `root` (the command line's --root). */
  rootOverride?: string;
  noCodeText?: boolean;
  now?: Date;
  /**
   * A config file given on the command line (--config), read there: its base
   * name and its text. The app's own config file is then not read.
   */
  config?: { name: string; source: ConfigText };
}

/**
 * A default exclude (`__tests__/`, `*.test.*`) with how many folders or files
 * it skipped, or an ignore pattern of the config file as written
 * (`config: true`) with how many source and native files it left out, also
 * below a folder it matched.
 */
export interface ExcludedEntry {
  what: string;
  count: number;
  /** Set on an entry that comes from the config file's `ignore`. */
  config?: true;
}

export type AppKind = 'bare' | 'expo' | 'expo-with-native' | 'unknown';

export interface Report {
  formatVersion: 1;
  /** `checks`: the ids of the checks run, in the order they ran. */
  scanner: { name: string; version: string; checks: string[] };
  scannedAt: string;
  app: {
    root: string;
    kind: AppKind;
    platforms: ('ios' | 'android')[];
    reactNative: string | null;
  };
  summary: {
    counts: Record<Rank, Record<Confidence, number>>;
    filesRead: number;
    excluded: ExcludedEntry[];
  };
  storeDates: ReportStoreDate[];
  findings: Finding[];
  accepted: Finding[];
  notChecked: NotChecked[];
  inventory: InventoryItem[];
  staleConfig: string[];
  /** What of the team's config file was applied. */
  config: {
    file: string | null;
    textComponents: { name: string; from?: string }[];
    ignore: string[];
    /** The base name of the config file given on the command line (--config); absent without the option. */
    commandLineFile?: string;
  };
}

/** A node of a Babel-format syntax tree (from @babel/parser, or hermes-parser in Babel mode). */
export type BabelNode = import('@babel/types').Node;

/** A parsed source file. `text` is the file's text without a byte order mark; node offsets index into it. */
export interface ParsedFile {
  rel: string;
  program: import('@babel/types').Program;
  text: string;
  parser: 'babel' | 'hermes';
}

export interface ParseFailure {
  rel: string;
  /** The reason for the note: `could not parse: …`. */
  error: string;
}

/** A JSX attribute as read from an element. `expr` is null when written without a value (`<Text allowFontScaling />`, meaning true). */
export interface AttrValue {
  name: string;
  node: BabelNode;
  expr: BabelNode | null;
  line: number;
  column: number;
}

/** The value of an expression, when the scanner can work it out from the app's source. */
export type Resolved =
  | { kind: 'value'; value: number | string | boolean | null }
  | { kind: 'unknown'; expr: string };

/**
 * One import alias. `from` as written: `components`, `components/*`, `#/*`,
 * `*` (TypeScript `paths`) or `components`, `#` (Babel's module-resolver);
 * `to`: paths relative to the app root, `/`-separated, tried in order.
 */
export interface AliasRule {
  from: string;
  to: string[];
  source: 'tsconfig' | 'babel';
}

/** The app's import aliases. `roots`: folders bare names are resolved from; `files`: the config files read. */
export interface AliasInfo {
  rules: AliasRule[];
  roots: string[];
  files: string[];
}

/** The text props checks 5 and 6 read. */
export type TextProp = 'allowFontScaling' | 'maxFontSizeMultiplier';

/** Imports between the app's own files. */
export interface ImportGraph {
  /**
   * The app file an import points to: a relative path, or a name that an
   * import alias or a root folder leads to a file of the app. Null for
   * packages and files not found.
   */
  resolveImport(fromRel: string, source: string): string | null;
  /**
   * Where a name used in `fromRel` comes from. Imported from an app file
   * (through a relative path or an alias): `{ from: file, name: exported
   * name }` (`default` for a default import, `*` for a namespace). Imported
   * from a package: `{ from: null, name, pkg }`. A relative import that
   * cannot be resolved: `{ from: null, name }`.
   * Not imported: `{ from: fromRel, name: localName }`.
   */
  importedName(fromRel: string, localName: string): { from: string | null; name: string; pkg?: string };
}

/** A value read from a settings file, with where it was read. */
export interface Located<T> {
  value: T;
  file: string;
  line: number;
  /** The setting's path as written, for example `expo.ios.requireFullScreen`. */
  setting: string;
}

/** A property-list value. Dates and data are kept as their text. */
export type PlistValue = string | number | boolean | PlistValue[] | { [key: string]: PlistValue };

/** A plist read from XML, with the line of every value. */
export interface ReadPlist {
  value: PlistValue;
  /**
   * The value at `path` (dictionary keys; array indices as decimal strings) and
   * its line: the line of the `<key>` for a dictionary entry, of the value's
   * opening tag for an array item. `[]` is the root.
   */
  getKey(path: string[]): { value: PlistValue; line: number } | undefined;
}

/** A build setting of the app target: its distinct values over the build configurations. */
export interface BuildSetting {
  values: string[];
  /** False when a value holds a build-setting variable (`$(…)` or `${…}`). */
  resolved: boolean;
}

export interface IosInfo {
  /** The app target's Info.plist, relative to `ios/` (from `plistFile` once the reader allowed it); null when it cannot be determined. */
  appPlist: string | null;
  /**
   * The app target's Info.plist as evidence names it: the path of the file
   * read, relative to the app's root (`AppReader.evidencePath`); null when the
   * reader did not allow it.
   */
  plistFile: string | null;
  /** The plists considered when `appPlist` is null, relative to `ios/`. */
  candidates: string[];
  /** The app target's Info.plist, when it could be read. */
  plist: ReadPlist | null;
  /** `ios/**` Swift and Objective-C files, relative to the app root, without default excludes and the config's ignore patterns. */
  nativeFiles: string[];
  /**
   * `ios/**` Swift and Objective-C files without default excludes, whatever
   * the config's ignore patterns say: the files searched for a method that
   * makes a finding less sure. Reading more never makes a finding more sure.
   */
  searchedNativeFiles: string[];
  /** The Xcode project file of the app target, relative to `ios/` (`App.xcodeproj/project.pbxproj`). */
  project: string | null;
  /** The app target's name; null when there is not exactly one app target. */
  target: string | null;
  /**
   * A build setting of the app target: for each build configuration the
   * target-level value, otherwise the project-level value of the configuration
   * with the same name. Null when it is set in neither, or when there is no app target.
   */
  setting(name: string): BuildSetting | null;
  /**
   * `ios/Podfile`, when there is one: its lines as written, each without its
   * comment (from a `#` outside a string to the line's end; a line inside
   * `=begin`/`=end` is empty). Line `i + 1` of the file is `lines[i]`.
   */
  podfile: { file: string; lines: string[] } | null;
  /**
   * `ios/Podfile.properties.json` (written by Expo's prebuild), when there is
   * one and it parses: its top-level keys whose values are strings, booleans or
   * numbers, each value as text with the first line that holds `"<key>"`.
   */
  podfileProperties: { file: string; values: Record<string, { value: string; line: number }> } | null;
}

export type ManifestAttrs = Record<string, { value: string; line: number }>;

/** An `<item name="…">` of a resource file, with its text content trimmed. */
export interface ResourceItem {
  file: string;
  line: number;
  name: string;
  value: string;
}

export interface AndroidInfo {
  /** The app manifest, relative to the app root; null when there is none. */
  manifest: string | null;
  /**
   * `<activity>` elements of the app manifest. Attribute keys in the Android
   * namespace are written `android:<name>` whatever prefix the file uses.
   * `optOut`: the property `android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY`
   * is set to `true` on the element; `optOutValue`: that property's value as
   * written, when the element holds the property.
   */
  activities: { name: string; launcher: boolean; attrs: ManifestAttrs; optOut: boolean; optOutValue?: string; line: number }[];
  application: { attrs: ManifestAttrs; optOut: boolean; optOutValue?: string };
  /**
   * The target SDK of the app's build file. When its target SDK lines give
   * different values, it is not resolved, `evidence.value` holds the values as
   * written joined with `, `, and `lines` holds every line with the value it
   * resolves to (null when it does not).
   */
  targetSdk: {
    value: number | null;
    evidence: Evidence;
    resolved: boolean;
    lines?: { value: number | null; evidence: Evidence }[];
  };
  /** `android/gradle.properties`, when there is one: each key's value and line; a later line for the same key wins. */
  gradleProperties: { file: string; values: Record<string, { value: string; line: number }> } | null;
  /** Every `<item name="…">` of the `*.xml` files in `android/app/src/main/res/values*` folders, by folder and file name. */
  resourceItems: ResourceItem[];
}

export interface ExpoInfo {
  /** The Expo config file read: `app.config.{ts,js,mjs,cjs}` or `app.json`. */
  file: string;
  /** True only when no object literal for the config was found; then `values` and `unresolved` are empty. */
  dynamic: boolean;
  /** Keys whose value is a literal that no later spread can override. `newArchEnabled` is the key at the config's root. */
  values: {
    orientation?: Located<string>;
    requireFullScreen?: Located<boolean>;
    androidScreenOrientation?: Located<string>;
    newArchEnabled?: Located<boolean>;
  };
  /**
   * Keys present whose value the scanner cannot read: `key` as written below
   * the config's root (`orientation`, `ios.requireFullScreen`), `expr` the
   * value's source text, followed by ` (a spread follows)` when a literal may
   * be overridden by a spread.
   */
  unresolved: { key: string; expr: string; line: number }[];
  /** Config plugin names written as string literals in a `plugins` array. */
  plugins: string[];
}

export interface LockInfo {
  /** The lock file read, relative to the app root; null when there is none. */
  file: string | null;
  binary: boolean;
  /** Resolved versions of the packages declared in package.json. */
  versions: Map<string, string>;
  /** Ranges declared in package.json (dependencies and devDependencies). */
  declared: Map<string, string>;
  /** Why a lock file present could not be read or parsed: the reason of the note. */
  error?: string;
}

/** An entry of `intended`: places of a check the team accepts. `entry` is its number in the file, from 1. */
export interface ConfigIntended {
  check: CheckId;
  where: string;
  reason: string;
  entry: number;
}

/** An entry of `textComponents`: a component the scan takes as text. `entry` is its number in the file, from 1. */
export interface ConfigTextComponent {
  name: string;
  from?: string;
  entry: number;
}

/** What the team decides in its configuration file, `.mobile-modernizer.yml`: only the entries that can be applied. */
export interface Config {
  /** The file read: `.mobile-modernizer.yml`, or the base name of a file given with --config; null when there is none or it could not be read. */
  file: string | null;
  intended: ConfigIntended[];
  textComponents: ConfigTextComponent[];
  ignore: string[];
  /** The entry number in the file of each pattern of `ignore`, in the same order. */
  ignoreEntries: number[];
  /** Taken and not used yet. */
  pressables: string[];
}

/** Tappable components, keyed `file#exportName` (app components) or `pkg#name` (packages). */
export type PressableRegistry = Map<
  string,
  { kind: 'builtin' | 'wrapper' | 'config'; setsRole: boolean; setsLabel: boolean; forwards: boolean; definedAt?: Evidence }
>;

/** The read-only project model the checks run on. */
export interface ProjectModel {
  /** Absolute path of the app root. Never written into a report. */
  root: string;
  /** The app root's real path (symbolic links resolved). Never written into a report. */
  realRoot: string;
  kind: AppKind;
  platforms: ('ios' | 'android')[];
  /** The app's source files, relative to `root`, sorted. */
  sourceFiles: string[];
  /** What was left out: one entry per default exclude or ignore pattern, sorted by `what`. */
  excluded: ExcludedEntry[];
  notChecked: NotChecked[];
  packageJson: Record<string, unknown> | null;
  /**
   * Reads a file of the app as UTF-8 text, relative to `root`, through the
   * model's reader: a path or a symbolic link that leaves the app is refused
   * (`ReadRefused`, noted in `notChecked`).
   */
  readText(rel: string): string;
  /** The syntax tree of a source file, parsed on first use; null when it cannot be read or parsed (then listed in `notChecked`). */
  ast(rel: string): ParsedFile | null;
  imports: ImportGraph;
  /** The import aliases read from the app's TypeScript and Babel configs. */
  aliases: AliasInfo;
  /** The value of an expression node of file `rel`. */
  resolve(rel: string, node: unknown): Resolved;
  ios: IosInfo | null;
  android: AndroidInfo | null;
  expo: ExpoInfo | null;
  lock: LockInfo | null;
  pressables: PressableRegistry;
  textComponents: Set<string>;
  /**
   * The app's components that hand a text prop they are given on to text,
   * keyed as `textComponents`: the props each one hands on.
   */
  textForwarders: Map<string, Set<TextProp>>;
  config: Config;
}
