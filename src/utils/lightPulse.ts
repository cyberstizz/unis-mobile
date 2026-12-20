// src/utils/lightPulse.ts — mobile port of web src/utils/lightPulse.js.
//
// Pulse: one number, 0–1, that swells on each kick (a little less on each
// snare) and eases back. Web writes it to a CSS variable on elements marked
// data-pulse; here it's one shared Animated.Value (pulseValue) that Now
// Playing's glow, halo and cover read through interpolations.
//
// Rules (same as web):
//   • The drums the logo moves to (drumKick / drumSnare), nothing else.
//   • Never more than ~3 swells a second (WCAG 2.3.1): MIN_GAP between swells.
//   • A quick swell and a soft fall, never a flash.
//   • Off when paused, muted, with Reduce Motion, or when "Light pulse" is off
//     in Playback settings. Runs only while something that pulses is showing
//     (Now Playing open, or a page that calls usePulseSpot(true)).
import { useEffect, useSyncExternalStore } from 'react';
import { Animated } from 'react-native';
import { attachDeck, ensureRunning, subscribeBeat } from './bassReactor';
import type { Deck } from './audioDeck';

export const PULSE = {
  minGapMs: 340,    // ≤ ~3 swells a second
  snareShare: 0.6,  // a snare swells to 60% of a kick
  rise: 0.035,      // seconds to swell
  fall: 0.35,       // seconds to ease back
};

/** 0–1, read by everything that pulses. */
export const pulseValue = new Animated.Value(0);

// ── Places that want the pulse right now (besides Now Playing) ──
let spots = 0;
const spotSubs = new Set<() => void>();
const setSpots = (n: number) => { spots = n; spotSubs.forEach((fn) => fn()); };

export function usePulseSpot(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    setSpots(spots + 1);
    return () => setSpots(Math.max(0, spots - 1));
  }, [active]);
}

export function usePulseSpotsOn(): boolean {
  return useSyncExternalStore(
    (fn) => { spotSubs.add(fn); return () => { spotSubs.delete(fn); }; },
    () => spots > 0,
    () => false,
  );
}

let current = 0;
function paint(v: number) {
  const value = v < 0.002 ? 0 : v;
  if (Math.abs(value - current) < 0.003 && !(value === 0 && current !== 0)) return;
  current = value;
  pulseValue.setValue(value);
}

/**
 * Follow the music on `deck`. Returns a stop function (a no-op when the
 * graph can't listen yet).
 */
export function startLightPulse(getDeck: () => Deck | null): () => void {
  if (!attachDeck(getDeck())) return () => {};
  let env = 0;
  let out = 0;
  let lastSwell = -Infinity;
  let t = 0;

  const unsubscribe = subscribeBeat((beat) => {
    const dt = beat.dt || 1 / 60;
    t += dt * 1000;
    const deck = getDeck();
    attachDeck(deck); // a Unis Mix hands the music to the other deck
    if (!deck || deck.muted || deck.volume === 0) {
      env = 0;
    } else {
      env *= Math.exp(-dt / PULSE.fall);
      const hit = beat.drumKick > 0 ? 1 : beat.drumSnare > 0 ? PULSE.snareShare : 0;
      if (hit > 0 && t - lastSwell >= PULSE.minGapMs) {
        env = Math.max(env, hit);
        lastSwell = t;
      }
    }
    const tau = env > out ? PULSE.rise : PULSE.fall;
    out += (env - out) * (1 - Math.exp(-dt / tau));
    paint(out);
  });
  ensureRunning();

  return () => {
    unsubscribe();
    paint(0);
  };
}
