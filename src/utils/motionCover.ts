// src/utils/motionCover.ts — mobile port of the playing half of web
// src/utils/motionCover.js (adding a loop — the upload picker — stays on the
// web for now; Phase 5 covers the artist tools).
//
// Motion covers: a short muted loop (3–8 s) some artists add in place of
// their cover art. The player learns about it from the song measurements it
// already loads (utils/songAnalysis → motionUrl).
import { useEffect, useSyncExternalStore } from 'react';
import { getMotion, loadAnalysis, subscribeAnalysis } from './songAnalysis';
import { usePlaybackSettings } from './playbackSettings';
import useReducedMotion from '../hooks/useReducedMotion';

/**
 * Speed that makes one pass of the loop last whole bars at the song's tempo.
 * 4 beats a bar. Tries the nearest bar counts and keeps the change within ±10%.
 */
export function beatLockedRate(loopMs: number | null | undefined, bpm: number | null | undefined): number {
  const natural = Number(loopMs) / 1000;
  const tempo = Number(bpm);
  if (!(natural > 0) || !(tempo >= 40 && tempo <= 220)) return 1;
  const bar = 240 / tempo;
  const near = Math.max(1, Math.round(natural / bar));
  let best = 1;
  let bestDiff = Infinity;
  for (const bars of [near, near - 1, near + 1]) {
    if (bars < 1) continue;
    const rate = natural / (bars * bar);
    const diff = Math.abs(rate - 1);
    if (rate >= 0.9 && rate <= 1.1 && diff < bestDiff) { best = rate; bestDiff = diff; }
  }
  return Math.round(best * 1000) / 1000;
}

// A stable string for useSyncExternalStore (objects would re-render forever).
function getMotionKey(songId: string): string {
  const m = getMotion(songId);
  return m ? `${m.url}|${m.durationMs}|${m.bpm ?? ''}` : '';
}

export interface MotionCoverState {
  motion: { url: string; durationMs: number; bpm: number | null } | null;
  /** The loop may show (setting on, no Reduce Motion). */
  allowed: boolean;
  /** The listener's own Motion covers switch. */
  setting: boolean;
  /** The phone asked for less motion. */
  systemOff: boolean;
}

export function useMotionCover(songId: string | null | undefined): MotionCoverState {
  const [settings] = usePlaybackSettings();
  const reduce = useReducedMotion();
  const key = useSyncExternalStore(subscribeAnalysis, () => (songId ? getMotionKey(songId) : ''), () => '');
  useEffect(() => {
    if (songId) loadAnalysis([songId]).catch(() => {});
  }, [songId]);
  const systemOff = reduce;
  const m = key && songId ? getMotion(songId) : null;
  return {
    motion: m,
    allowed: !!m && settings.motionCovers && !systemOff,
    setting: settings.motionCovers,
    systemOff,
  };
}
