// Draws docs/assets/bench-{light,dark}.svg, the README's benchmark chart.
// The numbers are the 2000-marker rows of the tables in docs/DESIGN.md#benchmark; update both together.
// Run: node docs/assets/bench-chart.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIBS = ['react-native-google-maps', 'react-native-maps (image)', 'react-native-maps (view)'];

const PANELS = [
  { title: 'Worst frames on the UI thread', sub: 'Android · p99 frame time', unit: 'ms', values: [32, 400, 4400] },
  { title: 'JS cost of one icon swap', sub: 'Android · render + commit', unit: 'ms', values: [26, 185, 291] },
  { title: 'Memory after the run', sub: 'Android · PSS', unit: 'MB', values: [187, 337, 525] },
  { title: 'Memory growth over 8 open/back', sub: 'iOS · RSS', unit: 'MB', prefix: '+', values: [29, 93, 135] },
];

const THEMES = {
  light: {
    surface: '#fcfcfb',
    border: '#e4e3df',
    text: '#0b0b0b',
    secondary: '#52514e',
    muted: '#6f6e69',
    ours: '#2a78d6',
    theirs: '#b5b4ad',
  },
  dark: {
    surface: '#1a1a19',
    border: '#383835',
    text: '#f0efec',
    secondary: '#c3c2b7',
    muted: '#9a9991',
    ours: '#3987e5',
    theirs: '#5c5b56',
  },
};

const W = 920;
const PAD = 32;
const GAP = 40;
const PANEL_W = (W - PAD * 2 - GAP) / 2;
const LABEL_W = 176;
const VALUE_W = 64;
const BAR_H = 18;
const ROW_H = 30;
const HEAD_H = 52;
const PANEL_H = HEAD_H + ROW_H * LIBS.length;
const TOP = 88;
const ROW_GAP = 20;
const H = TOP + PANEL_H * 2 + ROW_GAP + PAD - 16;
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`;

// Rounded at the data end, square at the baseline.
function bar(x, y, w, h, r) {
  r = Math.min(r, w, h / 2);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

function panel(p, x, y, t) {
  const max = Math.max(...p.values);
  const plotW = PANEL_W - LABEL_W - VALUE_W;
  let out = `<text x="${x}" y="${y + 16}" fill="${t.text}" font-size="15" font-weight="600">${p.title}</text>`;
  out += `<text x="${x}" y="${y + 35}" fill="${t.muted}" font-size="12">${p.sub} · lower is better</text>`;
  p.values.forEach((v, i) => {
    const ry = y + HEAD_H + i * ROW_H;
    const ours = i === 0;
    const w = Math.max(3, (v / max) * plotW);
    const bx = x + LABEL_W;
    out += `<text x="${bx - 10}" y="${ry + BAR_H / 2 + 4}" text-anchor="end" fill="${ours ? t.text : t.secondary}" font-size="12.5"${ours ? ' font-weight="600"' : ''}>${LIBS[i]}</text>`;
    out += `<path d="${bar(bx, ry, w, BAR_H, 4)}" fill="${ours ? t.ours : t.theirs}"/>`;
    out += `<text x="${bx + w + 8}" y="${ry + BAR_H / 2 + 4}" fill="${ours ? t.text : t.secondary}" font-size="12.5"${ours ? ' font-weight="600"' : ''}>${p.prefix ?? ''}${v.toLocaleString('en-US')} ${p.unit}</text>`;
  });
  out += `<line x1="${x + LABEL_W}" x2="${x + LABEL_W}" y1="${y + HEAD_H - 6}" y2="${y + HEAD_H + ROW_H * LIBS.length - 6}" stroke="${t.border}"/>`;
  return out;
}

function svg(t) {
  let body = `<rect width="${W}" height="${H}" rx="12" fill="${t.surface}" stroke="${t.border}"/>`;
  body += `<text x="${PAD}" y="${PAD + 10}" fill="${t.text}" font-size="18" font-weight="700">2000 markers: react-native-google-maps vs react-native-maps</text>`;
  body += `<text x="${PAD}" y="${PAD + 32}" fill="${t.muted}" font-size="12.5">Release builds, medians of 3 rounds. Android: Pixel emulator, Android 16. iOS: iPhone 17 Pro simulator, iOS 26.5. October 2026.</text>`;
  PANELS.forEach((p, i) => {
    const x = PAD + (i % 2) * (PANEL_W + GAP);
    const y = TOP + Math.floor(i / 2) * (PANEL_H + ROW_GAP);
    body += panel(p, x, y, t);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}" role="img" aria-label="Benchmark at 2000 markers. Android p99 frame time: react-native-google-maps 32 ms, react-native-maps image markers 400 ms, view markers 4400 ms. Icon swap: 26, 185, 291 ms. Memory: 187, 337, 525 MB. iOS memory growth over 8 open/back cycles: +29, +93, +135 MB.">${body}</svg>\n`;
}

const dir = dirname(fileURLToPath(import.meta.url));
for (const [name, theme] of Object.entries(THEMES)) writeFileSync(join(dir, `bench-${name}.svg`), svg(theme));
