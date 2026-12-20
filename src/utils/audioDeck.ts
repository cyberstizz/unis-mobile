// src/utils/audioDeck.ts
//
// A DECK: one song slot the player can play, the app's stand-in for web's
// <audio> element. The player has exactly two (DECKS below). The sound
// engine (utils/playbackEngine.ts) uses them the way web uses its two
// elements: the active deck holds the song on screen; during a Unis Mix the
// next song starts on the other deck and they swap.
//
// Each deck is backed by a native <Audio> element from react-native-audio-api,
// mounted once in components/AudioDecks.tsx. A deck reads like a media
// element on purpose, so the engine code stays close to web's:
//
//   await deck.load(url)       new song (resolves once it's ready to play)
//   deck.play() / deck.pause()
//   deck.currentTime           read live from the native source; set = seek
//   deck.duration, deck.paused, deck.ended
//   deck.playbackRate = 1.02   (pitch kept)
//   deck.volume, deck.muted    the deck's own volume (the graph does levelling)
//   deck.unload()
//   deck.on('time' | 'ended' | 'play' | 'pause' | 'waiting' | 'playing' | 'error' | 'load', fn)
//
// Songs stream from the CDN while they play (FFmpeg build option; without it
// a song downloads in full first). Either way the decoded audio is never held
// in memory as a whole, so two decks at once cost no more than two streams.
import type { AudioTagHandle } from 'react-native-audio-api';
import { routeDeck } from './audioGraph';

type DeckEvent = 'time' | 'ended' | 'play' | 'pause' | 'waiting' | 'playing' | 'error' | 'load';

/** The <Audio> ref, plus the internal accessor the library's own MediaElementAudioSourceNode uses. */
export type DeckHandle = AudioTagHandle & {
  getFileSourceNode?: () => {
    currentTime: number;
    duration: number;
    playbackRate: number;
    routedThroughMediaElement: boolean;
  } | null;
};

interface Waiter {
  seq: number;
  resolve: () => void;
  reject: (e: Error) => void;
}

export class Deck {
  readonly name: 'A' | 'B';
  /** Set by AudioDecks once the <Audio> mounts. */
  handle: DeckHandle | null = null;
  /** Set by AudioDecks: changes the element's source. */
  setSource: ((src: string | null) => void) | null = null;

  src: string | null = null;
  paused = true;
  ended = false;
  /** True between load() and the element reporting it's ready. */
  loading = false;

  private loaded = false;
  private seq = 0;
  private lastTime = 0;
  private lastDuration = 0;
  private rate = 1;
  private vol = 1;
  private mute = false;
  private waiters: Waiter[] = [];
  private listeners = new Map<DeckEvent, Set<(v?: any) => void>>();

  constructor(name: 'A' | 'B') {
    this.name = name;
  }

  // ── events ───────────────────────────────────────────────────────

  on(event: DeckEvent, fn: (v?: any) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    (this.listeners.get(event) as Set<(v?: any) => void>).add(fn);
    return () => { this.listeners.get(event)?.delete(fn); };
  }

  private emit(event: DeckEvent, v?: any) {
    this.listeners.get(event)?.forEach((fn) => {
      try { fn(v); } catch (e) { console.error(`[deck ${this.name}] ${event} listener failed:`, e); }
    });
  }

  // ── what the engine and the player call ─────────────────────────

  /** Load a song. Resolves when it can play; rejects if it can't be loaded. */
  load(url: string): Promise<void> {
    if (url === this.src && this.loaded) {
      this.seekTo(0);
      this.ended = false;
      return Promise.resolve();
    }
    this.seq += 1;
    const seq = this.seq;
    this.src = url;
    this.loaded = false;
    this.loading = true;
    this.paused = true;
    this.ended = false;
    this.lastTime = 0;
    this.lastDuration = 0;
    this.rate = 1;
    this.rejectWaiters(new Error('replaced'));
    const p = new Promise<void>((resolve, reject) => this.waiters.push({ seq, resolve, reject }));
    this.setSource?.(url);
    return p;
  }

  /** Stop and let go of the song. */
  unload(): void {
    try { this.handle?.pause(); } catch { /* noop */ }
    this.seq += 1;
    this.src = null;
    this.loaded = false;
    this.loading = false;
    this.paused = true;
    this.ended = false;
    this.lastTime = 0;
    this.lastDuration = 0;
    this.rejectWaiters(new Error('unloaded'));
    this.setSource?.(null);
  }

  play(): Promise<void> {
    if (!this.handle || !this.src) return Promise.reject(new Error('nothing loaded'));
    this.paused = false;
    this.ended = false;
    try { this.handle.play(); } catch (e) { this.paused = true; return Promise.reject(e as Error); }
    return Promise.resolve();
  }

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    try { this.handle?.pause(); } catch { /* noop */ }
  }

  get currentTime(): number {
    const node = this.nativeNode();
    const t = node ? Number(node.currentTime) : NaN;
    return Number.isFinite(t) ? t : this.lastTime;
  }

  set currentTime(seconds: number) {
    this.seekTo(seconds);
  }

  seekTo(seconds: number): void {
    const s = Math.max(0, seconds || 0);
    this.lastTime = s;
    try { this.handle?.seekToTime(s); } catch { /* noop */ }
  }

  get duration(): number {
    const node = this.nativeNode();
    const d = node ? Number(node.duration) : NaN;
    if (Number.isFinite(d) && d > 0) return d;
    return this.lastDuration > 0 ? this.lastDuration : NaN;
  }

  get playbackRate(): number {
    return this.rate;
  }

  set playbackRate(value: number) {
    const r = Math.max(0.5, Math.min(2, Number(value) || 1));
    this.rate = r;
    try { this.handle?.setPlaybackRate(r); } catch { /* noop */ }
  }

  get volume(): number {
    return this.vol;
  }

  set volume(value: number) {
    this.vol = Math.max(0, Math.min(1, Number(value)));
    try { this.handle?.setVolume(this.vol); } catch { /* noop */ }
  }

  get muted(): boolean {
    return this.mute;
  }

  set muted(value: boolean) {
    this.mute = !!value;
    try { this.handle?.setMuted(this.mute); } catch { /* noop */ }
  }

  /** The native file source playing this deck's song, or null. */
  nativeNode() {
    try { return this.handle?.getFileSourceNode?.() ?? null; } catch { return null; }
  }

  // ── what AudioDecks reports from the <Audio> element ────────────

  _onLoad(): void {
    // Also fires when the element re-arms a song after it ended: re-plug it.
    routeDeck(this);
    if (this.rate !== 1) { try { this.handle?.setPlaybackRate(this.rate); } catch { /* noop */ } }
    const d = this.duration;
    if (Number.isFinite(d) && d > 0) this.lastDuration = d;
    if (!this.loaded && this.src) {
      this.loaded = true;
      this.loading = false;
      const seq = this.seq;
      const ready = this.waiters.filter((w) => w.seq === seq);
      this.waiters = this.waiters.filter((w) => w.seq !== seq);
      ready.forEach((w) => w.resolve());
      this.emit('load');
    }
  }

  _onError(err: Error): void {
    this.loading = false;
    this.paused = true;
    this.rejectWaiters(err);
    this.emit('error', err);
  }

  _onTime(seconds: number): void {
    this.lastTime = seconds;
    this.emit('time', seconds);
  }

  _onEnded(): void {
    this.paused = true;
    this.ended = true;
    this.emit('ended');
  }

  _onPlay(): void { this.paused = false; this.emit('play'); }
  // Also fires when the system pauses the song (a call, another app).
  _onPause(): void { this.paused = true; this.emit('pause'); }
  _onWaiting(): void { this.emit('waiting'); }
  _onPlaying(): void { this.emit('playing'); }

  private rejectWaiters(err: Error) {
    const w = this.waiters;
    this.waiters = [];
    w.forEach((x) => x.reject(err));
  }
}

/** The player's two decks, for the whole app. */
export const DECKS: [Deck, Deck] = [new Deck('A'), new Deck('B')];

/** The other deck. */
/**
 * Two more decks for the Mix editor's Preview (utils/mixPreview.ts), so a
 * preview never touches the song on the player's own decks.
 */
export const PREVIEW_DECKS: [Deck, Deck] = [new Deck('A'), new Deck('B')];

export const otherDeck = (d: Deck | null | undefined): Deck => (d === DECKS[0] ? DECKS[1] : DECKS[0]);
