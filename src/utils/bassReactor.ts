// src/utils/bassReactor.ts — mobile port of web src/utils/bassReactor.js
// (the live engine; the pure detector is utils/beatDetector.ts).
//
// Listens to the player's master output (utils/audioGraph's tap, after
// levelling and any Unis Mix) with a native AnalyserNode, runs the drum
// detector ~60 times a second, and sends every subscriber a BeatFrame each
// animation frame. The header logo (utils/logoMotion) and the light pulse
// (utils/lightPulse) move to drumKick / drumSnare.
//
// Differences from web:
//   • There's no media element to route: both decks always play through the
//     graph (utils/audioGraph routeDeck). attachDeck(deck) only checks that
//     the graph is running and remembers which song is playing, so a new song
//     starts the detector fresh.
//   • No CORS rules: native audio has no tainted elements.
//   • The kill switch lives in deviceStore ('unis-logo-pulse' = 'off').
//
// Work only happens while something subscribes, and subscribers only exist
// while something that moves is on screen and music plays.
import { getContext, getTap, isRunning, resumeContext } from './audioGraph';
import deviceStore from './deviceStore';
import { createBeatDetector, type BeatDetector, type BeatFrame } from './beatDetector';
import type { Deck } from './audioDeck';

export { DETECTOR_CONFIG, type BeatFrame } from './beatDetector';

const KILL_SWITCH_KEY = 'unis-logo-pulse';
const ANALYSER_MIN_DB = -95;
const ANALYSER_MAX_DB = -5;
// Listen at most ~60 times a second (every threshold was measured with
// ~16.7 ms between spectra). In-between frames still go out (no hit, same
// drumsIn) so animations run at the screen's full rate.
const DETECT_EVERY_MS = 14;

let analyser: any = null;
let freqData: Uint8Array | null = null;
let detector: BeatDetector | null = null;
let followed: Deck | null = null;
let followedSrc = '';

const subscribers = new Set<(frame: BeatFrame) => void>();
let rafId: number | null = null;
let lastTs: number | null = null;
let lastDetectTs: number | null = null;
let lastOut: BeatFrame | null = null;

export function isPulseEnabled(): boolean {
  return deviceStore.getItem(KILL_SWITCH_KEY) !== 'off';
}

export function setPulseEnabled(on: boolean): void {
  deviceStore.setItem(KILL_SWITCH_KEY, on ? 'on' : 'off');
}

function ensureAnalyser(): boolean {
  if (analyser) return true;
  const ctx = getContext();
  const tap = getTap();
  if (!ctx || !tap) return false;
  try {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;              // bin ≈ 21–23 Hz: enough to isolate the kick
    analyser.smoothingTimeConstant = 0;   // flux needs raw frames
    analyser.minDecibels = ANALYSER_MIN_DB;
    analyser.maxDecibels = ANALYSER_MAX_DB;
    freqData = new Uint8Array(analyser.frequencyBinCount);
    tap.connect(analyser);                // a listener only: the graph already reaches the speakers
    detector = createBeatDetector({ binHz: ctx.sampleRate / analyser.fftSize, binCount: analyser.frequencyBinCount });
    return true;
  } catch (err) {
    console.error('[bassReactor] analyser failed:', err);
    analyser = null;
    return false;
  }
}

/**
 * Follow the deck that's playing. Safe to call repeatedly. Returns true when
 * the detector can hear it.
 */
export function attachDeck(deck: Deck | null | undefined): boolean {
  if (!deck || !isPulseEnabled()) return false;
  if (!isRunning()) {
    resumeContext();
    return false;
  }
  if (!ensureAnalyser()) return false;
  if (followed !== deck) {
    followed = deck;
    followedSrc = deck.src || '';
    detector?.reset();
  }
  return true;
}

function frame(ts: number) {
  rafId = requestAnimationFrame(frame);
  if (!analyser || !detector || !freqData) return;

  const dt = lastTs == null ? 1 / 60 : (ts - lastTs) / 1000;
  lastTs = ts;

  // A new song: start fresh, so the last song's drums don't carry over.
  const src = followed?.src || '';
  if (src !== followedSrc) {
    followedSrc = src;
    detector.reset();
    lastOut = null;
  }

  let out: BeatFrame;
  if (lastDetectTs != null && ts - lastDetectTs < DETECT_EVERY_MS && lastOut) {
    out = { kickHit: 0, snareHit: 0, hatHit: 0, drumKick: 0, drumSnare: 0, drumsIn: lastOut.drumsIn, kick: lastOut.kick, dt };
  } else {
    const detectDt = lastDetectTs == null ? 1 / 60 : (ts - lastDetectTs) / 1000;
    lastDetectTs = ts;
    try {
      analyser.getByteFrequencyData(freqData);
    } catch {
      return;
    }
    out = detector.process({ bins: freqData, dt: detectDt, nowMs: ts });
    lastOut = out;
    out = { ...out, dt };
  }

  subscribers.forEach((fn) => {
    try { fn(out); } catch (e) { console.error('[bassReactor] subscriber error:', e); }
  });
}

function startLoop() {
  if (rafId == null && analyser && subscribers.size > 0) {
    lastTs = null;
    lastDetectTs = null;
    rafId = requestAnimationFrame(frame);
  }
}

/** Beat frames every animation frame while subscribed. Returns unsubscribe. */
export function subscribeBeat(fn: (frame: BeatFrame) => void): () => void {
  subscribers.add(fn);
  startLoop();
  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0 && rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
      lastTs = null;
      detector?.reset();
    }
  };
}

/** Kick the loop after a late attach (analyser created after subscribe). */
export function ensureRunning(): void {
  startLoop();
}
