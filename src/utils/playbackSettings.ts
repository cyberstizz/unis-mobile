// src/utils/playbackSettings.ts — mobile copy of web src/utils/playbackSettings.js.
//
// Settings → Playback, saved on this device (deviceStore, the app's
// localStorage).
//
//   level         'off' | 'quiet' | 'normal' | 'loud'   volume levelling target
//   transitions   'off' | 'crossfade' | 'mix'           how one song becomes the next
//   crossfadeSec  1..12                                  length of a plain crossfade
//   mixReleases   boolean   blend inside albums/EPs/mixtapes too (off: they play gapless)
//   lightPulse    boolean   the light in Now Playing, the song screen and the app
//                           breathes with the kick drum (utils/lightPulse)
//   motionCovers  boolean   short loops some artists add play in place of the
//                           cover while that song plays (components/MotionCover).
//                           Off by itself when the device asks to reduce motion,
//                           whatever this says.
//
// Levelling targets are the three Spotify uses (LUFS, ITU-R BS.1770):
// Quiet -19, Normal -14, Loud -11.
import { useSyncExternalStore } from 'react';
import { deviceStore, onDeviceStoreReady } from './deviceStore';

const KEY = 'unis-playback-v1';

export type LevelKey = 'off' | 'quiet' | 'normal' | 'loud';
export type TransitionKey = 'off' | 'crossfade' | 'mix';

export interface PlaybackSettings {
  level: LevelKey;
  transitions: TransitionKey;
  crossfadeSec: number;
  mixReleases: boolean;
  lightPulse: boolean;
  motionCovers: boolean;
}

export const LEVEL_TARGETS: Record<LevelKey, number | null> = { off: null, quiet: -19, normal: -14, loud: -11 };
export const LEVEL_LABELS: Record<LevelKey, string> = { off: 'Off', quiet: 'Quiet', normal: 'Normal', loud: 'Loud' };

// New listeners start levelled at Normal, with Unis Mix on. (Autoplay was
// removed in Dec 2026: an old saved `autoplay` value is simply dropped.)
export const PLAYBACK_DEFAULTS: Readonly<PlaybackSettings> = Object.freeze({
  level: 'normal',
  transitions: 'mix',
  crossfadeSec: 6,
  mixReleases: false,
  lightPulse: true,
  motionCovers: true,
});

let cache: Readonly<PlaybackSettings> | null = null;
const listeners = new Set<(s: Readonly<PlaybackSettings>) => void>();

function clean(raw: any): Readonly<PlaybackSettings> {
  const s: any = { ...PLAYBACK_DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (!(s.level in LEVEL_TARGETS)) s.level = PLAYBACK_DEFAULTS.level;
  if (!['off', 'crossfade', 'mix'].includes(s.transitions)) s.transitions = PLAYBACK_DEFAULTS.transitions;
  const xf = Math.round(Number(s.crossfadeSec));
  s.crossfadeSec = Number.isFinite(xf) ? Math.min(12, Math.max(1, xf)) : PLAYBACK_DEFAULTS.crossfadeSec;
  s.mixReleases = Boolean(s.mixReleases);
  delete s.autoplay;
  s.lightPulse = s.lightPulse !== false;
  s.motionCovers = s.motionCovers !== false;
  return Object.freeze(s as PlaybackSettings);
}

function emit(next: Readonly<PlaybackSettings>) {
  listeners.forEach((fn) => {
    try { fn(next); } catch (e) { console.error('[playbackSettings] listener failed:', e); }
  });
}

export function getPlaybackSettings(): Readonly<PlaybackSettings> {
  if (cache) return cache;
  let raw = null;
  try { raw = JSON.parse(deviceStore.getItem(KEY) || 'null'); } catch { raw = null; }
  cache = clean(raw);
  return cache;
}

export function setPlaybackSettings(patch: Partial<PlaybackSettings>): Readonly<PlaybackSettings> {
  const next = clean({ ...getPlaybackSettings(), ...(patch || {}) });
  cache = next;
  deviceStore.setItem(KEY, JSON.stringify(next));
  emit(next);
  return next;
}

export function subscribePlaybackSettings(fn: (s: Readonly<PlaybackSettings>) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** [settings, update] — re-renders when any setting changes, on any screen. */
export function usePlaybackSettings(): [Readonly<PlaybackSettings>, typeof setPlaybackSettings] {
  const settings = useSyncExternalStore(subscribePlaybackSettings, getPlaybackSettings, getPlaybackSettings);
  return [settings, setPlaybackSettings];
}

// Anything read before the saved values loaded saw the defaults: re-read
// once they're in, and tell every screen.
onDeviceStoreReady(() => {
  const before = cache;
  cache = null;
  const after = getPlaybackSettings();
  if (before && JSON.stringify(before) !== JSON.stringify(after)) emit(after);
});

/** For tests. */
export function _resetPlaybackSettingsCache(): void { cache = null; }
