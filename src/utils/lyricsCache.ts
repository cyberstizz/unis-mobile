// src/utils/lyricsCache.ts — mobile copy of web src/utils/lyricsCache.js.
// A song's lyrics for this session (GET /v1/media/song/:id/lyrics), so the
// player's lyrics view opens instantly the second time. The lyrics wizard
// calls forgetLyrics() after a save so the new version shows right away.
import axiosInstance from '../services/axiosInstance';

export interface SongLyrics {
  lyrics: string;
  syncedLyrics: string;
}

const cache = new Map<string, SongLyrics>();

export function fetchLyrics(songId?: string | null): Promise<SongLyrics | null> {
  if (!songId) return Promise.resolve(null);
  if (cache.has(songId)) return Promise.resolve(cache.get(songId) as SongLyrics);
  return axiosInstance
    .get(`/v1/media/song/${songId}/lyrics`)
    .then((res) => {
      const d = res?.data || {};
      const value: SongLyrics = { lyrics: d.lyrics || '', syncedLyrics: d.syncedLyrics || '' };
      cache.set(songId, value);
      return value;
    })
    .catch(() => ({ lyrics: '', syncedLyrics: '' }));
}

export function forgetLyrics(songId: string): void {
  cache.delete(songId);
}
