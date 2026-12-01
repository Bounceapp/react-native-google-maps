/**
 * Always `true` in tests. The real check creates a WebGL context, which jsdom doesn't implement:
 * it would log "Not implemented: HTMLCanvasElement.prototype.getContext" and return `false`.
 */
export function supportsVectorMaps(): boolean {
  return true;
}
