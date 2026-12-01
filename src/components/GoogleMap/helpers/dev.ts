/**
 * Whether development-only warnings are on. Metro and Expo define `__DEV__`. Other web bundlers
 * (Next.js, Vite…) don't, and a bare read of an undefined global throws, but they replace
 * `process.env.NODE_ENV` with a string. Read at call time, so tests can switch it.
 */
export function isDev(): boolean {
  if (typeof __DEV__ !== 'undefined') return __DEV__;
  const env = nodeEnv();
  return env !== undefined && env !== 'production';
}

/** Undefined where nothing replaced `process.env.NODE_ENV` and there is no `process`. */
function nodeEnv(): string | undefined {
  try {
    return process.env.NODE_ENV;
  } catch {
    return undefined;
  }
}
