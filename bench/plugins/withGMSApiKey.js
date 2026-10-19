const { withInfoPlist } = require('expo/config-plugins');

/**
 * Writes the Maps SDK key to Info.plist. Expo's built-in Maps plugin removes `GMSApiKey` unless
 * `ios.config.googleMapsApiKey` is set, and that config also adds react-native-maps pod lines
 * meant for older versions, so write the key from a plugin instead: plugins' mods run after the
 * built-in ones, as react-native-maps' own plugin relies on too.
 */
module.exports = (config, { apiKey }) =>
  withInfoPlist(config, (c) => {
    if (apiKey) c.modResults.GMSApiKey = apiKey;
    return c;
  });
