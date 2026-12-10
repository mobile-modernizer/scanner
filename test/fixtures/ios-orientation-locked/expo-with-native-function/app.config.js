module.exports = ({ config }) => {
  if (process.env.APP_VARIANT === 'tablet') {
    return { ...config, name: 'Example Tablet', orientation: 'default' };
  }
  return { ...config, name: 'Example', orientation: 'portrait' };
};
