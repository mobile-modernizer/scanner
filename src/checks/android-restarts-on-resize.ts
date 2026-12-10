import { makeFinding } from '../finding.ts';
import type { Check, CheckResult, Evidence } from '../types.ts';

const ID = 'android-restarts-on-resize';
const ATTRIBUTE = 'android:configChanges';

/**
 * Without these values in `android:configChanges`, Android destroys and
 * recreates the activity on rotation, folding, unfolding and resizing
 * (developer.android.com, "Handle configuration changes").
 */
const NEEDED = ['orientation', 'screenSize', 'smallestScreenSize', 'screenLayout'];
const TEMPLATE = 'keyboard|keyboardHidden|orientation|screenLayout|screenSize|smallestScreenSize|uiMode';
/** A plain rotation changes `orientation` and `screenSize`; folding and resizing can change the other two. */
const ROTATION = ['orientation', 'screenSize'];
const CONSEQUENCE_WITH_ROTATION =
  'Android can then destroy and recreate the activity when the device rotates, folds or unfolds, or when the window is resized; what the user had open can be lost unless the app restores it.';
const CONSEQUENCE_WITHOUT_ROTATION =
  'Android can then destroy and recreate the activity when the device folds or unfolds, or when the window is resized; what the user had open can be lost unless the app restores it.';

/** A value filled in at build time (`${…}`) or taken from a resource (`@…`). */
function isIndirect(value: string): boolean {
  return value.includes('${') || value.startsWith('@');
}

/** The launcher activity does not handle the configuration changes of a window that changes size. */
export const androidRestartsOnResize: Check = {
  id: ID,
  run(model): CheckResult {
    const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
    const android = model.android;
    if (!android?.manifest) return result;
    const file = android.manifest;
    for (const activity of android.activities.filter((a) => a.launcher)) {
      const attr = activity.attrs[ATTRIBUTE];
      const evidence: Evidence = attr
        ? { file, line: attr.line, setting: ATTRIBUTE, value: attr.value }
        : { file, line: activity.line, setting: ATTRIBUTE, value: 'absent' };
      if (attr && isIndirect(attr.value)) {
        result.findings.push(
          makeFinding({
            key: `config-changes:unread:${activity.name}`,
            check: ID,
            title: 'Android restarts the activity when the window changes',
            rank: 'medium',
            confidence: 'check-by-hand',
            platform: 'android',
            wcag: [],
            evidence: [evidence],
            explanation: `${activity.name} sets android:configChanges to ${attr.value}, which the scan cannot resolve. Without orientation, screenSize, smallestScreenSize and screenLayout in android:configChanges, Android destroys and recreates the activity on rotation, folding, unfolding or resizing; what the user had open can be lost unless the app restores it.`,
            fix: `Check that android:configChanges of ${activity.name} in ${file} declares ${NEEDED.join(', ')} (React Native's template declares ${TEMPLATE}), then check the screens after a fold.`,
            storeDate: 'play-adaptive',
          }),
        );
        continue;
      }
      const declared = new Set((attr?.value ?? '').split('|').map((v) => v.trim()));
      const missing = NEEDED.filter((v) => !declared.has(v));
      if (missing.length === 0) continue;
      const list = missing.join(', ');
      const consequence = missing.some((v) => ROTATION.includes(v))
        ? CONSEQUENCE_WITH_ROTATION
        : CONSEQUENCE_WITHOUT_ROTATION;
      result.findings.push(
        makeFinding({
          key: `config-changes:${activity.name}`,
          check: ID,
          title: 'Android restarts the activity when the window changes',
          rank: 'medium',
          confidence: 'sure',
          platform: 'android',
          wcag: [],
          evidence: [evidence],
          explanation: `${activity.name} does not declare ${list} in android:configChanges. ${consequence}`,
          fix: `Add ${list} to android:configChanges of ${activity.name} in ${file} (React Native's template declares ${TEMPLATE}), then check the screens after a fold.`,
          storeDate: 'play-adaptive',
        }),
      );
    }
    return result;
  },
};
