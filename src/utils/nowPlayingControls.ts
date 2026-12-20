// src/utils/nowPlayingControls.ts
//
// The lock screen, Control Center, headphones, car and Android media
// notification controls (web: navigator.mediaSession in player.jsx), through
// react-native-audio-api's PlaybackNotificationManager.
//
//   showNowPlaying({ title, artist, artwork, duration, elapsed, playing })
//   hideNowPlaying()
//   bindNowPlayingHandlers({ play, pause, next, prev, seekTo }) → unbind
//
// The system moves the lock-screen progress on its own from `elapsed` and the
// playing state, so this is only called when the song, the state or the
// position (a seek) changes — not on every tick.
import { PlaybackNotificationManager } from 'react-native-audio-api';
import type { AudioEventSubscription } from 'react-native-audio-api';

export interface NowPlayingInfo {
  title: string;
  artist: string;
  artwork?: string | null;
  /** Seconds. */
  duration?: number;
  /** Seconds. */
  elapsed?: number;
  playing: boolean;
}

export interface NowPlayingHandlers {
  play: () => void;
  pause: () => void;
  next: () => void;
  prev: () => void;
  /** Seconds. */
  seekTo: (seconds: number) => void;
}

let controlsEnabled = false;

async function enableControls() {
  if (controlsEnabled) return;
  controlsEnabled = true;
  const on: Parameters<typeof PlaybackNotificationManager.enableControl>[0][] = ['play', 'pause', 'nextTrack', 'previousTrack', 'seekTo'];
  const off: Parameters<typeof PlaybackNotificationManager.enableControl>[0][] = ['skipForward', 'skipBackward', 'stop'];
  for (const c of on) {
    try { await PlaybackNotificationManager.enableControl(c, true); } catch { /* not on this platform */ }
  }
  for (const c of off) {
    try { await PlaybackNotificationManager.enableControl(c, false); } catch { /* not on this platform */ }
  }
}

export async function showNowPlaying(info: NowPlayingInfo): Promise<void> {
  try {
    await PlaybackNotificationManager.show({
      title: info.title || 'Unis',
      artist: info.artist || '',
      ...(info.artwork ? { artwork: { uri: info.artwork } } : {}),
      ...(Number.isFinite(info.duration) && (info.duration as number) > 0 ? { duration: info.duration } : {}),
      elapsedTime: Math.max(0, info.elapsed || 0),
      speed: info.playing ? 1 : 0,
      state: info.playing ? 'playing' : 'paused',
    });
    await enableControls();
  } catch (e: any) {
    console.warn('[NowPlaying] lock-screen info not shown:', e?.message || e);
  }
}

export async function hideNowPlaying(): Promise<void> {
  try { await PlaybackNotificationManager.hide(); } catch { /* nothing showing */ }
}

export function bindNowPlayingHandlers(h: NowPlayingHandlers): () => void {
  const subs: (AudioEventSubscription | undefined)[] = [];
  const add = (fn: () => AudioEventSubscription | undefined) => {
    try { subs.push(fn()); } catch (e: any) { console.warn('[NowPlaying] control not bound:', e?.message || e); }
  };
  add(() => PlaybackNotificationManager.addEventListener('playbackNotificationPlay', () => h.play()));
  add(() => PlaybackNotificationManager.addEventListener('playbackNotificationPause', () => h.pause()));
  add(() => PlaybackNotificationManager.addEventListener('playbackNotificationNextTrack', () => h.next()));
  add(() => PlaybackNotificationManager.addEventListener('playbackNotificationPreviousTrack', () => h.prev()));
  add(() => PlaybackNotificationManager.addEventListener('playbackNotificationSeekTo', (e: any) => h.seekTo(Number(e?.value) || 0)));
  return () => subs.forEach((s) => { try { s?.remove(); } catch { /* noop */ } });
}
