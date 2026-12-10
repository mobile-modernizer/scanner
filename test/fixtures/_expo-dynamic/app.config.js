const IS_PREVIEW = process.env.APP_VARIANT === 'preview';

function orientationFor(variant) {
  return variant ? 'default' : 'portrait';
}

function buildConfig() {
  return {
    name: IS_PREVIEW ? 'Example (preview)' : 'Example',
    slug: 'example',
    orientation: orientationFor(IS_PREVIEW),
    plugins: ['expo-screen-orientation', ['expo-font', { fonts: [] }]],
  };
}

module.exports = () => buildConfig();
