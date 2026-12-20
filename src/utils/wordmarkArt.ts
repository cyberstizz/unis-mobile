// src/utils/wordmarkArt.ts — mobile copy of web src/utils/wordmarkArt.js (keep identical).
// ─────────────────────────────────────────────────────────────────────────────
// The UNIS wordmark, remastered (Dec 2026). One source for every copy of the
// logo in the app, in every theme.
//
// Same letters, chrome and theme colours as the original art, redrawn from
// exact circles and straight lines (measured from the old unisLogoThree.svg),
// so the edges no longer wobble and every theme matches.
//
// Three cuts of the same letters:
//   'master'  the full drawing (cap height 204 units), with a lit bevel edge.
//             For anything 28px tall or more.
//   20        redrawn on a 20-unit grid: at 20px tall (and 40 / 60 device px on
//             2x / 3x screens) every stem, bar and colour split lands on a
//             whole pixel. No edge line, which only turns to fringe this small.
//   15        the same on a 15-unit grid, for 15px.
// pickCut(height) chooses one for a given letter height in CSS px.
//
// Two ways to use it:
//   <UnisWordmark height={20} />        (components/UnisWordmark.tsx, drawn with
//                                       react-native-svg's SvgXml)
//   wordmarkSvg({...})                  the SVG markup itself
//   wordmarkUrl(theme) / squareLogoUrl(theme)  data: URLs (kept for parity with web)
// ─────────────────────────────────────────────────────────────────────────────

const f = (v: number): string => String(Math.round(v * 1000) / 1000);

// ── Geometry ────────────────────────────────────────────────────────────────

// The N: two stems, a diagonal 0.97 wide per unit down, as thick as a stem
// measured square to it; the top-left and bottom-right corners are each one
// circle tangent to the stem, the cap/base line and the diagonal. Point-
// symmetric about its centre.
function nPath(x0: number, W: number, H: number, st: number, k = 0.97): string {
  const root = Math.sqrt(1 + k * k);
  const h = st * root;                 // the diagonal's width along a row
  const a = (W + h - H * k) / 2;       // its upper edge: x = a + k*y
  const r = a / (root + (1 - k));      // the corner circle
  const tx = r + r / root;
  const ty = r - (k * r) / root;       // where the circle meets the diagonal
  const yr = (W - st - a) / k;         // diagonal meets the right stem
  const X = (v: number) => f(x0 + v);
  return `M${X(0)},${H} V${f(r)} A${f(r)},${f(r)} 0 0 1 ${X(tx)},${f(ty)} `
    + `L${X(W - st)},${f(yr)} V0 H${X(W)} V${f(H - r)} `
    + `A${f(r)},${f(r)} 0 0 1 ${X(W - tx)},${f(H - ty)} L${X(st)},${f(H - yr)} V${H} Z`;
}

// The S: three bars, two counters, concentric bowls, and terminals with one
// small and one large corner; point-symmetric. Each cut spells its S out,
// with the measurements in a comment above it.
export interface WordmarkCut {
  viewBox: string;
  w: number; h: number; cap: number;
  split: number; sSplit: number; stem: number; nStemX: number;
  U: string; N: string; iStem: string; iDot: string; S: string;
}

const MASTER: WordmarkCut = {
  viewBox: '0 0 928 205',
  w: 928, h: 205, cap: 204,
  split: 100,   // chrome / grey horizon on U and N (and the shade line on gold)
  sSplit: 45,   // the S's chrome top ends with its top bar
  stem: 44,
  nStemX: 295,
  U: 'M0,0 H44 V120 A41,41 0 0 0 85,161 H169 A41,41 0 0 0 210,120 V0 H254 V120 '
    + 'A85,85 0 0 1 169,205 H85 A85,85 0 0 1 0,120 Z',
  N: nPath(295, 250, 204, 44),
  iStem: 'M591,71 L635,47 V204 H591 Z',
  iDot: 'M591,50 A38,38 0 0 1 635,1 A52,52 0 0 1 591,50 Z',
  // bars 0-42, 81-123, 162-204; bowls r 61.5 / 19.5; terminal corners 4 + 38
  S: 'M733.5,0 H921 A4,4 0 0 1 925,4 A38,38 0 0 1 887,42 H733.5 A19.5,19.5 0 0 0 714,61.5 '
    + 'A19.5,19.5 0 0 0 733.5,81 H866.5 A61.5,61.5 0 0 1 928,142.5 A61.5,61.5 0 0 1 866.5,204 '
    + 'H679 A4,4 0 0 1 675,200 A38,38 0 0 1 713,162 H866.5 A19.5,19.5 0 0 0 886,142.5 '
    + 'A19.5,19.5 0 0 0 866.5,123 H733.5 A61.5,61.5 0 0 1 672,61.5 A61.5,61.5 0 0 1 733.5,0 Z',
};

const CUT20: WordmarkCut = {
  viewBox: '0 0 91 20',
  w: 91, h: 20, cap: 20,
  split: 10, sSplit: 4, stem: 4, nStemX: 29,
  U: 'M0,0 H4 V12 A4,4 0 0 0 8,16 H17 A4,4 0 0 0 21,12 V0 H25 V12 A8,8 0 0 1 17,20 H8 A8,8 0 0 1 0,12 Z',
  N: nPath(29, 24, 20, 4),
  iStem: 'M58,7 L62,5 V20 H58 Z',
  iDot: 'M58,5 A3.7,3.7 0 0 1 62,0 A5.1,5.1 0 0 1 58,5 Z',
  // bars 0-4, 8-12, 16-20; bowls r 6 / 2; terminal corners 0.5 + 3.5
  S: 'M72,0 H90.5 A0.5,0.5 0 0 1 91,0.5 A3.5,3.5 0 0 1 87.5,4 H72 A2,2 0 0 0 70,6 A2,2 0 0 0 72,8 '
    + 'H85 A6,6 0 0 1 91,14 A6,6 0 0 1 85,20 H66.5 A0.5,0.5 0 0 1 66,19.5 A3.5,3.5 0 0 1 69.5,16 '
    + 'H85 A2,2 0 0 0 87,14 A2,2 0 0 0 85,12 H72 A6,6 0 0 1 66,6 A6,6 0 0 1 72,0 Z',
};

const CUT15: WordmarkCut = {
  viewBox: '0 0 69 15',
  w: 69, h: 15, cap: 15,
  split: 7, sSplit: 3, stem: 3, nStemX: 22,
  U: 'M0,0 H3 V9 A3,3 0 0 0 6,12 H13 A3,3 0 0 0 16,9 V0 H19 V9 A6,6 0 0 1 13,15 H6 A6,6 0 0 1 0,9 Z',
  N: nPath(22, 18, 15, 3),
  iStem: 'M44,5 L47,3.5 V15 H44 Z',
  iDot: 'M44,3.7 A2.8,2.8 0 0 1 47,0 A3.8,3.8 0 0 1 44,3.7 Z',
  // bars 0-3, 6-9, 12-15; bowls r 4.5 / 1.5; terminal corners 0.4 + 2.6
  S: 'M54.5,0 H68.6 A0.4,0.4 0 0 1 69,0.4 A2.6,2.6 0 0 1 66.4,3 H54.5 A1.5,1.5 0 0 0 53,4.5 '
    + 'A1.5,1.5 0 0 0 54.5,6 H64.5 A4.5,4.5 0 0 1 69,10.5 A4.5,4.5 0 0 1 64.5,15 H50.4 '
    + 'A0.4,0.4 0 0 1 50,14.6 A2.6,2.6 0 0 1 52.6,12 H64.5 A1.5,1.5 0 0 0 66,10.5 '
    + 'A1.5,1.5 0 0 0 64.5,9 H54.5 A4.5,4.5 0 0 1 50,4.5 A4.5,4.5 0 0 1 54.5,0 Z',
};

export type CutKey = 'master' | 20 | 15;

export const CUTS: Record<string, WordmarkCut> = { master: MASTER, 20: CUT20, 15: CUT15 };

// The cut for a letter height in CSS px.
export function pickCut(height: number): CutKey {
  if (height >= 28) return 'master';
  if (height >= 18) return 20;
  return 15;
}

// ── Colour ──────────────────────────────────────────────────────────────────

const CHROME = {
  top: '#d3d4d8',     // light chrome, above the horizon
  bottom: '#8b8d97',  // grey chrome, below it
  sTop: '#bfc2ca',    // the S's top bar sits a shade darker
  hi: '#c9cdd3', line: '#7d828b', lo: '#5e626a', // the bevel edge, lit top-left
};

// Each theme's colour parts: the N's left stem and the i's stem (stemTop above
// the horizon, stem below), the i's dot, and the S (sMid down to the horizon,
// s below). Flat themes use one colour for both halves; gold is shaded metal;
// dianna is leopard print. Sampled from the original per-theme art.
interface ThemeParts { stemTop?: string; stem?: string; dot?: string; sMid?: string; s?: string; print?: boolean }

export const WORDMARK_THEMES: Record<string, ThemeParts> = {
  blue:   { stemTop: '#083b88', stem: '#083b88', dot: '#1476d0', sMid: '#083d8c', s: '#083d8c' },
  red:    { stemTop: '#8d0403', stem: '#8d0403', dot: '#cc0608', sMid: '#990404', s: '#990404' },
  green:  { stemTop: '#2aa335', stem: '#2aa335', dot: '#5cdd59', sMid: '#31ad38', s: '#31ad38' },
  orange: { stemTop: '#ed5f0d', stem: '#ed5f0d', dot: '#fa971d', sMid: '#f2680e', s: '#f2680e' },
  purple: { stemTop: '#4a0c64', stem: '#4a0c64', dot: '#6b1298', sMid: '#4f0c6e', s: '#4f0c6e' },
  yellow: { stemTop: '#cfa94f', stem: '#986b10', dot: '#f2ca4e', sMid: '#c99a2e', s: '#9a6c10' },
  dianna: { print: true },
};

export const themeKey = (theme?: string | null): string => (theme && WORDMARK_THEMES[theme] ? theme : 'blue');

// Leopard print for dianna: tan ground, black spots, rosettes with a rust
// centre. One 64-unit tile in master units, scaled for the small cuts.
const LEO_TILE = 64;
const LEO_SPOTS: [string, number, number, number, number, number][] = [
  // rosette
  ['#b8692c', 16, 16, 5, 4, 0], ['#120c08', 9, 13, 3.2, 4.5, 20], ['#120c08', 17, 8.5, 4.5, 2.8, -10],
  ['#120c08', 23.5, 15, 2.8, 4.2, 15], ['#120c08', 15.5, 23.5, 4.6, 2.6, 8],
  // rosette
  ['#b8692c', 46, 48, 4.5, 4, 0], ['#120c08', 39.5, 46, 2.8, 4, 10], ['#120c08', 46, 41, 4, 2.5, 0],
  ['#120c08', 52.5, 49, 2.6, 4, -15], ['#120c08', 45, 55, 4.2, 2.4, 0],
  // solid spots
  ['#120c08', 42, 10, 4.6, 3.4, 30], ['#120c08', 55, 28, 3.6, 5, -20], ['#120c08', 36, 30, 3, 2.4, 0],
  ['#120c08', 14, 44, 4.2, 3.2, -25], ['#120c08', 24, 56, 2.8, 2.2, 0], ['#120c08', 6, 58, 2.5, 3.5, 0],
  ['#120c08', 60, 8, 2.2, 3, 0], ['#120c08', 29, 40, 2, 2.6, 0],
];
const leopardPattern = (id: string, scale: number): string => (
  `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${LEO_TILE}" height="${LEO_TILE}" `
  + `patternTransform="scale(${f(scale)})"><rect width="${LEO_TILE}" height="${LEO_TILE}" fill="#dba46b"/>`
  + LEO_SPOTS.map(([c, x, y, rx, ry, rot]) => (
    `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${c}"${rot ? ` transform="rotate(${rot} ${x} ${y})"` : ''}/>`
  )).join('')
  + '</pattern>'
);

// A hard-edged vertical gradient in the cut's own units: [[y, colour], ...]
// where each colour runs down to the next y.
const bands = (id: string, h: number, list: [number, string][]): string => {
  const stops: string[] = [];
  list.forEach(([y, c], i) => {
    const end = i + 1 < list.length ? list[i + 1][0] : h;
    stops.push(`<stop offset="${f(y / h)}" stop-color="${c}"/>`, `<stop offset="${f(end / h)}" stop-color="${c}"/>`);
  });
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${h}">${stops.join('')}</linearGradient>`;
};

// ── The drawing ─────────────────────────────────────────────────────────────

// Frames for the data-URL forms:
//   tight   just the letters (default)
//   splash  the footprint of the old public/brand/splash/wordmark-* files
//   square  the footprint of the old 1280px theme logos (letters in the
//           middle band of a transparent square), so an <img> sized for the
//           old file shows the new one in exactly the same place
const FRAMES: Record<string, { viewBox: string; w: number; h: number }> = {
  splash: { viewBox: '-0.6 -1.7 931.2 207.2', w: 931.2, h: 207.2 },
  square: { viewBox: '-47.04 -369.13 1020.48 1020.48', w: 1280, h: 1280 },
};

/**
 * The wordmark as an SVG string.
 * @param {object} o
 * @param {string} [o.theme='blue']
 * @param {'master'|20|15} [o.cut='master']
 * @param {boolean} [o.edge=true]   the master's lit bevel edge (master only)
 * @param {'tight'|'splash'|'square'} [o.frame='tight']  ('splash'/'square' are master only)
 * @param {string} [o.id='uw']      prefix for the SVG's internal ids; must be
 *                                  unique on the page when drawn inline
 * @param {number} [o.height]       rendered height in px (inline use); width follows
 */
export function wordmarkSvg({
  theme = 'blue', cut = 'master', edge = true, frame = 'tight', id = 'uw', height,
}: { theme?: string; cut?: CutKey; edge?: boolean; frame?: 'tight' | 'splash' | 'square'; id?: string; height?: number } = {}): string {
  const C = CUTS[String(cut)] || MASTER;
  const T = WORDMARK_THEMES[themeKey(theme)];
  const isMaster = C === MASTER;
  const fr = (isMaster && FRAMES[frame]) || { viewBox: C.viewBox, w: C.w, h: C.h };
  const H = C.cap;

  const defs: string[] = [bands(`${id}-ch`, C.h, [[0, CHROME.top], [C.split, CHROME.bottom]])];
  let stemFill: string; let dotFill: string; let sFill: string; let nStemFill: string;
  if (T.print) {
    defs.push(leopardPattern(`${id}-leo`, 2.4 * (H / 204)));
    stemFill = dotFill = sFill = nStemFill = `url(#${id}-leo)`;
  } else {
    defs.push(bands(`${id}-st`, C.h, [[0, T.stemTop as string], [C.split, T.stem as string]]));
    defs.push(bands(`${id}-s`, C.h, [[0, CHROME.sTop], [C.sSplit, T.sMid as string], [C.split, T.s as string]]));
    stemFill = `url(#${id}-st)`;
    dotFill = T.dot as string;
    sFill = `url(#${id}-s)`;
    nStemFill = T.stem as string;
  }

  const shapes = { U: C.U, N: C.N, iStem: C.iStem, iDot: C.iDot, S: C.S };
  let body = `<path d="${C.U}" fill="url(#${id}-ch)"/>`
    + `<path d="${C.N}" fill="url(#${id}-ch)"/>`
    + `<rect x="${C.nStemX}" y="${C.split}" width="${C.stem}" height="${H - C.split}" fill="${nStemFill}"/>`
    + `<path d="${C.iStem}" fill="${stemFill}"/>`
    + `<path d="${C.iDot}" fill="${dotFill}"/>`
    + `<path d="${C.S}" fill="${sFill}"/>`;

  // The master's edge: a 3-unit line just inside each shape, lit from the
  // top left like the original's bevel.
  if (isMaster && edge) {
    defs.push(`<linearGradient id="${id}-bv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${CHROME.hi}"/>`
      + `<stop offset="0.45" stop-color="${CHROME.line}"/><stop offset="1" stop-color="${CHROME.lo}"/></linearGradient>`);
    Object.entries(shapes).forEach(([k, d]) => {
      defs.push(`<clipPath id="${id}-c${k}"><path d="${d}"/></clipPath>`);
      body += `<path d="${d}" fill="none" stroke="url(#${id}-bv)" stroke-width="6" stroke-linejoin="round" clip-path="url(#${id}-c${k})"/>`;
    });
  }

  const size = height
    ? ` width="${f((height * fr.w) / fr.h)}" height="${f(height)}"`
    : ` width="${fr.w}" height="${fr.h}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fr.viewBox}"${size} `
    + `shape-rendering="geometricPrecision" style="display:block" aria-hidden="true" focusable="false">`
    + `<defs>${defs.join('')}</defs>${body}</svg>`;
}

const toUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const urlCache = new Map<string, string>();
const cached = (key: string, make: () => string): string => {
  if (!urlCache.has(key)) urlCache.set(key, make());
  return urlCache.get(key) as string;
};

// Just the letters, master cut, as a data: URL. frame 'splash' matches the
// old public/brand/splash/wordmark-* files (same box, same aspect ratio).
export function wordmarkUrl(theme = 'blue', { frame = 'tight', edge = true }: { frame?: 'tight' | 'splash' | 'square'; edge?: boolean } = {}): string {
  const t = themeKey(theme);
  return cached(`w:${t}:${frame}:${edge}`, () => toUrl(wordmarkSvg({ theme: t, frame, edge })));
}

// The old square logo's footprint (1280 x 1280, letters in the middle band),
// as a data: URL, for <img>s sized for the old files. No edge line: these
// spots draw the letters small.
export function squareLogoUrl(theme = 'blue'): string {
  const t = themeKey(theme);
  return cached(`sq:${t}`, () => toUrl(wordmarkSvg({ theme: t, frame: 'square', edge: false })));
}
