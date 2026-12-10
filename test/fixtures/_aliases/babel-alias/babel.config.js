module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    [
      'module-resolver',
      {
        alias: {
          components: './src/components',
          '#': './src',
          single: './src/lib/single.ts',
          '^~(.+)': './src/\\1',
          lodash: 'lodash-es',
        },
      },
    ],
  ],
};
