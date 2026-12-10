import { makeFinding } from '../finding.ts';
import { expoOrientationPlace } from './expo-note.ts';
import { iosDeviceFamilies } from '../model/ios.ts';
import type { AndroidInfo, Check, Confidence, Evidence, Finding, ProjectModel } from '../types.ts';

const ID = 'large-screen-locked';

/**
 * The `screenOrientation` values Android 16 ignores on large screens for apps
 * targeting API 36 (developer.android.com, "App orientation, aspect ratio and
 * resizability"). Other values (`unspecified`, `user`, `fullSensor`, …) are not findings.
 */
const RESTRICTING_ORIENTATIONS = new Set([
  'portrait',
  'landscape',
  'reversePortrait',
  'reverseLandscape',
  'sensorPortrait',
  'sensorLandscape',
  'userPortrait',
  'userLandscape',
]);

const ORIENTATION = 'android:screenOrientation';
const RESIZEABLE = 'android:resizeableActivity';
const MIN_RATIO = 'android:minAspectRatio';
const MAX_RATIO = 'android:maxAspectRatio';

const AT_36 =
  'On large screens (tablets, unfolded foldables) Android 16 ignores this for apps targeting API 36; the layout must work without it.';
const AT_36_OPT_OUT =
  "The app opts out of Android 16's large-screen behaviour. Android 17 removes this opt-out for apps that target API 37.";
const BELOW_36 = 'Apps that target API 36 or later lose this lock on large screens (tablets, unfolded foldables).';

/**
 * The orientation lock at target API level 36 or higher. Android 16 ignores
 * the lock on displays at least 600dp wide for apps that target 36, unless
 * the activity or the application sets
 * `android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY` to true; for
 * apps that target 37 the opt-out is removed (developer.android.com, "App
 * orientation, aspect ratio, and resizability"; "Restrictions on orientation
 * and resizability are ignored").
 */
function lockIgnored(target: number): string {
  return `Your app targets API level ${target}, so on tablets and unfolded foldables with Android 16 or later this lock is already ignored.`;
}
const LOCK_OPT_OUT =
  'Your app opts out of this with PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY; at target API level 37 the opt-out is gone.';
/** At target API level 37 or higher the opt-out is ignored on Android 17 and later. */
function optOutIgnored(target: number): string {
  return `Your app sets PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY, but it targets API level ${target}: on Android 17 and later the opt-out is ignored, so on tablets and unfolded foldables this lock is ignored too.`;
}

/** A value filled in at build time (`${…}`) or taken from a resource (`@…`): the manifest does not say what it is. */
function isIndirect(value: string): boolean {
  return value.includes('${') || value.startsWith('@');
}

/**
 * What the manifest says of the opt-out property for a place: set to true on
 * its activity or on `<application>`; a value the manifest does not show
 * (`${…}`, `@…`) and none true; or absent, or present with another value.
 */
type OptOut = 'true' | 'not shown' | 'not set';

interface Place {
  /** `.MainActivity`, or `<application>`. */
  element: string;
  attribute: string;
  value: string;
  line: number;
  optOut: OptOut;
}

function optOutOf(values: (string | undefined)[]): OptOut {
  if (values.some((v) => v === 'true')) return 'true';
  if (values.some((v) => v !== undefined && isIndirect(v))) return 'not shown';
  return 'not set';
}

/** The attributes of check 2 on the app manifest's activities and `<application>` that limit the app on large screens. */
function places(android: AndroidInfo): Place[] {
  const out: Place[] = [];
  const add = (element: string, attrs: AndroidInfo['application']['attrs'], optOut: OptOut, names: string[]): void => {
    for (const attribute of names) {
      const a = attrs[attribute];
      if (!a) continue;
      const v = a.value;
      const limits = isIndirect(v)
        ? true
        : attribute === ORIENTATION
          ? RESTRICTING_ORIENTATIONS.has(v)
          : attribute === RESIZEABLE
            ? v === 'false'
            : true; // any minAspectRatio or maxAspectRatio
      if (limits) out.push({ element, attribute, value: v, line: a.line, optOut });
    }
  };
  const application = android.application;
  add('<application>', application.attrs, optOutOf([application.optOutValue]), [RESIZEABLE, MIN_RATIO, MAX_RATIO]);
  for (const activity of android.activities) {
    add(
      activity.name || '<activity>',
      activity.attrs,
      optOutOf([activity.optOutValue, application.optOutValue]),
      [ORIENTATION, RESIZEABLE, MIN_RATIO, MAX_RATIO],
    );
  }
  return out;
}

function list(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function titleOf(attribute: string, value: string, indirect: boolean, elements: string[]): string {
  const subject = elements.length === 1 && elements[0] === '<application>' ? 'Android app' : 'Android activity';
  if (indirect) {
    if (attribute === ORIENTATION) return `${subject} orientation set to ${value}`;
    return `${subject} ${attribute.slice('android:'.length)} set to ${value}`;
  }
  if (attribute === ORIENTATION) return `${subject} locked to ${value}`;
  if (attribute === RESIZEABLE) return `${subject} marked as not resizable`;
  if (attribute === MAX_RATIO) return `${subject} limited to a maximum aspect ratio of ${value}`;
  return `${subject} limited to a minimum aspect ratio of ${value}`;
}

function settingSentence(attribute: string, value: string, indirect: boolean): string {
  if (indirect) {
    return `${attribute} is set to "${value}", a value the manifest does not show; check what it is in each build.`;
  }
  if (attribute === ORIENTATION) {
    return `${attribute}="${value}" asks Android to keep the activity in one orientation. WCAG 1.3.4 allows restricting orientation only where one orientation is essential; only your team can judge that.`;
  }
  if (attribute === RESIZEABLE) {
    return `${attribute}="false" asks Android to keep the activity out of split screen and resizable windows.`;
  }
  if (attribute === MAX_RATIO) {
    return `${attribute}="${value}" asks Android to limit how wide the activity is drawn and to letterbox it on wider screens.`;
  }
  return `${attribute}="${value}" asks Android to limit how close to square the activity is drawn and to letterbox it on squarer screens, such as unfolded foldables.`;
}

function androidFindings(model: ProjectModel): Finding[] {
  const android = model.android;
  if (!android?.manifest) return [];
  const file = android.manifest;
  // Games are left out of the large-screen change (`android:appCategory="game"`).
  const game = android.application.attrs['android:appCategory']?.value === 'game';
  const sdk = android.targetSdk;

  // Places are grouped by attribute, value and opt-out. Only the orientation
  // lock tells an opt-out value the manifest does not show from none.
  const groups = new Map<string, Place[]>();
  for (const p of places(android)) {
    const optOut = p.attribute === ORIENTATION ? p.optOut : p.optOut === 'true';
    const k = `${p.attribute}\0${p.value}\0${optOut}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }

  const findings: Finding[] = [];
  for (const group of groups.values()) {
    const { attribute, value } = group[0]!;
    const optOut = group[0]!.optOut === 'true';
    const indirect = isIndirect(value);
    const elements = group.map((p) => p.element);
    const orientation = attribute === ORIENTATION;
    let confidence: Confidence = indirect ? 'check-by-hand' : 'sure';
    const sentences = [settingSentence(attribute, value, indirect)];
    if (!game) {
      if (!sdk.resolved || sdk.value === null) {
        confidence = 'check-by-hand';
        sentences.push(`Target SDK could not be read: ${sdk.evidence.value ?? `not found in ${sdk.evidence.file}`}`);
      } else if (sdk.value >= 36 && orientation) {
        // Said only from what the manifest shows: an opt-out value it does not show adds nothing.
        if (group[0]!.optOut === 'true') sentences.push(sdk.value >= 37 ? optOutIgnored(sdk.value) : LOCK_OPT_OUT);
        else if (group[0]!.optOut === 'not set') sentences.push(lockIgnored(sdk.value));
      } else if (sdk.value >= 36) {
        sentences.push(optOut ? AT_36_OPT_OUT : AT_36);
      } else {
        sentences.push(BELOW_36);
      }
    }
    findings.push(
      makeFinding({
        key: `${attribute}=${value}:${optOut}:${[...elements].sort().join(',')}`,
        check: ID,
        title: titleOf(attribute, value, indirect, elements),
        rank: orientation ? 'high' : 'medium',
        confidence,
        platform: 'android',
        wcag: orientation ? ['1.3.4'] : [],
        evidence: [
          ...group.map((p): Evidence => ({ file, line: p.line, setting: attribute, value: p.value })),
          ...(orientation ? expoOrientationPlace(model, value) : []),
        ],
        explanation: sentences.join(' '),
        fix: orientation
          ? `Remove android:screenOrientation from ${list(elements)} in ${file} and make the screens work in both orientations, or record in .mobile-modernizer.yml why one orientation is essential.`
          : `Remove ${attribute} from ${list(elements)} in ${file} and check the screens in split screen and on a tablet.`,
        storeDate: 'play-target-37',
      }),
    );
  }
  return findings;
}

/** `UIRequiresFullScreen` applies to iPad only: reported when the app may run on iPad. */
function iosFindings(model: ProjectModel): Finding[] {
  const ios = model.ios;
  if (!ios?.plist || !ios.plistFile) return [];
  const families = iosDeviceFamilies(ios);
  if (families !== null && !families.includes('ipad')) return [];
  const entry = ios.plist.getKey(['UIRequiresFullScreen']);
  if (entry?.value !== true) return [];
  const file = ios.plistFile;
  return [
    makeFinding({
      key: 'UIRequiresFullScreen',
      check: ID,
      title: 'UIRequiresFullScreen is set to true',
      rank: 'medium',
      confidence: 'sure',
      platform: 'ios',
      wcag: [],
      evidence: [{ file, line: entry.line, setting: 'UIRequiresFullScreen', value: 'true' }],
      // Apple TN3192, "Migrating your iPad app from the deprecated UIRequiresFullScreen key".
      explanation: 'Deprecated since iPadOS 26; from iPadOS 27 it no longer prevents resizing (Apple TN3192).',
      fix: `Remove UIRequiresFullScreen from ${file} and check the app in Split View and Stage Manager on iPad.`,
    }),
  ];
}

/**
 * Check 2: settings that keep the app from filling large screens: Android
 * orientation, resizability and aspect-ratio limits in the app manifest, and
 * iOS `UIRequiresFullScreen`.
 */
export const largeScreenLocked: Check = {
  id: ID,
  run(model) {
    return { findings: [...androidFindings(model), ...iosFindings(model)], notChecked: [], inventory: [] };
  },
};
