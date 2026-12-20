// src/utils/audioGraph.ts — mobile port of web src/utils/audioGraph.js.
//
// The player's one audio graph (react-native-audio-api, the Web Audio API
// running natively). Each of the player's two decks (utils/audioDeck.ts) gets
// its own LANE, and every lane feeds one master bus — the same wiring as web:
//
//   deck ─► level (levelling gain)
//        ─► lows  (low shelf, 220 Hz: the bass swap)
//        ─► hp    (high-pass: Rise thins the outgoing song)
//        ─► lp    (low-pass: Rise opens up the incoming song)
//        ─► fade  (the transition's volume curve)
//        ─► master ─► limiter (-1 dB) ─► speakers
//                           └─► tap (the header logo's beat detector listens here)
//         lp ─► send ─► echo (half-beat delay, feedback) ─► master
//
// Differences from web:
//   • Every deck always plays through the graph (there's no browser that
//     might refuse; no "unrouted" fallback is needed).
//   • A deck's song is a native file source that's replaced whenever the deck
//     loads a song (and after it ends), so routeDeck() re-plugs the new source
//     into the deck's lane each time the deck reports it loaded.
//   • The limiter is a soft-clip curve on a WaveShaper (the native library has
//     no compressor node): straight through below -1 dBFS, rounded off above,
//     so a quiet song turned up (Loud) can't clip.
//   • The audio session (background playback, interruptions) is set up here
//     once (web: navigator.audioSession).
import { Platform } from 'react-native';
import {
  AudioContext,
  AudioManager,
  GainNode,
  BiquadFilterNode,
  DelayNode,
  WaveShaperNode,
  MediaElementAudioSourceNode,
} from 'react-native-audio-api';
import type { Deck } from './audioDeck';

export interface Lane {
  deck: Deck;
  src: MediaElementAudioSourceNode | null;
  level: GainNode;
  lows: BiquadFilterNode;
  hp: BiquadFilterNode;
  lp: BiquadFilterNode;
  fade: GainNode;
  send: GainNode;
  delay: DelayNode;
  feedback: GainNode;
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let limiter: WaveShaperNode | null = null;
let tap: GainNode | null = null;
let failed = false;
const lanes = new Map<Deck, Lane>();
let sessionSet = false;

/** Background playback, lock-screen friendly, ducking on interruptions. */
export function claimPlaybackSession(): void {
  if (sessionSet) return;
  sessionSet = true;
  try {
    AudioManager.setSystemOptions({
      ios: { category: 'playback', mode: 'default', options: ['allowAirPlay', 'allowBluetoothA2DP'] },
    });
    AudioManager.observeAudioInterruptions(Platform.OS === 'android' ? 'gain' : true);
  } catch (e) {
    console.warn('[audioGraph] audio session options not applied:', (e as any)?.message || e);
  }
}

// -1 dBFS soft clip: linear to 0.891, then a smooth knee that approaches 1.
function limiterCurve(): Float32Array {
  const n = 2048;
  const curve = new Float32Array(n);
  const th = 0.891;
  for (let i = 0; i < n; i += 1) {
    const x = (i / (n - 1)) * 2 - 1;
    const ax = Math.abs(x);
    const y = ax <= th ? ax : th + (1 - th) * Math.tanh((ax - th) / (1 - th));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

/** The one AudioContext (created on first use), or null if it couldn't start. */
export function getContext(): AudioContext | null {
  if (ctx) return ctx;
  if (failed) return null;
  claimPlaybackSession();
  try {
    ctx = new AudioContext();
  } catch (e) {
    failed = true;
    console.error('[audioGraph] could not start the audio engine:', e);
    return null;
  }
  master = ctx.createGain();
  limiter = ctx.createWaveShaper();
  limiter.curve = limiterCurve();
  limiter.oversample = '2x';
  tap = ctx.createGain();
  master.connect(limiter);
  limiter.connect(ctx.destination);
  limiter.connect(tap);
  return ctx;
}

/** Resolves true once the graph is running. */
export function ensureRunning(timeoutMs = 600): Promise<boolean> {
  const c = getContext();
  if (!c) return Promise.resolve(false);
  if (c.state === 'running') return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: boolean) => { if (!done) { done = true; resolve(v); } };
    c.resume().then(() => finish(c.state === 'running')).catch(() => finish(false));
    setTimeout(() => finish(c.state === 'running'), timeoutMs);
  });
}

export function isRunning(): boolean {
  return !!(ctx && ctx.state === 'running');
}

export function resumeContext(): AudioContext | null {
  const c = getContext();
  if (c && c.state !== 'running') c.resume().catch(() => {});
  return c;
}

/** The node the logo's analyser listens to (after the limiter). */
export function getTap(): GainNode | null {
  getContext();
  return tap;
}

/** True once this deck plays through the graph (always, once it has a lane and a song). */
export function isRouted(deck: Deck | null | undefined): boolean {
  return !!(deck && lanes.get(deck)?.src);
}

/** The deck's lane, creating its nodes the first time. Null if the graph couldn't start. */
export function laneFor(deck: Deck | null | undefined): Lane | null {
  if (!deck) return null;
  const existing = lanes.get(deck);
  if (existing) return existing;
  const c = getContext();
  if (!c || !master) return null;

  const level = c.createGain();
  const lows = c.createBiquadFilter(); lows.type = 'lowshelf'; lows.frequency.value = 220; lows.gain.value = 0;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 10; hp.Q.value = 0.7;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 20000; lp.Q.value = 0.7;
  const fade = c.createGain();
  level.connect(lows); lows.connect(hp); hp.connect(lp); lp.connect(fade); fade.connect(master);

  const send = c.createGain(); send.gain.value = 0;
  const delay = c.createDelay(2); delay.delayTime.value = 0.3;
  const echoTone = c.createBiquadFilter(); echoTone.type = 'bandpass'; echoTone.frequency.value = 1500; echoTone.Q.value = 0.6;
  const feedback = c.createGain(); feedback.gain.value = 0;
  lp.connect(send); send.connect(delay); delay.connect(echoTone); echoTone.connect(feedback); feedback.connect(delay); echoTone.connect(master);

  const lane: Lane = { deck, src: null, level, lows, hp, lp, fade, send, delay, feedback };
  lanes.set(deck, lane);
  return lane;
}

/**
 * Plug the deck's current song into its lane. Called every time the deck
 * reports it loaded (a new song, or the same song re-armed after it ended).
 */
export function routeDeck(deck: Deck): boolean {
  const lane = laneFor(deck);
  const handle = deck.handle;
  if (!lane || !handle || !ctx) return false;
  const native = deck.nativeNode();
  if (native?.routedThroughMediaElement) return true;   // already plugged in
  if (lane.src) {
    try { lane.src.disconnect(); } catch { /* its source is gone already */ }
    lane.src = null;
  }
  try {
    const src = ctx.createMediaElementSource(handle);
    src.connect(lane.level);
    lane.src = src;
    return true;
  } catch (e) {
    console.error('[audioGraph] could not route the deck:', (e as any)?.message || e);
    return false;
  }
}

/** Puts a lane back to neutral (full volume, no filters, no echo), now. */
export function resetLane(lane: Lane | null | undefined, { keepLevel = true }: { keepLevel?: boolean } = {}): void {
  if (!lane || !ctx) return;
  const now = ctx.currentTime;
  const params = [lane.fade.gain, lane.lows.gain, lane.hp.frequency, lane.lp.frequency, lane.send.gain, lane.feedback.gain];
  if (!keepLevel) params.push(lane.level.gain);
  params.forEach((p) => { try { p.cancelScheduledValues(now); } catch { /* noop */ } });
  lane.fade.gain.setValueAtTime(1, now);
  lane.lows.gain.setValueAtTime(0, now);
  lane.hp.frequency.setValueAtTime(10, now);
  lane.lp.frequency.setValueAtTime(20000, now);
  lane.send.gain.setValueAtTime(0, now);
  lane.feedback.gain.setValueAtTime(0, now);
  if (!keepLevel) lane.level.gain.setValueAtTime(1, now);
}

/** Smoothly moves a lane's levelling gain (linear gain, not dB). */
export function setLaneLevel(lane: Lane | null | undefined, gain: number, seconds = 0.25): void {
  if (!lane || !ctx) return;
  const now = ctx.currentTime;
  try { lane.level.gain.cancelScheduledValues(now); } catch { /* noop */ }
  lane.level.gain.setTargetAtTime(gain, now, Math.max(0.01, seconds / 3));
}

export function currentTime(): number {
  return ctx ? ctx.currentTime : 0;
}
