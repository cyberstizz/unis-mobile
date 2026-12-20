// src/utils/logoMotion.ts — mobile copy of web src/utils/logoMotion.js.
//
// Turns beat frames from bassReactor into the header logo's pop:
//   • Kick and snare only (drumKick / drumSnare). Hats, piano, bass lines and
//     vocals never move it.
//   • Every counted hit is a full, snappy pop that eases back in about a
//     quarter second. Kick = the big pop, snare = a slightly smaller one.
//   • Hits closer together than minGapMs make one pop, not a stutter.
// Pure functions. components/Header.tsx applies logoTransform() every frame.
import type { BeatFrame } from './beatDetector';

export const LOGO_MOTION = {
  popScale: 0.14,   // kick: how much bigger the logo gets (+14%)
  snareShare: 0.8,  // snare pop as a share of a kick pop
  glowPx: 14,       // glow radius at the top of a kick (web; the app scales only)
  decay: 0.1,       // seconds to ease back (~95% settled in 0.3s)
  minGapMs: 100,    // a hit this soon after the last pop doesn't pop again
};

export interface LogoMotionState { pulse: number; sinceMs: number }

export function createLogoMotionState(): LogoMotionState {
  return { pulse: 0, sinceMs: Infinity };
}

/** Advance the pulse by one frame. */
export function stepLogoMotion(m: LogoMotionState, beat: Pick<BeatFrame, 'drumKick' | 'drumSnare' | 'dt'>): LogoMotionState {
  const dt = beat.dt || 1 / 60;
  m.sinceMs += dt * 1000;
  m.pulse *= Math.exp(-dt / LOGO_MOTION.decay);

  const hit = beat.drumKick > 0 ? 1 : beat.drumSnare > 0 ? LOGO_MOTION.snareShare : 0;
  if (hit > 0 && m.sinceMs >= LOGO_MOTION.minGapMs) {
    m.pulse = Math.max(m.pulse, hit);
    m.sinceMs = 0;
  }

  if (m.pulse < 0.002) m.pulse = 0;
  return m;
}

/** The logo's scale for the current state (1 at rest). */
export function logoScale(m: LogoMotionState): number {
  return m.pulse === 0 ? 1 : 1 + m.pulse * LOGO_MOTION.popScale;
}
