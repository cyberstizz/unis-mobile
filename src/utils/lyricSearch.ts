// src/utils/lyricSearch.ts — mobile copy of web src/utils/lyricSearch.js.
// ─────────────────────────────────────────────────────────────
// Find a song by a line of its lyrics: GET /v1/search/lyrics.
//
// Kept apart from the normal search calls on purpose. Title, artist and
// place results come from /v1/search as before; lyric matches are fetched
// on their own and shown in their own "From the lyrics" section under them,
// so a lyric match never pushes the song someone named down the list.
//
//   lyricWords(text)               → how many words were typed (same clean-up
//                                    as the server: punctuation doesn't count)
//   canSearchLyrics(text)          → true at 3 words or more (Spotify's rule)
//   fetchLyricMatches(text, opts)  → [{ songId, title, artistId, artistName,
//                                    artworkUrl, jurisdiction, line,
//                                    matchStart, matchEnd }]
//                                    or [] for short text or any failure.
// ─────────────────────────────────────────────────────────────
import axiosInstance from '../services/axiosInstance';

export const LYRIC_MIN_WORDS = 3;

export interface LyricMatch {
  songId: string;
  title: string;
  artistId: string;
  artistName: string;
  artworkUrl?: string | null;
  jurisdiction?: string | null;
  line: string;
  matchStart: number;
  matchEnd: number;
  [k: string]: any;
}

// Unicode letters/numbers like the server; plain fallback if the engine lacks \p{…}.
const NOT_WORD = (() => {
  try {
    return new RegExp('[^\\p{L}\\p{N}]+', 'gu');
  } catch {
    return /[^A-Za-z0-9À-ÿ]+/g;
  }
})();

export function lyricWords(text: any): number {
  const clean = String(text || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(NOT_WORD, ' ')
    .trim();
  return clean ? clean.split(' ').length : 0;
}

export function canSearchLyrics(text: any): boolean {
  return lyricWords(text) >= LYRIC_MIN_WORDS;
}

export async function fetchLyricMatches(
  text: any,
  { jurisdictionId = null, limit = 6 }: { jurisdictionId?: string | null; limit?: number } = {},
): Promise<LyricMatch[]> {
  const q = String(text || '').trim();
  if (!canSearchLyrics(q)) return [];
  const params = [`q=${encodeURIComponent(q)}`, `limit=${limit}`];
  if (jurisdictionId) params.push(`jurisdictionId=${encodeURIComponent(jurisdictionId)}`);
  try {
    const res = await axiosInstance.get(`/v1/search/lyrics?${params.join('&')}`);
    return Array.isArray(res?.data) ? res.data : [];
  } catch (err: any) {
    // An extra on top of normal search: fail quietly with no lyric matches.
    console.warn('[LyricSearch] action=fetch status=fail', err?.message);
    return [];
  }
}
