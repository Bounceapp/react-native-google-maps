import type { Config } from 'jest';

const config: Config = {
  projects: [
    {
      displayName: 'native',
      preset: 'jest-expo/ios',
      roots: ['<rootDir>/src', '<rootDir>/plugin'],
      testPathIgnorePatterns: ['\\.web\\.test\\.tsx?$'],
    },
    {
      displayName: 'web',
      preset: 'jest-expo/web',
      roots: ['<rootDir>/src'],
      testMatch: ['**/*.web.test.ts?(x)'],
    },
  ],
};

export default config;
