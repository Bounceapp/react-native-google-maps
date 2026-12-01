/**
 * Whether development-only warnings are on. Metro and Expo define `__DEV__`, but other web
 * bundlers (Next.js, Vite…) don't, and a bare read of an undefined global throws. Read at call
 * time, so tests can switch it.
 */
export function isDev(): boolean {
  return typeof __DEV__ !== 'undefined' && __DEV__;
}
