// src/hooks/useSongComments.ts — mobile port of web src/hooks/useSongComments.js.
// Now Playing's view of a song's comments: how many there are (the Comments
// tab) and the Moments, the top-level comments pinned to a second of the song
// (comments.position_seconds, Dec 2026).
//
// One GET /v1/comments/song/:id per song per session (kept a minute), only
// while Now Playing is open. reload() after the listener posts from the player.
import { useCallback, useEffect, useState } from 'react';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';

export interface Moment {
  id: string;
  at: number;
  name: string;
  photo: string | null;
  text: string;
}

interface Summary { count: number; moments: Moment[]; at: number }

const cache = new Map<string, Summary>();
const FRESH_MS = 60000;

function summarize(list: any[]): Summary {
  const count = list.reduce((n, c) => n + 1 + (Number(c.replyCount) || (c.replies?.length ?? 0)), 0);
  const moments = list
    .filter((c) => Number.isFinite(c.positionSeconds) && c.positionSeconds >= 0)
    .map((c) => ({
      id: c.commentId,
      at: c.positionSeconds,
      name: c.username || 'A listener',
      photo: c.userPhotoUrl ? buildUrl(c.userPhotoUrl) : null,
      text: c.content || '',
    }))
    .sort((a, b) => a.at - b.at);
  return { count, moments, at: Date.now() };
}

export default function useSongComments(songId: string | null | undefined, enabled: boolean) {
  const [data, setData] = useState<Summary | null>(() => (songId ? cache.get(songId) || null : null));
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    setData(songId ? cache.get(songId) || null : null);
  }, [songId]);

  useEffect(() => {
    if (!enabled || !songId) return undefined;
    const hit = cache.get(songId);
    if (hit && Date.now() - hit.at < FRESH_MS) { setData(hit); return undefined; }
    let gone = false;
    axiosInstance
      .get(`/v1/comments/song/${songId}`)
      .then((res) => {
        const value = summarize(Array.isArray(res?.data) ? res.data : []);
        cache.set(songId, value);
        if (!gone) setData(value);
      })
      .catch((err) => console.error('Now Playing: comments failed to load:', err?.message || err));
    return () => { gone = true; };
  }, [songId, enabled, nonce]);

  const reload = useCallback(() => {
    if (songId) cache.delete(songId);
    setNonce((n) => n + 1);
  }, [songId]);

  return { count: data ? data.count : null, moments: data ? data.moments : [], reload };
}
