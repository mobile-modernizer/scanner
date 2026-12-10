const IS_PREVIEW = process.env.APP_VARIANT === 'preview';
const USE_CAMERA = process.env.EXAMPLE_CAMERA === '1';

module.exports = function config() {
  const base = ['expo-router', 'expo-font'];
  const name = IS_PREVIEW ? 'Example (preview)' : 'Example';
  return {
    expo: {
      name,
      slug: 'example',
      orientation: 'portrait',
      newArchEnabled: false,
      plugins: [...base, USE_CAMERA && 'expo-camera'].filter(Boolean),
    },
  };
};
