// Learn more https://docs.expo.io/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

config.resolver.nodeModulesPaths = [
  path.resolve(__dirname, './node_modules'),
  path.resolve(__dirname, '../node_modules'),
];

// The library's source lives in ../src, outside this app. Files there import expo, react and
// react-native too, and Metro must give them this app's copies: a second copy of React breaks
// hooks. pnpm keeps each package once in node_modules/.pnpm, so the two lookups usually end at the
// same files, but that depends on peer dependency versions lining up. Resolving these packages as
// if the app's entry file imported them makes it hold regardless.
const singletons = new Set(['expo', 'react', 'react-dom', 'react-native', 'react-native-web']);
const appEntry = path.resolve(__dirname, 'index.ts');

// Resolve the library to its TypeScript source so edits show up without a build step.
const libraryEntry = path.resolve(__dirname, '..', 'src', 'index.ts');
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@bounceapp/react-native-google-maps') return { type: 'sourceFile', filePath: libraryEntry };
  const packageName = moduleName.split('/')[0];
  const resolve = defaultResolveRequest ?? context.resolveRequest;
  if (singletons.has(packageName)) return resolve({ ...context, originModulePath: appEntry }, moduleName, platform);
  return resolve(context, moduleName, platform);
};

config.watchFolders = [path.resolve(__dirname, '..')];

config.transformer.getTransformOptions = async () => ({
  transform: {
    experimentalImportSupport: false,
    inlineRequires: true,
  },
});

module.exports = config;
