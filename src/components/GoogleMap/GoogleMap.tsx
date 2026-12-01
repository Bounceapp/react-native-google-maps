// Web first: a bundler without React Native's platform extensions (Next.js, Vite…) gets the React
// DOM map. Metro picks GoogleMap.native.tsx on iOS and Android, and GoogleMap.web.tsx on web.
export { GoogleMap } from './GoogleMap.react';
