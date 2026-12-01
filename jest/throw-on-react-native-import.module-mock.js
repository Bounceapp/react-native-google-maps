// The `react` Jest project maps react-native and react-native-web here: React DOM, without them, is
// the platform it tests, so loading either one is the bug.
throw new Error(
  'react-native-google-maps: the React DOM build loaded react-native or react-native-web'
);
