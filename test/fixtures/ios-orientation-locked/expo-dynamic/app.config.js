const VARIANT = process.env.APP_VARIANT;

function settings(variant) {
  return { name: variant ? `Example ${variant}` : 'Example', orientation: variant ? 'default' : 'portrait' };
}

module.exports = () => ({ ...settings(VARIANT), plugins: ['expo-screen-orientation'] }).valueOf();
