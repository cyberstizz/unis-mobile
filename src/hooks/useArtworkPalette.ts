// src/hooks/useArtworkPalette.ts — mobile port of web src/hooks/useArtworkPalette.js.
// ─────────────────────────────────────────────────────────────
// Reads the colours out of a song's artwork so the player can wear them:
// the mini player's tint, its glass, and Now Playing's moving background.
//
// How (web draws the cover on a 24×24 canvas; the app has no canvas): the
// cover is shrunk to 24×24 by expo-image-manipulator, saved as a JPEG, and
// its pixels are decoded in JS (jpeg-js, tiny at this size). From there the
// same rules as web: the most vivid mid-tone becomes the "glow", the darker
// pixels the "deep" colour, and two darkened versions the resting tint.
// Lightness is clamped so white text on the tint always passes 4.5:1.
//
// A cover that won't load falls back to the neutral palette and nothing
// breaks. Results are cached per URL for the session.
// ─────────────────────────────────────────────────────────────
import { useEffect, useState } from 'react';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import { decode as decodeJpeg } from 'jpeg-js';

const SIZE = 24;
const cache = new Map<string, Readonly<ArtworkPalette>>();

export interface ArtworkPalette {
  glow: string;
  deep: string;
  rest1: string;
  rest2: string;
  glass: string;
  ready: boolean;
}

export const NEUTRAL_PALETTE: Readonly<ArtworkPalette> = Object.freeze({
  glow: 'hsl(222, 22%, 46%)',
  deep: 'hsl(224, 30%, 11%)',
  rest1: 'hsl(222, 18%, 24%)',
  rest2: 'hsl(224, 26%, 14%)',
  glass: 'hsla(222, 20%, 26%, 0.42)',
  ready: false,
});

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

const hsl = (h: number, s: number, l: number): string => `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
const hsla = (h: number, s: number, l: number, a: number): string => `hsla(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%, ${a})`;

// Exported for tests.
export function derivePalette(data: ArrayLike<number>): ArtworkPalette | null {
  let n = 0;
  const sum = [0, 0, 0];
  let dn = 0;
  const dark = [0, 0, 0];
  let best: [number, number, number] | null = null;
  let bestScore = -1;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    sum[0] += r; sum[1] += g; sum[2] += b; n += 1;
    const [h, s, l] = rgbToHsl(r, g, b);
    if (l < 0.42) { dark[0] += r; dark[1] += g; dark[2] += b; dn += 1; }
    // Vivid and mid-light wins; near-black and near-white lose.
    const score = s * (1 - Math.abs(l - 0.5) * 1.6);
    if (score > bestScore) { bestScore = score; best = [h, s, l]; }
  }
  if (!n) return null;

  const avg = rgbToHsl(sum[0] / n, sum[1] / n, sum[2] / n);
  const vib = bestScore > 0.12 && best ? best : avg;
  const deepSrc = dn ? rgbToHsl(dark[0] / dn, dark[1] / dn, dark[2] / dn) : avg;

  return {
    glow: hsl(vib[0], clamp(vib[1], 0.35, 0.85), clamp(vib[2], 0.5, 0.62)),
    deep: hsl(deepSrc[0], clamp(deepSrc[1], 0.2, 0.6), clamp(deepSrc[2], 0.1, 0.18)),
    rest1: hsl(vib[0], clamp(vib[1], 0.25, 0.6), 0.27),
    rest2: hsl(deepSrc[0], clamp(deepSrc[1], 0.2, 0.55), 0.15),
    glass: hsla(vib[0], clamp(vib[1], 0.25, 0.6), 0.28, 0.4),
    ready: true,
  };
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function shrink(uri: string): Promise<string | undefined> {
  const ref = await ImageManipulator.manipulate(uri).resize({ width: SIZE, height: SIZE }).renderAsync();
  const saved = await ref.saveAsync({ base64: true, format: SaveFormat.JPEG, compress: 1 });
  return saved.base64;
}

async function extract(src: string): Promise<ArtworkPalette | null> {
  let b64: string | undefined;
  try {
    b64 = await shrink(src);
  } catch {
    // Some builds only read local files: fetch the cover into the cache first.
    try {
      const dir = FileSystem.cacheDirectory;
      if (!dir) return null;
      const local = `${dir}unis-pal-${Math.abs(hash(src))}.img`;
      await FileSystem.downloadAsync(src, local);
      b64 = await shrink(local);
      FileSystem.deleteAsync(local, { idempotent: true }).catch(() => {});
    } catch {
      return null;
    }
  }
  if (!b64) return null;
  const img = decodeJpeg(base64ToBytes(b64), { useTArray: true, formatAsRGBA: true });
  return derivePalette(img.data);
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export default function useArtworkPalette(src: string | null | undefined): Readonly<ArtworkPalette> {
  const [palette, setPalette] = useState<Readonly<ArtworkPalette>>(() => (src && cache.get(src)) || NEUTRAL_PALETTE);

  useEffect(() => {
    if (!src) { setPalette(NEUTRAL_PALETTE); return undefined; }
    const hit = cache.get(src);
    if (hit) { setPalette(hit); return undefined; }

    let alive = true;
    extract(src)
      .then((p) => {
        const result = p || NEUTRAL_PALETTE;
        cache.set(src, result);
        if (!p) console.warn('[Player] Could not read artwork colours, using the neutral tint:', src);
        if (alive) setPalette(result);
      })
      .catch((err) => {
        console.error('[Player] Artwork palette failed:', err?.message || err);
        if (alive) setPalette(NEUTRAL_PALETTE);
      });
    return () => { alive = false; };
  }, [src]);

  return palette;
}
