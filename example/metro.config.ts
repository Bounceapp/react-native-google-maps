import { getDefaultConfig } from 'expo/metro-config';
import type { MetroConfig } from 'expo/metro-config';
// Learn more https://docs.expo.io/guides/customizing-metro
import path from 'node:path';

// Annotated because the return type of getDefaultConfig in @expo/metro-config 58.0.22 intersects
// to `never` for `transformer`, which cannot be spread. MetroConfig is the full config type.
const defaultConfig: MetroConfig = getDefaultConfig(import.meta.dirname);

// The library's source lives in ../src, outside this app. Files there import expo, react and
// react-native too, and Metro must give them this app's copies: a second copy of React breaks
// hooks. Metro looks a package up from the importing file's folder, and pnpm keeps each package in
// node_modules/.pnpm with its own peer dependencies, so from ../src the lookup can end at a
// different copy than from the app. Resolving these packages as if the app's entry file imported
// them forces the app's copy.
const singletons = new Set(['expo', 'react', 'react-dom', 'react-native', 'react-native-web']);
const appEntry = path.resolve(import.meta.dirname, 'index.ts');

// Resolve the library to its TypeScript source so edits show up without a build step.
const libraryEntry = path.resolve(import.meta.dirname, '..', 'src', 'index.ts');
const defaultResolveRequest = defaultConfig.resolver.resolveRequest;

const config: MetroConfig = {
  ...defaultConfig,
  resolver: {
    ...defaultConfig.resolver,
    nodeModulesPaths: [
      path.resolve(import.meta.dirname, './node_modules'),
      path.resolve(import.meta.dirname, '../node_modules'),
    ],
    resolveRequest: (context, moduleName, platform) => {
      if (moduleName === '@bounceapp/react-native-google-maps') {
        return { type: 'sourceFile', filePath: libraryEntry };
      }
      // The package name is the first path segment, or the first two for a scoped package.
      const packageName = moduleName.startsWith('@')
        ? moduleName.split('/').slice(0, 2).join('/')
        : moduleName.split('/')[0];
      const resolve = defaultResolveRequest ?? context.resolveRequest;
      if (singletons.has(packageName)) {
        return resolve({ ...context, originModulePath: appEntry }, moduleName, platform);
      }
      return resolve(context, moduleName, platform);
    },
  },
  watchFolders: [path.resolve(import.meta.dirname, '..')],
  transformer: {
    ...defaultConfig.transformer,
    getTransformOptions: async () => ({
      transform: {
        experimentalImportSupport: false,
        inlineRequires: true,
      },
    }),
  },
};

export default config;
