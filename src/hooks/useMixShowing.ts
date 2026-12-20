// src/hooks/useMixShowing.ts — mobile copy of web src/hooks/useMixShowing.js.
// Whether a Unis Mix is close enough (or under way) to show on Now Playing.
// One rule, used by the full transition card (NowPlayingMix) and by the
// short line under the cover that opens it (MixLine).
import { useEngineSnapshot, EngineSnapshot } from '../utils/playbackEngine';

export const MIX_SHOW_BEFORE = 20; // seconds before the mix it shows

export function mixShowing(snap: EngineSnapshot | null | undefined): boolean {
  if (!snap?.plan || snap.phase === 'idle') return false;
  if (snap.mode !== 'mix') return false;
  if (snap.phase === 'armed' && (snap.countdown ?? 0) > MIX_SHOW_BEFORE) return false;
  return true;
}

export default function useMixShowing(): boolean {
  return mixShowing(useEngineSnapshot());
}
