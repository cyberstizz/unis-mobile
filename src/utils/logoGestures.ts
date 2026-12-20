// src/utils/logoGestures.ts — mobile port of web src/utils/logoGestures.js.
//
// One-shot gestures the header logo plays in response to player actions:
//   • pause         → squash   (settles down, explains why the pops stopped)
//   • resume        → hop      (wakes back up)
//   • song change   → sway     (leans right for next / a new pick, left for previous)
//   • playback fail → shake    (the familiar "no" gesture)
//
// Web runs them with the Web Animations API; here each gesture drives one
// Animated.Value from 0 to 1 and the keyframes below become interpolations
// (gestureTransform). Only one plays at a time, and the beat pops hold still
// while it runs. createPlaybackGestureTracker is the web's bookkeeping,
// unchanged.
import { Animated, Easing } from 'react-native';

export const GESTURE_CONFIG = {
  pauseConfirmMs: 120,      // a real pause is confirmed after this delay
  swayCooldownMs: 600,      // rapid skips don't rock back and forth
  directionMaxAgeMs: 2000,  // prev()'s direction marker only counts this long
  hopAfterChangeMs: 3000,   // a resume this soon after a change is the new song starting
  stopAfterChangeMs: 500,   // a stop this soon after a change is part of switching
};

export type GestureName = 'squash' | 'hop' | 'sway' | 'shake';

interface Frame { at: number; tx?: number; ty?: number; sx?: number; sy?: number; rot?: number }
interface GestureDef { duration: number; easing: (t: number) => number; frames: Frame[] }

const DEFS: Record<Exclude<GestureName, 'sway'>, GestureDef> & { sway: (dir: number) => GestureDef } = {
  // Sits down: wider and shorter, then back.
  squash: {
    duration: 380,
    easing: Easing.out(Easing.ease),
    frames: [{ at: 0, sx: 1, sy: 1 }, { at: 0.4, sx: 1.08, sy: 0.88 }, { at: 1, sx: 1, sy: 1 }],
  },
  // Up and down, with a small stretch on the way up and a small landing.
  hop: {
    duration: 440,
    easing: Easing.inOut(Easing.ease),
    frames: [
      { at: 0, ty: 0, sx: 1, sy: 1 },
      { at: 0.4, ty: -9, sx: 0.97, sy: 1.04 },
      { at: 0.75, ty: 0, sx: 1, sy: 1 },
      { at: 0.88, ty: 0, sx: 1.03, sy: 0.97 },
      { at: 1, ty: 0, sx: 1, sy: 1 },
    ],
  },
  // One lean in the direction of travel (+1 right, -1 left), then back.
  sway: (dir = 1) => ({
    duration: 520,
    easing: Easing.inOut(Easing.ease),
    frames: [{ at: 0, tx: 0, rot: 0 }, { at: 0.35, tx: 6 * dir, rot: 7 * dir }, { at: 1, tx: 0, rot: 0 }],
  }),
  // Quick side-to-side "no".
  shake: {
    duration: 420,
    easing: Easing.out(Easing.ease),
    frames: [
      { at: 0, tx: 0 }, { at: 0.15, tx: -7 }, { at: 0.3, tx: 7 }, { at: 0.45, tx: -5 },
      { at: 0.6, tx: 5 }, { at: 0.8, tx: -2 }, { at: 1, tx: 0 },
    ],
  },
};

export interface GesturePlayer {
  /** Transform to spread into the logo's style (identity when idle). */
  transform: any[];
  play: (name: GestureName, opts?: { direction?: number }) => void;
  running: () => boolean;
  stop: () => void;
}

const lerpKey = (frames: Frame[], key: keyof Omit<Frame, 'at'>, rest: number) => {
  const inputRange = frames.map((f) => f.at);
  const outputRange = frames.map((f) => (f[key] ?? rest));
  return { inputRange, outputRange };
};

/**
 * A gesture player for one logo. Each play() rebuilds the interpolations, so
 * the caller re-reads .transform after play (Header keeps it in state).
 */
export function createGesturePlayer(onChange: (transform: any[]) => void): GesturePlayer {
  const progress = new Animated.Value(0);
  let anim: Animated.CompositeAnimation | null = null;
  let busy = false;
  const self: GesturePlayer = {
    transform: [],
    play(name, { direction = 1 } = {}) {
      const def = name === 'sway' ? DEFS.sway(direction) : DEFS[name];
      if (!def) return;
      anim?.stop();
      progress.setValue(0);
      const f = def.frames;
      const tr = (key: keyof Omit<Frame, 'at'>, rest: number) => progress.interpolate(lerpKey(f, key, rest));
      const rot = progress.interpolate({ inputRange: f.map((x) => x.at), outputRange: f.map((x) => `${x.rot ?? 0}deg`) });
      self.transform = [
        { translateX: tr('tx', 0) },
        { translateY: tr('ty', 0) },
        { rotate: rot },
        { scaleX: tr('sx', 1) },
        { scaleY: tr('sy', 1) },
      ];
      onChange(self.transform);
      busy = true;
      anim = Animated.timing(progress, { toValue: 1, duration: def.duration, easing: def.easing, useNativeDriver: true });
      anim.start(() => {
        busy = false;
        anim = null;
      });
    },
    running: () => busy,
    stop() {
      anim?.stop();
      anim = null;
      busy = false;
    },
  };
  return self;
}

/** Which gesture a player event should produce (web, unchanged). */
export function createPlaybackGestureTracker(config = GESTURE_CONFIG) {
  let lastSwayAt = -Infinity;
  let lastChangeAt = -Infinity;
  return {
    songChanged({ hadPrevious, navMarker, nowMs }: { hadPrevious: boolean; navMarker?: { dir: number; at: number } | null; nowMs: number }) {
      if (!hadPrevious) return null;
      lastChangeAt = nowMs;
      if (nowMs - lastSwayAt < config.swayCooldownMs) return null;
      lastSwayAt = nowMs;
      const back = !!navMarker && navMarker.dir === -1 && Date.now() - navMarker.at <= config.directionMaxAgeMs;
      return { gesture: 'sway' as const, direction: back ? -1 : 1 };
    },
    playStarted({ nowMs }: { nowMs: number }) {
      if (nowMs - lastChangeAt < config.hopAfterChangeMs) {
        lastChangeAt = -Infinity;
        return null;
      }
      return 'hop' as const;
    },
    playStopped({ ended, nowMs }: { ended: boolean; nowMs: number }) {
      if (ended) return null;
      if (nowMs - lastChangeAt < config.stopAfterChangeMs) return null;
      return 'squash-pending' as const;
    },
    pauseConfirmed() {
      lastChangeAt = -Infinity;
    },
  };
}
