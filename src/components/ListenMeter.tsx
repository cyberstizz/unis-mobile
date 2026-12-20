// src/components/ListenMeter.tsx — mobile port of web src/components/ListenMeter.jsx.
//
// Listening time for Your stats and Rewind. Renders nothing.
//
// It only WATCHES the player (currentMedia and isPlaying) and never touches
// audio, the queue, plays or points. While a song plays it counts the
// seconds; when the song changes (or after 3 minutes on one song, or when the
// app goes to the background) it sends one small report:
//
//   POST /v1/stats/listen  { songId, seconds }
//
// The server caps each report at the song's length and ignores bad ones, and
// a report that fails is simply dropped. Unsent seconds are kept on the
// device (deviceStore), so an app that's closed mid-song still reports them
// on the next launch. Signed out: nothing is counted or sent.
//
// App difference: music keeps playing in the background, so going to the
// background sends what's banked and keeps counting (web's tab-hidden report
// assumes the page is about to stop).
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import axiosInstance from '../services/axiosInstance';
import deviceStore from '../utils/deviceStore';

const PENDING_KEY = 'unis-listen-pending';
const FLUSH_EVERY_SECS = 180;      // a long listen on one song (repeat-one) reports in parts
const MAX_SEGMENT_SECS = 20 * 60;  // a single unbroken stretch never counts more than this
const CHECK_MS = 30 * 1000;

const songIdOf = (media: any): string | null => {
  if (!media) return null;
  if ((media.type || 'song') !== 'song') return null;
  return media.songId || media.id || null;
};

export default function ListenMeter() {
  const { currentMedia, isPlaying } = usePlayer();
  const { user, isGuest } = useAuth();
  const who: string | null = user && !isGuest ? String(user.userId || '') || null : null;
  const whoRef = useRef(who);
  whoRef.current = who;
  // { songId, secs (banked), since (ms timestamp while playing, else null) }
  const meter = useRef<{ songId: string | null; secs: number; since: number | null }>({ songId: null, secs: 0, since: null });

  const writePending = (songId: string | null, secs: number) => {
    const w = whoRef.current;
    if (songId && secs >= 1 && w) deviceStore.setItem(PENDING_KEY, JSON.stringify({ songId, secs: Math.round(secs), who: w }));
    else deviceStore.removeItem(PENDING_KEY);
  };

  const send = (songId: string | null, secs: number) => {
    if (!songId || secs < 1 || !whoRef.current) return;
    axiosInstance
      .post('/v1/stats/listen', { songId, seconds: Math.round(secs) })
      .catch((err) => console.debug('[ListenMeter] report not sent:', err?.message));
  };

  // Bank the running stretch into secs.
  const bank = () => {
    const m = meter.current;
    if (m.since) {
      const stretch = Math.min((Date.now() - m.since) / 1000, MAX_SEGMENT_SECS);
      if (stretch > 0) m.secs += stretch;
      m.since = Date.now();
    }
    writePending(m.songId, m.secs);
  };

  // Leftover seconds from an app that closed before it could report. Only
  // the same person's; a different sign-in drops them.
  useEffect(() => {
    if (!who) return;
    try {
      const raw = deviceStore.getItem(PENDING_KEY);
      const left = raw ? JSON.parse(raw) : null;
      if (left?.songId && left.secs >= 1 && left.who === who && !meter.current.songId) send(left.songId, left.secs);
    } catch { /* bad entry: drop it */ }
    if (!meter.current.songId) deviceStore.removeItem(PENDING_KEY);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who]);

  // Signing out drops whatever was being counted.
  useEffect(() => {
    if (!who) {
      meter.current = { songId: null, secs: 0, since: null };
      deviceStore.removeItem(PENDING_KEY);
    }
  }, [who]);

  // Song changes, play and pause.
  useEffect(() => {
    if (!who) return;
    const m = meter.current;
    const id = songIdOf(currentMedia);
    bank();
    if (id !== m.songId) {
      if (m.songId && m.secs >= 1) send(m.songId, m.secs);
      meter.current = { songId: id, secs: 0, since: null };
    }
    meter.current.since = isPlaying && id ? Date.now() : null;
    writePending(meter.current.songId, meter.current.secs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMedia, isPlaying, who]);

  // Long listens on one song, and the app going to the background.
  useEffect(() => {
    const flush = (minSecs: number) => {
      bank();
      const m = meter.current;
      if (m.songId && m.secs >= minSecs) {
        send(m.songId, m.secs);
        m.secs = 0;
        writePending(m.songId, 0);
      }
    };
    const timer = setInterval(() => flush(FLUSH_EVERY_SECS), CHECK_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') flush(1);
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
