const path = require('path');
const base = require('./babel.base');

const extra = { lib: './lib' };

function makePlugin(name) {
  return [name, {}];
}

module.exports = function (api) {
  api.cache(true);
  const plugins = [
    ...base.plugins,
    makePlugin('react-native-reanimated/plugin'),
    process.env.CI ? 'istanbul' : null,
    [
      'module-resolver',
      {
        root: process.env.ROOT,
        alias: {
          ...extra,
          '#': './src',
          dynamic: path.resolve(__dirname, 'src'),
          [base.key]: './src/computed',
        },
      },
    ],
  ];
  return { presets: ['module:@react-native/babel-preset'], plugins };
};
