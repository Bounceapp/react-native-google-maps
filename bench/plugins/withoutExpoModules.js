const { withPodfile } = require('expo/config-plugins');

/**
 * Leaves the given Expo modules out of the iOS pods: `use_expo_modules!` takes an `exclude:`
 * list, but the generated Podfile calls it bare and `expo.autolinking` in package.json can't
 * vary per build. Used by the react-native-maps flavour to drop react-native-google-maps (see app.config.ts).
 */
module.exports = (config, { exclude }) =>
  withPodfile(config, (c) => {
    c.modResults.contents = c.modResults.contents.replace(
      /^(\s*)use_expo_modules!\s*$/m,
      `$1use_expo_modules!(exclude: ${JSON.stringify(exclude)})`
    );
    return c;
  });
