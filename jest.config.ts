import type { Config } from 'jest';

const config: Config = {
  projects: [
    {
      displayName: 'native',
      preset: 'jest-expo/ios',
      roots: ['<rootDir>/src', '<rootDir>/plugin'],
      testPathIgnorePatterns: ['\\.(web|react)\\.test\\.tsx?$'],
    },
    {
      displayName: 'web',
      preset: 'jest-expo/web',
      roots: ['<rootDir>/src'],
      testMatch: ['**/*.web.test.ts?(x)'],
    },
    {
      // React DOM without react-native-web (Next.js, Vite…): no platform extensions, so files
      // resolve as such a bundler resolves them, and React Native must not load at all.
      displayName: 'react',
      testEnvironment: 'jsdom',
      roots: ['<rootDir>/src'],
      testMatch: ['**/*.react.test.ts?(x)'],
      moduleNameMapper: {
        '^react-native(-web)?(/.*)?$': '<rootDir>/jest/throw-on-react-native-import.module-mock.js',
      },
    },
  ],
};

export default config;
