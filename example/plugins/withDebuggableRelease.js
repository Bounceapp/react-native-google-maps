const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Makes the release build debuggable. The example is never shipped; its release build exists for
 * E2E and memory tests, which need `run-as` to force a GC (`adb shell kill` can't signal an app
 * process) and to dump the heap.
 */
module.exports = (config) =>
  withAppBuildGradle(config, (c) => {
    const release = /(buildTypes\s*\{[\s\S]*?\brelease\s*\{)/;
    if (!release.test(c.modResults.contents)) {
      throw new Error('withDebuggableRelease: no release build type in app/build.gradle');
    }
    if (!/\bdebuggable true\b/.test(c.modResults.contents)) {
      c.modResults.contents = c.modResults.contents.replace(release, '$1\n            debuggable true');
    }
    return c;
  });
