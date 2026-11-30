let cached: boolean | undefined;

// See supportsVectorMaps.ts for the contract.
export function supportsVectorMaps(): boolean {
  if (cached !== undefined) return cached;
  // Not cached: a server render must not decide for the browser.
  if (typeof document === 'undefined') return false;
  cached = canDrawVector();
  return cached;
}

// Maps JS's own check before it draws a vector map, from its `webgl` module (weekly channel,
// November 2026): a WebGL 2 context created with failIfMajorPerformanceCaveat, on a GPU that is
// not on its blocklist. Left out: a few GPUs from 2008, the Qualcomm Adreno 680, and AMD GPUs in
// Chrome on a Mac that doesn't draw through Metal, where Maps JS draws raster and this says true.
function canDrawVector(): boolean {
  try {
    const gl = document
      .createElement('canvas')
      .getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    const blocked = isBlocked(gpuName(gl));
    // Browsers cap live WebGL contexts (about 16) and drop the oldest past it, which could be a
    // map's. Release this one now rather than wait for garbage collection.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return !blocked;
  } catch {
    return false;
  }
}

// The GPU's name as Maps JS compares it: lowercase, without ANGLE's wrapper or Direct3D and WDDM
// details. Null when the browser hides it, which Maps JS doesn't hold against the GPU.
function gpuName(gl: WebGL2RenderingContext): string | null {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  if (!info) return null;
  let name = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)).toLowerCase();
  const angle = name.match(/angle \((.*)\)/);
  if (angle) name = angle[1]!.replace(/\s*direct3d.*$/, '');
  return name.replace(/\s*\([^)]*wddm[^)]*\)/, '');
}

// Maps JS matches these two anywhere in the name and the others as the whole name, so it doesn't
// block "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 …)".
function isBlocked(name: string | null): boolean {
  if (name === null) return false;
  if (name.includes('swiftshader') || name.includes('llvmpipe')) return true;
  return ['software adapter', 'microsoft basic render driver', 'vmware svga 3d'].includes(
    name.substring(0, 100)
  );
}
