// src/utils/sleepTimer.ts — mobile port of web src/utils/sleepTimer.js.
//
// The sleep timer: stop the music after N minutes, or at the end of this song.
// The last 10 seconds fade out (through the audio graph when the deck plays
// through it, otherwise the deck's volume), then playback pauses and the
// volume is put back. Session only: closing the app clears it.
// When it ends, the app event 'sleep-ended' fires (web: unis:sleep-ended).

import { useSyncExternalStore } from 'react';
import { getContext, laneFor, isRouted } from './audioGraph';
import type { Deck } from './audioDeck';
import { emitAppEvent } from './appEvents';

export interface SleepState { mode: null | 'time' | 'end'; endsAt: number | null }

const FADE_SEC = 10;
let state: SleepState = { mode: null, endsAt: null };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let mediaGetter: () => Deck | null = () => null;
let fading: { el: Deck; restore: () => void } | null = null;

function set(next: SleepState) {
  state = next;
  listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
}

export function subscribeSleep(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function getSleep(): SleepState { return state; }
export function useSleepTimer(): SleepState { return useSyncExternalStore(subscribeSleep, getSleep, getSleep); }

/** The player tells the timer how to find the playing deck. */
export function bindSleepMedia(getter: () => Deck | null) { mediaGetter = getter; }

export function startSleep(minutes: number) {
  cancelFade();
  set({ mode: 'time', endsAt: Date.now() + minutes * 60000 });
  run();
}

export function sleepAtEndOfSong() {
  cancelFade();
  set({ mode: 'end', endsAt: null });
  run();
}

export function cancelSleep() {
  cancelFade();
  set({ mode: null, endsAt: null });
  stop();
}

/** Seconds left (time mode), or for 'end' the time left in the song. */
export function sleepRemaining(): number | null {
  if (state.mode === 'time') return Math.max(0, ((state.endsAt as number) - Date.now()) / 1000);
  if (state.mode === 'end') {
    const el = mediaGetter();
    return el && Number.isFinite(el.duration) ? Math.max(0, el.duration - el.currentTime) : null;
  }
  return null;
}

function stop() { if (timer) { clearInterval(timer); timer = null; } }

function run() {
  stop();
  timer = setInterval(() => {
    if (!state.mode) { stop(); return; }
    const left = sleepRemaining();
    listeners.forEach((fn) => { try { fn(); } catch { /* noop */ } });
    if (left == null) return;
    const el = mediaGetter();
    if (left <= FADE_SEC && !fading && el && !el.paused) beginFade(el, left);
    if (left <= 0.15) finish();
  }, 250);
}

function beginFade(el: Deck, seconds: number) {
  const lane = isRouted(el) ? laneFor(el) : null;
  const ctx = getContext();
  if (lane && ctx) {
    const now = ctx.currentTime;
    const p = lane.level.gain;
    const from = p.value;
    try { p.cancelScheduledValues(now); } catch { /* noop */ }
    p.setValueAtTime(from, now);
    p.linearRampToValueAtTime(0.0001, now + Math.max(0.5, seconds));
    fading = { el, restore: () => { try { p.cancelScheduledValues(ctx.currentTime); p.setValueAtTime(from, ctx.currentTime); } catch { /* noop */ } } };
    return;
  }
  const startVol = el.volume;
  const t0 = performance.now();
  const id = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / (Math.max(0.5, seconds) * 1000));
    el.volume = startVol * (1 - k);
  }, 100);
  fading = { el, restore: () => { clearInterval(id); el.volume = startVol; } };
}

function cancelFade() {
  if (fading) { fading.restore(); fading = null; }
}

function finish() {
  const el = fading?.el || mediaGetter();
  try { el?.pause(); } catch { /* noop */ }
  cancelFade();
  set({ mode: null, endsAt: null });
  stop();
  // The player shows "Sleep timer ended" (it listens for this).
  emitAppEvent('sleep-ended');
}

// Any touch during the fade cancels it and keeps the music going.
export function sleepFading() { return !!fading; }
export function cancelSleepFade() { if (fading) { cancelSleep(); } }

export function formatSleep(sec: number | null | undefined): string {
  if (sec == null) return '';
  const s = Math.ceil(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}
