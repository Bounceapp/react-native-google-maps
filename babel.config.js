// Only Jest reads this file (the apps have their own). Tests run the components compiled, as the
// build ships them (internal/module_scripts/react-compiler.js). The tests' own mocks aren't.
module.exports = {
  presets: ['babel-preset-expo'],
  overrides: [
    {
      exclude: /[\\/]__tests__[\\/]/,
      plugins: [['babel-plugin-react-compiler', { target: '19', panicThreshold: 'all_errors' }]],
    },
  ],
};
