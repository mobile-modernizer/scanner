import type { ExpoConfig } from 'expo/config';

export default function config(): ExpoConfig {
  return {
    name: 'Example',
    slug: 'example',
    orientation: 'landscape',
    android: {
      screenOrientation: 'landscape',
    },
    plugins: ['expo-localization'],
  };
}
