import { makeFinding } from '../finding.ts';
import type { Check, CheckResult, Confidence, Evidence, ResourceItem } from '../types.ts';

const ID = 'android-edge-to-edge-opt-out';
const ATTRIBUTE = 'android:windowOptOutEdgeToEdgeEnforcement';

// developer.android.com, Android 16 behaviour changes: the attribute lets an app
// that targets API 35 opt out of edge-to-edge; for apps that target API 36 it
// is deprecated and disabled on Android 16.
const EXPLANATION =
  'android:windowOptOutEdgeToEdgeEnforcement lets an app that targets API 35 opt out of edge-to-edge. For apps that target API 36 it is deprecated and disabled on Android 16.';

/** A value taken from another resource (`@…`) or filled in at build time (`${…}`). */
function isIndirect(value: string): boolean {
  return value.startsWith('@') || value.includes('${');
}

/**
 * The app's theme sets `android:windowOptOutEdgeToEdgeEnforcement` to true in
 * a resource file of a `values*` folder. One finding per confidence, with
 * every such item as evidence.
 */
export const androidEdgeToEdgeOptOut: Check = {
  id: ID,
  run(model): CheckResult {
    const result: CheckResult = { findings: [], notChecked: [], inventory: [] };
    const android = model.android;
    if (!android) return result;
    const items = android.resourceItems.filter((i) => i.name === ATTRIBUTE);
    const sure = items.filter((i) => i.value === 'true');
    const indirect = items.filter((i) => isIndirect(i.value));
    const sdk = android.targetSdk;
    const target = sdk.resolved && sdk.value !== null ? ` This app targets API ${sdk.value}.` : '';

    const add = (confidence: Confidence, list: ResourceItem[]): void => {
      if (list.length === 0) return;
      const evidence: Evidence[] = list.map((i) => ({ file: i.file, line: i.line, setting: ATTRIBUTE, value: i.value }));
      const files = [...new Set(list.map((i) => i.file))].join(', ');
      const unread =
        confidence === 'sure'
          ? ''
          : ` The attribute is set to ${[...new Set(list.map((i) => i.value))].join(', ')}, which the scan cannot resolve.`;
      result.findings.push(
        makeFinding({
          key: confidence === 'sure' ? 'opt-out' : 'opt-out:unread',
          check: ID,
          title: 'The app opts out of edge-to-edge',
          rank: 'medium',
          confidence,
          platform: 'android',
          wcag: [],
          evidence,
          explanation: EXPLANATION + target + unread,
          fix: `Handle the window insets on every screen (safe-area insets), then remove the attribute from ${files}.`,
        }),
      );
    };
    add('sure', sure);
    add('check-by-hand', indirect);
    return result;
  },
};
