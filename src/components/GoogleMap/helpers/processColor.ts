/**
 * A CSS colour as the ARGB integer React Native's `processColor` gives, or `undefined` for one that
 * can't be read. Web, without React Native: hex, `rgb()` / `rgba()` and `transparent` are parsed
 * here, and any other CSS colour (a name, `hsl()`…) by the browser, through a canvas's `fillStyle`.
 */
export function processColor(color: string): number | undefined {
  // Typed as a string, but a PlatformColor or a number can still arrive from JavaScript or a cast.
  if (typeof color !== 'string') return undefined;
  const value = color.trim().toLowerCase();
  if (value === 'transparent') return 0;
  return parseHex(value) ?? parseRgb(value) ?? parseInBrowser(value);
}

function parseHex(value: string): number | undefined {
  const match = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.exec(value);
  if (!match) return undefined;
  let hex = match[1]!;
  if (hex.length <= 4) hex = [...hex].map((digit) => digit + digit).join('');
  if (hex.length === 6) hex += 'ff';
  const rgba = parseInt(hex, 16);
  return argb(rgba >>> 24, (rgba >>> 16) & 255, (rgba >>> 8) & 255, (rgba & 255) / 255);
}

/** `rgb(255, 0, 0)`, `rgba(255, 0, 0, 0.5)`, `rgb(255 0 0 / 50%)`. */
function parseRgb(value: string): number | undefined {
  const match = /^rgba?\((.*)\)$/.exec(value);
  if (!match) return undefined;
  const parts = match[1]!.split(/[\s,/]+/).filter(Boolean);
  if (parts.length !== 3 && parts.length !== 4) return undefined;
  const [r, g, b] = parts.slice(0, 3).map((part) => channel(part, 255));
  const a = parts.length === 4 ? channel(parts[3]!, 1) : 1;
  if ([r, g, b, a].some((n) => n === undefined || Number.isNaN(n))) return undefined;
  return argb(r!, g!, b!, a);
}

function channel(part: string, max: number): number {
  const percent = part.endsWith('%');
  const n = Number(percent ? part.slice(0, -1) : part);
  return Math.min(max, Math.max(0, percent ? (n / 100) * max : n));
}

let context: CanvasRenderingContext2D | null | undefined;

/**
 * The browser normalises any colour it can draw to `#rrggbb` or `rgba(…)`, and leaves `fillStyle`
 * as it was for one it can't, so a colour that reads the same after two different starting
 * colours is a real one.
 */
function parseInBrowser(value: string): number | undefined {
  if (typeof document === 'undefined') return undefined;
  if (context === undefined) context = document.createElement('canvas').getContext('2d');
  if (!context) return undefined;
  context.fillStyle = '#000';
  context.fillStyle = value;
  const first = String(context.fillStyle);
  context.fillStyle = '#fff';
  context.fillStyle = value;
  if (String(context.fillStyle) !== first) return undefined;
  return parseHex(first) ?? parseRgb(first);
}

function argb(r: number, g: number, b: number, a: number): number {
  return (
    ((Math.round(a * 255) << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)) >>>
    0
  );
}
