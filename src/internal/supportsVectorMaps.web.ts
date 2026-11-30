let cached: boolean | undefined;

// See supportsVectorMaps.ts for the contract.
export function supportsVectorMaps(): boolean {
  if (cached !== undefined) return cached;
  // Not cached: a server render must not decide for the browser.
  if (typeof document === 'undefined') return false;
  cached = hasWebGL();
  return cached;
}

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return false;
    // Browsers cap live WebGL contexts (about 16) and drop the oldest past it, which could be a
    // map's. Release this one now rather than wait for garbage collection.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}
