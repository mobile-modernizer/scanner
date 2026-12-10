import { makeFinding } from '../finding.ts';
import { maskNative } from '../model/native-text.ts';
import { errorReason } from '../model/reader.ts';
import { propertyName, requiredModule, sourceText, unwrap } from '../model/util.ts';
import { walk } from '../model/walk.ts';
import { exactVersion } from '../version.ts';
import type { BabelNode, Check, CheckResult, Confidence, Evidence, Finding, NotChecked, ParsedFile, ProjectModel } from '../types.ts';

const ID = 'orientation-code-outdated';

// ---------------------------------------------------------------------------
// Native iOS code

/**
 * Offset ranges of a native file that run only on some iOS versions or builds:
 * the blocks of an `if #available`/`if (@available(…))`/`#unavailable` and the
 * `else` blocks that follow them, a declaration marked `@available(…)`, and the
 * lines between `#if…` and `#endif`. `masked` is the file after `maskNative`.
 */
function conditionalRanges(masked: string): [number, number][] {
  const ranges: [number, number][] = [];
  const stack: { start: number; conditional: boolean }[] = [];
  let headerStart = 0;
  let previousConditional = false;
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i];
    if (c === '{') {
      const header = masked.slice(headerStart, i);
      const conditional =
        /[#@](?:un)?available\b/.test(header) || (previousConditional && /^\s*else\b/.test(header));
      stack.push({ start: i, conditional });
      headerStart = i + 1;
      previousConditional = false;
    } else if (c === '}') {
      const block = stack.pop();
      if (block?.conditional) ranges.push([block.start, i + 1]);
      previousConditional = block?.conditional ?? false;
      headerStart = i + 1;
    } else if (c === ';') {
      headerStart = i + 1;
      previousConditional = false;
    }
  }
  for (const block of stack) if (block.conditional) ranges.push([block.start, masked.length]);

  // Preprocessor (Objective-C) and compilation conditions (Swift).
  const depthStarts: number[] = [];
  let offset = 0;
  for (const line of masked.split('\n')) {
    if (/^\s*#\s*if(?:def|ndef)?\b/.test(line)) depthStarts.push(offset);
    else if (/^\s*#\s*endif\b/.test(line)) {
      const start = depthStarts.pop();
      if (start !== undefined) ranges.push([start, offset + line.length]);
    }
    offset += line.length + 1;
  }
  for (const start of depthStarts) ranges.push([start, masked.length]);
  return ranges;
}

interface NativeKind {
  key: string;
  pattern: RegExp;
  setting: string;
  rank: 'high' | 'medium';
  wcag: string[];
  fix: string;
  /** Whether a match is a place, and how sure: see `uideviceReceiver` and `statusBarReceiver`. */
  receiver: (masked: string, at: number) => { confidence: Confidence; reason?: string } | null;
  sure: { title: string; explanation: string };
  byHand: { title: string; explanation: string };
}

/** The masked text of the line that holds `at`, up to `at`, and of the line directly above it. */
function lineContext(masked: string, at: number): { before: string; whole: string; above: string } {
  const start = masked.lastIndexOf('\n', at - 1) + 1;
  let end = masked.indexOf('\n', at);
  if (end < 0) end = masked.length;
  const aboveStart = start > 0 ? masked.lastIndexOf('\n', start - 2) + 1 : start;
  return { before: masked.slice(start, at), whole: masked.slice(start, end), above: masked.slice(aboveStart, Math.max(aboveStart, start - 1)) };
}

/** The call's own receiver is `UIDevice.current` (Swift) or `[UIDevice currentDevice]` (Objective-C), spaces and line breaks allowed. */
const SWIFT_UIDEVICE_RECEIVER = /(?:^|[^A-Za-z0-9_.])UIDevice\s*\.\s*current\s*\.\s*$/;
const OBJC_UIDEVICE_RECEIVER = /\[\s*\[\s*UIDevice\s+currentDevice\s*\]\s*$/;

/**
 * `setValue … forKey "orientation"` is a call on UIDevice when the text
 * directly before `setValue` is the receiver `UIDevice.current.` or
 * `[[UIDevice currentDevice]`: sure. When the file names `UIDevice`
 * elsewhere, the receiver may be UIDevice: check by hand. Otherwise it is a
 * call on something else (a dictionary, `UserDefaults`): no place.
 */
function uideviceReceiver(masked: string, at: number): { confidence: Confidence; reason?: string } | null {
  const before = masked.slice(0, at);
  if (SWIFT_UIDEVICE_RECEIVER.test(before) || OBJC_UIDEVICE_RECEIVER.test(before)) return { confidence: 'sure' };
  if (/\bUIDevice\b/.test(masked)) return { confidence: 'check-by-hand', reason: 'receiver not read' };
  return null;
}

/** `statusBarOrientation` read on UIApplication when `UIApplication` or `sharedApplication` stands on its line or the line above. */
function statusBarReceiver(masked: string, at: number): { confidence: Confidence; reason?: string } {
  const line = lineContext(masked, at);
  const app = /\b(?:UIApplication|sharedApplication)\b/;
  return app.test(line.whole) || app.test(line.above)
    ? { confidence: 'sure' }
    : { confidence: 'check-by-hand', reason: 'receiver not read' };
}

const UIDEVICE_EXPLANATION =
  'UIKit reports setting the orientation this way as unsupported and names UIWindowScene.requestGeometryUpdate(_:) in its place;';
const STATUS_BAR_EXPLANATION =
  "UIApplication.statusBarOrientation is deprecated since iOS 13; Apple names the window scene's orientation in its place.";

const NATIVE_KINDS: NativeKind[] = [
  {
    key: 'uidevice',
    // `[[UIDevice currentDevice] setValue:@(…) forKey:@"orientation"]` and
    // `UIDevice.current.setValue(…, forKey: "orientation")`, also over several lines.
    pattern: /\bsetValue\s*[:(](?:(?!setValue)[^;{}])*?forKey\s*:?\s*@?"orientation"/g,
    setting: 'setValue:forKey: "orientation"',
    rank: 'high',
    wcag: ['1.3.4'],
    fix: 'Replace this with UIWindowScene.requestGeometryUpdate(_:), available from iOS 16.',
    receiver: uideviceReceiver,
    sure: {
      title: 'Orientation code that iOS 27 ignores',
      explanation:
        'This code sets the orientation through UIDevice. UIKit reports that as unsupported and names UIWindowScene.requestGeometryUpdate(_:) in its place; on iOS 27 the call has no effect.',
    },
    byHand: {
      title: 'Orientation code that iOS 27 may ignore',
      explanation: `This code may set the orientation through UIDevice. Each place names why the scan is not sure: the call stands in a branch for some iOS versions, or the scan did not read what it is called on. ${UIDEVICE_EXPLANATION} on iOS 27 such a call has no effect.`,
    },
  },
  {
    key: 'statusbar',
    // A member or a message only: `.statusBarOrientation`, `[app statusBarOrientation]`,
    // `setStatusBarOrientation:`. A variable of that name is none.
    pattern: /(?<=\.\s*)\bstatusBarOrientation\b|\bstatusBarOrientation(?=\s*\])|\bsetStatusBarOrientation\b/g,
    setting: 'statusBarOrientation',
    rank: 'medium',
    wcag: [],
    fix: 'Read the orientation from the window scene in place of statusBarOrientation.',
    receiver: statusBarReceiver,
    sure: { title: 'Deprecated statusBarOrientation in native code', explanation: STATUS_BAR_EXPLANATION },
    byHand: {
      title: 'Possibly deprecated statusBarOrientation in native code',
      explanation: `These lines read or set a statusBarOrientation, and the scan did not read on what. ${STATUS_BAR_EXPLANATION}`,
    },
  },
];

/** Line (1-based) and column (0-based) of an offset. */
function position(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset; i++) {
    if (text[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: offset - lineStart };
}

function nativeResult(model: ProjectModel): { findings: Finding[]; notChecked: NotChecked[] } {
  const notChecked: NotChecked[] = [];
  // Places by kind and confidence: a finding has one confidence.
  const groups = new Map<string, { kind: NativeKind; confidence: Confidence; evidence: Evidence[] }>();
  for (const file of model.ios?.nativeFiles ?? []) {
    let text: string;
    try {
      text = model.readText(file).replace(/^\uFEFF/, '');
    } catch (e) {
      notChecked.push({ what: file, reason: errorReason(e, 'read') });
      continue;
    }
    // Comments and strings left out; a string that is exactly `orientation` is
    // kept: it is the key of `setValue:forKey:`.
    const masked = maskNative(text, file.endsWith('.swift'), {
      strings: true,
      keepString: (content) => content === 'orientation',
    });
    const ranges = conditionalRanges(masked);
    for (const kind of NATIVE_KINDS) {
      for (const m of masked.matchAll(kind.pattern)) {
        const at = m.index;
        const receiver = kind.receiver(masked, at);
        if (!receiver) continue;
        const reasons = receiver.reason ? [receiver.reason] : [];
        // Code that runs only on some iOS versions or builds: whether it runs on
        // iOS 27 is the team's to check. A deprecated property stays deprecated
        // in any branch, so only the UIDevice call is judged by its branch.
        if (kind.key === 'uidevice' && ranges.some(([s, e]) => at >= s && at < e)) reasons.unshift('in a version branch');
        const confidence: Confidence = reasons.length > 0 ? 'check-by-hand' : 'sure';
        const k = `${kind.key}:${confidence}`;
        let group = groups.get(k);
        if (!group) {
          group = { kind, confidence, evidence: [] };
          groups.set(k, group);
        }
        const evidence: Evidence = { file, ...position(text, at), setting: kind.setting };
        if (reasons.length > 0) evidence.value = reasons.join(', ');
        group.evidence.push(evidence);
      }
    }
  }
  const findings = [...groups.values()].map(({ kind, confidence, evidence }) => {
    const texts = confidence === 'sure' ? kind.sure : kind.byHand;
    return makeFinding({
      key: `${kind.key}:${confidence}`,
      check: ID,
      title: texts.title,
      rank: kind.rank,
      confidence,
      platform: 'ios',
      wcag: kind.wcag,
      evidence,
      explanation: texts.explanation,
      fix: kind.fix,
    });
  });
  return { findings, notChecked };
}

// ---------------------------------------------------------------------------
// Lock calls in the app's JavaScript

const LOCKER_METHODS = new Set([
  'lockToPortrait',
  'lockToLandscape',
  'lockToLandscapeLeft',
  'lockToLandscapeRight',
  'lockToPortraitUpsideDown',
]);
// `lockToAllOrientationsButUpsideDown` leaves both orientations open: not a lock.
const LIBRARIES: Record<string, Set<string>> = {
  'react-native-orientation-locker': LOCKER_METHODS,
  'react-native-orientation': LOCKER_METHODS,
  'expo-screen-orientation': new Set(['lockAsync', 'lockPlatformAsync']),
};
/** `ScreenOrientation.OrientationLock` members that keep one orientation. */
const EXPO_LOCKS = new Set(['PORTRAIT', 'PORTRAIT_UP', 'PORTRAIT_DOWN', 'LANDSCAPE', 'LANDSCAPE_LEFT', 'LANDSCAPE_RIGHT']);
/** Members that leave the orientation open. */
const EXPO_OPEN = new Set(['DEFAULT', 'ALL', 'OTHER', 'UNKNOWN']);


/**
 * The library and method a call goes to, recognised by where the called name
 * is imported from: `Lib.method()` with a default, namespace or `require`
 * import of the library; `method()` with a named (or renamed) import of the
 * method; `require('lib').method()`.
 */
function calledMethod(model: ProjectModel, rel: string, callee: BabelNode): { library: string; method: string } | null {
  if (callee.type === 'Identifier') {
    const imported = model.imports.importedName(rel, callee.name);
    if (imported.pkg && LIBRARIES[imported.pkg]?.has(imported.name)) return { library: imported.pkg, method: imported.name };
    return null;
  }
  const method = propertyName(callee);
  if (method === null || (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression')) return null;
  const object = unwrap(callee.object);
  let library: string | null = null;
  if (object.type === 'Identifier') {
    const imported = model.imports.importedName(rel, object.name);
    if (imported.pkg && (imported.name === 'default' || imported.name === '*')) library = imported.pkg;
  } else {
    library = requiredModule(object);
  }
  if (library === null || !LIBRARIES[library]?.has(method)) return null;
  return { library, method };
}

/** A lock call is sure, unreadable (check by hand), or not a lock. */
function lockKind(method: string, args: BabelNode[]): 'sure' | 'check-by-hand' | null {
  if (LOCKER_METHODS.has(method)) return 'sure';
  if (method === 'lockPlatformAsync') return 'check-by-hand';
  // lockAsync(<lock>): judged by the argument's last member name.
  const arg = args[0] ? unwrap(args[0]) : null;
  const name = arg ? propertyName(arg) : null;
  if (name !== null && EXPO_LOCKS.has(name)) return 'sure';
  if (name !== null && EXPO_OPEN.has(name)) return null;
  return 'check-by-hand';
}

const FUNCTION_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ObjectMethod',
  'ClassMethod',
  'ClassPrivateMethod',
]);

/**
 * The nearest `if` or conditional expression whose branch holds the call,
 * inside the call's own function, as `when: <test>`; in the `else` branch,
 * `when: !(<test>)`. Undefined when there is none.
 */
function condition(file: ParsedFile, call: BabelNode, parents: readonly BabelNode[]): string | undefined {
  let child: BabelNode = call;
  for (let i = parents.length - 1; i >= 0; i--) {
    const p = parents[i]!;
    if (FUNCTION_TYPES.has(p.type)) return undefined;
    if ((p.type === 'IfStatement' || p.type === 'ConditionalExpression') && child !== p.test) {
      const test = sourceText(file, p.test);
      return child === p.consequent ? `when: ${test}` : `when: !(${test})`;
    }
    child = p;
  }
  return undefined;
}

interface LockCall {
  library: string;
  confidence: Confidence;
  evidence: Evidence;
}

/** Nodes whose source text shows how a lock method used as a value is used. */
const USE_TYPES = new Set([
  'CallExpression',
  'OptionalCallExpression',
  'NewExpression',
  'JSXAttribute',
  'AssignmentExpression',
  'VariableDeclarator',
]);
const MAX_USE_TEXT = 80;

/**
 * The library and method of a lock method referred to without being called:
 * handed to another function, given as a prop, assigned. `node` is a member
 * expression or an identifier; the call path recognises the method as
 * `calledMethod` does. Null when the node is no such reference.
 */
function referencedMethod(
  model: ProjectModel,
  rel: string,
  node: BabelNode,
  parent: BabelNode | undefined,
): { library: string; method: string } | null {
  if (parent && (parent.type === 'CallExpression' || parent.type === 'OptionalCallExpression') && parent.callee === node) {
    return null;
  }
  if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') return calledMethod(model, rel, node);
  if (node.type !== 'Identifier' || !parent) return null;
  // Only an identifier that is read as a value: not a property name, an object
  // key, an import or export name, or a name in a type.
  if ((parent.type === 'MemberExpression' || parent.type === 'OptionalMemberExpression') && parent.property === node && !parent.computed) {
    return null;
  }
  if ((parent.type === 'ObjectProperty' || parent.type === 'ObjectMethod' || parent.type === 'ClassProperty' || parent.type === 'ClassMethod') && parent.key === node && !parent.computed) {
    return null;
  }
  if (/^(Import|Export).*Specifier$/.test(parent.type)) return null;
  if (parent.type === 'TSQualifiedName' || parent.type === 'TSTypeReference' || parent.type === 'TSTypeQuery') return null;
  return calledMethod(model, rel, node);
}

/** `used as a value: <source text of the enclosing call, attribute or assignment>`, at most 80 characters of text. */
function useText(file: ParsedFile, node: BabelNode, parents: readonly BabelNode[]): string {
  let use: BabelNode = node;
  for (let i = parents.length - 1; i >= 0; i--) {
    const p = parents[i]!;
    if (FUNCTION_TYPES.has(p.type)) break;
    if (USE_TYPES.has(p.type)) {
      use = p;
      break;
    }
  }
  let text = sourceText(file, use);
  if (text.length > MAX_USE_TEXT) text = text.slice(0, MAX_USE_TEXT - 1) + '…';
  return `used as a value: ${text}`;
}

function lockCalls(model: ProjectModel): LockCall[] {
  const calls: LockCall[] = [];
  for (const rel of model.sourceFiles) {
    const file = model.ast(rel);
    if (!file) continue;
    walk(file.program, (node, parents) => {
      const at = { file: rel, line: node.loc?.start.line ?? 0, column: node.loc?.start.column ?? 0 };
      if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') {
        const target = calledMethod(model, rel, node.callee);
        if (!target) return;
        const confidence = lockKind(target.method, node.arguments as BabelNode[]);
        if (!confidence) return;
        const evidence: Evidence = { ...at, setting: target.method };
        const when = condition(file, node, parents);
        if (when !== undefined) evidence.value = when;
        calls.push({ library: target.library, confidence, evidence });
        return;
      }
      // A lock method handed to another function, given as a prop or assigned
      // may lock the orientation when it is called later: check by hand.
      const reference = referencedMethod(model, rel, node, parents[parents.length - 1]);
      if (!reference) return;
      calls.push({
        library: reference.library,
        confidence: 'check-by-hand',
        evidence: { ...at, setting: reference.method, value: useText(file, node, parents) },
      });
      // The reference's own parts are no further references.
      return false;
    });
  }
  return calls;
}

const LOCK_FIX =
  'Decide whether this lock is essential. If it is not, remove the call and make the screens work in both orientations; if it is, record the reason in .mobile-modernizer.yml.';
const MAY_LOCK_FIX =
  'Check whether this code locks the orientation. If it does and the lock is not essential, remove it and make the screens work in both orientations; if it is essential, record the reason in .mobile-modernizer.yml.';

/**
 * True when the app has no iOS platform as the scan sees it: a bare app, or an
 * Expo app with native folders, without an `ios` folder. The report then says
 * that the iOS checks were not run. An app of a kind the scan could not tell
 * may still have an iOS platform elsewhere.
 */
function withoutIos(model: ProjectModel): boolean {
  return (model.kind === 'bare' || model.kind === 'expo-with-native') && !model.platforms.includes('ios');
}

function jsFindings(model: ProjectModel): Finding[] {
  const byLibrary = new Map<string, LockCall[]>();
  for (const call of lockCalls(model)) byLibrary.set(call.library, [...(byLibrary.get(call.library) ?? []), call]);

  const findings: Finding[] = [];
  for (const [library, calls] of byLibrary) {
    // Finding A, sure: the readable lock calls. Finding A, check by hand: the
    // calls whose argument cannot be read and the lock methods used as values.
    // A library can have both.
    const sure = calls.filter((c) => c.confidence === 'sure');
    const unread = calls.filter((c) => c.confidence === 'check-by-hand');
    const lockFinding = (confidence: Confidence, list: LockCall[]): Finding =>
      makeFinding({
        key: confidence === 'sure' ? `lock:${library}` : `lock-unread:${library}`,
        check: ID,
        title: confidence === 'sure' ? 'Code that locks the orientation' : 'The app may lock orientation in code',
        rank: 'high',
        confidence,
        platform: 'both',
        wcag: ['1.3.4'],
        evidence: list.map((c) => c.evidence),
        explanation:
          confidence === 'sure'
            ? `The code calls ${library} to lock the orientation. WCAG 1.3.4 allows restricting orientation only where one orientation is essential; only your team can judge that.`
            : `The app uses ${library} in a way the scan cannot read: a lock is called with a value it cannot see, or the lock method is handed to another function. It may lock the orientation.`,
        fix: confidence === 'sure' ? LOCK_FIX : MAY_LOCK_FIX,
      });
    if (sure.length > 0) findings.push(lockFinding('sure', sure));
    if (unread.length > 0) findings.push(lockFinding('check-by-hand', unread));
    // How the library sets the orientation on iOS matters only to an app with an iOS platform.
    if (withoutIos(model)) continue;
    // Whether the library itself still uses the call iOS 27 ignores is not known
    // to the scanner: no table of library versions is shipped, and node_modules is never read.
    // The lock file's version; without one, the exact version declared in package.json.
    const version = model.lock?.versions.get(library) ?? exactVersion(model.lock?.declared.get(library));
    findings.push(
      makeFinding({
        key: `library:${library}`,
        check: ID,
        title: `Check how ${library} sets the orientation on iOS`,
        rank: 'medium',
        confidence: 'check-by-hand',
        platform: 'ios',
        wcag: [],
        evidence: [{ file: 'package.json', setting: library, value: version ?? 'not read' }],
        explanation: `Check whether ${version ? `${library}@${version}` : `${library} (version not read)`} still sets the orientation in a way iOS 27 ignores (on Android, setRequestedOrientation is ignored on large screens for apps targeting API 36).`,
        fix: `Open the iOS source of ${library} ${version ? `at version ${version}` : 'at the version the app installs'} and look for setValue:forKey: with "orientation"; if it is there, update or replace the library.`,
      }),
    );
  }
  return findings;
}

/**
 * Check 3: code that sets the orientation. Native iOS code that sets it through
 * UIDevice or uses statusBarOrientation; lock calls of orientation libraries in
 * the app's JavaScript. Calls that listen, read or unlock are not findings.
 */
export const orientationCodeOutdated: Check = {
  id: ID,
  run(model): CheckResult {
    const native = nativeResult(model);
    return { findings: [...native.findings, ...jsFindings(model)], notChecked: native.notChecked, inventory: [] };
  },
};
