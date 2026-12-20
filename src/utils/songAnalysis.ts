// src/utils/songAnalysis.ts — mobile copy of web src/utils/songAnalysis.js.
//
// What the server measured about each song (loudness, true peak, tempo, beats,
// key, intro/outro, waveform), fetched in batches and kept for the session.
// GET /v1/media/songs/analysis?ids=a,b,c  (see PlaybackController.java)
//
// A song the server hasn't measured yet comes back with analyzed=false; it is
// asked about again after two minutes, so a fresh upload picks up its values.

import axiosInstance from '../services/axiosInstance';

export interface SongAnalysis {
  songId: string;
  analyzed: boolean;
  waveform?: string;
  motionUrl?: string | null;
  motionDurationMs?: number | null;
  bpm?: number | null;
  [k: string]: any;
}

const cache = new Map<string, SongAnalysis>();     // songId -> analysis object (analyzed true/false)
const fetchedAt = new Map<string, number>();       // songId -> ms
const pending = new Map<string, Promise<void>>();  // songId -> Promise
const listeners = new Set<() => void>();
const RETRY_MS = 120000;

const idOf = (item: any): string | null => (item && typeof item === 'object' ? (item.id || item.songId) : item) || null;

export function getAnalysis(songOrId: any): SongAnalysis | null {
  const id = idOf(songOrId);
  if (!id) return null;
  const a = cache.get(id);
  return a && a.analyzed ? a : null;
}

/** The raw record even when not analyzed (has releaseId and duration). */
export function getAnalysisRecord(songOrId: any): SongAnalysis | null {
  const id = idOf(songOrId);
  return id ? cache.get(id) || null : null;
}

export function subscribeAnalysis(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function notify() {
  listeners.forEach((fn) => { try { fn(); } catch (e) { console.error('[songAnalysis] listener failed:', e); } });
}

function needsFetch(id: string, now: number): boolean {
  if (pending.has(id)) return false;
  const a = cache.get(id);
  if (!a) return true;
  if (a.analyzed) return false;
  return now - (fetchedAt.get(id) || 0) > RETRY_MS;
}

/**
 * Makes sure the given songs' values are loaded. Resolves once they are (or
 * the request failed). Videos and items without an id are ignored.
 */
export function loadAnalysis(items: any[] | null | undefined): Promise<void> {
  const now = Date.now();
  const ids = [...new Set((items || [])
    .filter((it) => !it || typeof it !== 'object' || it.type !== 'video')
    .map(idOf)
    .filter(Boolean))] as string[];
  const want = ids.filter((id) => needsFetch(id, now));
  const waits = ids.filter((id) => pending.has(id)).map((id) => pending.get(id) as Promise<void>);
  for (let i = 0; i < want.length; i += 40) {
    const batch = want.slice(i, i + 40);
    const p: Promise<void> = axiosInstance.get(`/v1/media/songs/analysis?ids=${batch.join(',')}`)
      .then((res) => {
        const rows = Array.isArray(res?.data) ? res.data : [];
        const t = Date.now();
        batch.forEach((id) => { fetchedAt.set(id, t); if (!cache.has(id)) cache.set(id, { songId: id, analyzed: false }); });
        rows.forEach((r: any) => { if (r?.songId) { cache.set(r.songId, r); fetchedAt.set(r.songId, t); } });
        notify();
      })
      .catch((err: any) => {
        console.warn('[songAnalysis] could not load song measurements:', err?.message || err);
        const t = Date.now();
        batch.forEach((id) => { fetchedAt.set(id, t); if (!cache.has(id)) cache.set(id, { songId: id, analyzed: false }); });
      })
      .finally(() => batch.forEach((id) => pending.delete(id)));
    batch.forEach((id) => pending.set(id, p));
    waits.push(p);
  }
  return Promise.all(waits).then(() => undefined);
}

/**
 * Updates what this session knows about a song without asking the server,
 * e.g. right after its motion cover was added or removed, so the player shows
 * the change at once.
 */
export function patchAnalysis(songId: string, fields: Partial<SongAnalysis>): void {
  if (!songId || !fields) return;
  cache.set(songId, { ...(cache.get(songId) || { songId, analyzed: false }), ...fields });
  fetchedAt.set(songId, Date.now());
  notify();
}

/** The song's motion cover {url, durationMs}, or null (components/MotionCover). */
export function getMotion(songOrId: any): { url: string; durationMs: number; bpm: number | null } | null {
  const a = getAnalysisRecord(songOrId);
  return a?.motionUrl ? { url: a.motionUrl, durationMs: Number(a.motionDurationMs) || 0, bpm: a.bpm ?? null } : null;
}

/** Polls one song until the server has measured it (upload wizard). */
export async function waitForAnalysis(
  songId: string,
  { timeoutMs = 90000, everyMs = 3000, signal }: { timeoutMs?: number; everyMs?: number; signal?: AbortSignal } = {},
): Promise<SongAnalysis | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (signal?.aborted) return null;
    fetchedAt.delete(songId);
    cache.delete(songId);
    await loadAnalysis([songId]);
    const a = getAnalysis(songId);
    if (a) return a;
    await new Promise((r) => setTimeout(r, everyMs));
  }
  return null;
}

/** Waveform peaks 0..1 (Float32Array of 1000), or null. */
const wfCache = new Map<string, Float32Array>();
export function waveformOf(analysis: SongAnalysis | null | undefined): Float32Array | null {
  if (!analysis?.waveform) return null;
  const key = analysis.songId;
  if (wfCache.has(key)) return wfCache.get(key) as Float32Array;
  try {
    const bin = atob(analysis.waveform as string);
    const out = new Float32Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) / 255;
    wfCache.set(key, out);
    return out;
  } catch {
    return null;
  }
}

/** Peak (0..1) of a waveform between two times in seconds. */
export function peakBetween(wf: Float32Array | null, durationSec: number, t0: number, t1: number): number {
  if (!wf || !durationSec || t1 <= 0 || t0 >= durationSec) return 0;
  const n = wf.length;
  const a = Math.max(0, Math.floor((t0 / durationSec) * n));
  const b = Math.min(n, Math.max(a + 1, Math.ceil((t1 / durationSec) * n)));
  let m = 0;
  for (let i = a; i < b; i++) if (wf[i] > m) m = wf[i];
  return m;
}

export function _resetAnalysisCache(): void { cache.clear(); fetchedAt.clear(); pending.clear(); wfCache.clear(); }
