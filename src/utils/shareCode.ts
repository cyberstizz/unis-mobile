// src/utils/shareCode.ts — mobile port of web src/utils/shareCode.js.
//
// Unis Codes: the scannable code on every share sheet and poster. A standard
// QR code (any phone camera reads it), made on the phone with the `qrcode`
// package. It holds the same link Share already makes: the page's address
// plus the sharer's ?ref= when signed in.
//   • error correction M and a quiet border of 4 squares
//   • dark code on white; the theme colour when it's dark enough (≥ 4.5:1 on
//     white), otherwise near-black (the yellow theme)
// Also here: openShareSheet() to open the one shared sheet from anywhere.
import QRCode from 'qrcode';

export const QUIET = 4;
const NEAR_BLACK = '#0b0d14';

/** { size, d } — an SVG path of the dark squares, in square units. */
export function qrPath(text: string): { size: number; d: string } {
  const qr: any = QRCode.create(String(text), { errorCorrectionLevel: 'M' });
  const { size, data } = qr.modules;
  let d = '';
  for (let y = 0; y < size; y += 1) {
    let x = 0;
    while (x < size) {
      if (data[y * size + x]) {
        const start = x;
        while (x < size && data[y * size + x]) x += 1;
        d += `M${start} ${y}h${x - start}v1h-${x - start}z`;
      } else {
        x += 1;
      }
    }
  }
  return { size, d };
}

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};

/** Code colour: the theme when it reads at 4.5:1 or better on white, else near-black. */
export const codeInk = (hex: string): string => (1.05 / (luminance(hex) + 0.05) >= 4.5 ? hex : NEAR_BLACK);

export const slug = (s?: string | null) => String(s || 'unis').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'unis';

export interface ShareItem {
  kind: 'song' | 'video' | 'artist' | 'playlist' | 'release' | 'user';
  id: string;
  title: string;
  subtitle?: string | null;
  artUrl?: string | null;
  /** An artist photo: a round picture. */
  round?: boolean;
  /** An artist's own song or page: Poster is offered. */
  canPoster?: boolean;
  /** A message to show instead of a code (a private playlist). */
  blocked?: string | null;
}

const listeners = new Set<(item: ShareItem) => void>();
export function openShareSheet(item: ShareItem): void {
  listeners.forEach((fn) => fn(item));
}
export function onShareSheet(fn: (item: ShareItem) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
