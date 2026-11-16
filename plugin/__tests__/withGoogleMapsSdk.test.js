const withGoogleMapsSdk = require('../../app.plugin');
const { GRADLE_KEY, PODFILE_KEY } = withGoogleMapsSdk;

// Runs the plugin's mods on in-memory files, the way prebuild does on gradle.properties and
// Podfile.properties.json.
async function run(options, { gradle = [], podfile = {} } = {}) {
  const config = withGoogleMapsSdk({ name: 'app', slug: 'app' }, options);
  const modRequest = { platform: 'android', introspect: false, projectRoot: '/' };
  const android = await config.mods.android.gradleProperties({
    ...config,
    modResults: gradle,
    modRequest: { ...modRequest, platform: 'android', modName: 'gradleProperties' },
  });
  const ios = await config.mods.ios.podfileProperties({
    ...config,
    modResults: podfile,
    modRequest: { ...modRequest, platform: 'ios', modName: 'podfileProperties' },
  });
  return { gradle: android.modResults, podfile: ios.modResults };
}

const other = { type: 'property', key: 'hermesEnabled', value: 'true' };

it('writes the versions where the native build files read them', async () => {
  const result = await run(
    { android: { playServicesMapsVersion: '19.1.0' }, ios: { googleMapsPodVersion: '9.4.0' } },
    { gradle: [other], podfile: { 'expo.jsEngine': 'hermes' } }
  );
  expect(result.gradle).toEqual([other, { type: 'property', key: GRADLE_KEY, value: '19.1.0' }]);
  expect(result.podfile).toEqual({ 'expo.jsEngine': 'hermes', [PODFILE_KEY]: '9.4.0' });
});

it('writes nothing without options, so the defaults apply', async () => {
  const result = await run(undefined, { gradle: [other], podfile: { 'expo.jsEngine': 'hermes' } });
  expect(result.gradle).toEqual([other]);
  expect(result.podfile).toEqual({ 'expo.jsEngine': 'hermes' });
});

it('replaces a previous value and removes one whose option was dropped', async () => {
  const previous = {
    gradle: [{ type: 'property', key: GRADLE_KEY, value: '18.2.0' }],
    podfile: { [PODFILE_KEY]: '9.4.0' },
  };
  const result = await run({ android: { playServicesMapsVersion: '19.1.0' } }, previous);
  expect(result.gradle).toEqual([{ type: 'property', key: GRADLE_KEY, value: '19.1.0' }]);
  expect(result.podfile).toEqual({});
});

it('rejects a value that is not a version', () => {
  expect(() =>
    withGoogleMapsSdk({ name: 'app', slug: 'app' }, { ios: { googleMapsPodVersion: 9.4 } })
  ).toThrow('ios.googleMapsPodVersion must be a version string');
  expect(() =>
    withGoogleMapsSdk(
      { name: 'app', slug: 'app' },
      { android: { playServicesMapsVersion: '~> 19' } }
    )
  ).toThrow('android.playServicesMapsVersion');
});

it('rejects an option it does not know, so a typo cannot keep the default SDKs', () => {
  expect(() =>
    withGoogleMapsSdk({ name: 'app', slug: 'app' }, { playServicesMapsVersion: '19.1.0' })
  ).toThrow('unknown option playServicesMapsVersion');
  expect(() =>
    withGoogleMapsSdk(
      { name: 'app', slug: 'app' },
      { android: { playServiceMapsVersion: '19.1.0' } }
    )
  ).toThrow('unknown option android.playServiceMapsVersion');
});
