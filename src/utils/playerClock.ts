// src/utils/playerClock.ts — mobile copy of web src/utils/playerClock.js.
// ─────────────────────────────────────────────────────────────
// The player's live playback time, kept OUT of the Player's React state.
//
// The audio engine reports the time several times a second. Setting React
// state on each tick would redraw the whole Player (mini player and the
// always-mounted Now Playing). Instead the player writes the time here, and
// only the few small things that show it (progress bars, time labels, the
// lyrics views) redraw, each only when what it shows actually changes.
//
//   const clock = createPlayerClock();
//   clock.set(seconds); clock.get();
//   useClock(clock, (t) => Math.floor(t))   // redraws once a second
// ─────────────────────────────────────────────────────────────
import { useCallback, useSyncExternalStore } from 'react';

export interface PlayerClock {
  get: () => number;
  set: (value: number) => void;
  subscribe: (fn: () => void) => () => void;
}

export function createPlayerClock(): PlayerClock {
  let t = 0;
  const subs = new Set<() => void>();
  return {
    get: () => t,
    set(value: number) {
      const next = Number.isFinite(value) && value > 0 ? value : 0;
      if (next === t) return;
      t = next;
      subs.forEach((fn) => fn());
    },
    subscribe(fn: () => void) {
      subs.add(fn);
      return () => { subs.delete(fn); };
    },
  };
}

const same = (t: number) => t;

/**
 * The clock's time, passed through `select`. The component redraws only when
 * the selected value changes, so a label that shows whole seconds selects
 * Math.floor and redraws once a second. `select` must return a number,
 * string or boolean.
 */
export function useClock<T extends number | string | boolean = number>(
  clock: PlayerClock,
  select: (t: number) => T = same as unknown as (t: number) => T,
): T {
  const read = useCallback(() => select(clock.get()), [clock, select]);
  return useSyncExternalStore(clock.subscribe, read, read);
}
