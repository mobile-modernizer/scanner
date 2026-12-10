import type { Check } from '../types.ts';
import { android16kbReactNative } from './android-16kb-react-native.ts';
import { androidEdgeToEdgeOptOut } from './android-edge-to-edge-opt-out.ts';
import { androidRestartsOnResize } from './android-restarts-on-resize.ts';
import { androidTargetSdk } from './android-target-sdk.ts';
import { fontScalingOff } from './font-scaling-off.ts';
import { fontSizeCapped } from './font-size-capped.ts';
import { iosDeploymentTarget } from './ios-deployment-target.ts';
import { iosDesignCompatKey } from './ios-design-compat-key.ts';
import { iosOrientationLocked } from './ios-orientation-locked.ts';
import { iosSceneLifecycleMissing } from './ios-scene-lifecycle-missing.ts';
import { largeScreenLocked } from './large-screen-locked.ts';
import { newArchitectureOff } from './new-architecture-off.ts';
import { orientationCodeOutdated } from './orientation-code-outdated.ts';
import { reactNativeVersionBehind } from './react-native-version.ts';
import { sizeReadOnce } from './size-read-once.ts';

/** Every check the scanner runs, in report order (the order of `CheckId`). */
export const ALL_CHECKS: Check[] = [
  iosOrientationLocked,
  largeScreenLocked,
  orientationCodeOutdated,
  sizeReadOnce,
  fontScalingOff,
  fontSizeCapped,
  reactNativeVersionBehind,
  iosSceneLifecycleMissing,
  iosDesignCompatKey,
  iosDeploymentTarget,
  androidTargetSdk,
  androidEdgeToEdgeOptOut,
  androidRestartsOnResize,
  newArchitectureOff,
  android16kbReactNative,
];
