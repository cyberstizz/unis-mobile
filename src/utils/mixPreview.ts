// src/utils/mixPreview.ts — mobile port of web src/utils/mixPreview.js.
//
// The Mix editor's Preview: plays one transition on two private decks
// (PREVIEW_DECKS, mounted by components/AudioDecks), starting two bars before
// the mix, exactly as the engine would play it (same plan, same curves, same
// beat lock). The caller pauses the main player first.
import { PREVIEW_DECKS } from './audioDeck';
import { laneFor, resetLane, setLaneLevel, ensureRunning, getContext } from './audioGraph';
import { scheduleBlend, expectedB } from './mixAutomation';
import type { MixPlan } from './mixPlanner';

let current: { stop?: () => void } | null = null;

interface PreviewOptions {
  urlA: string;
  urlB: string;
  plan: MixPlan;
  gainA?: number;
  gainB?: number;
  /** A-time, about 5 times a second (for the playhead). */
  onTime?: (x: number) => void;
  onEnd?: () => void;
  onError?: (msg: string) => void;
}

/** Starts a preview. Returns a stop() function. */
export async function startPreview({ urlA, urlB, plan, gainA = 1, gainB = 1, onTime, onEnd, onError }: PreviewOptions): Promise<() => void> {
  stopPreview();
  const ok = await ensureRunning(1500);
  if (!ok) { onError?.('Tap Preview again to allow sound.'); onEnd?.(); return () => {}; }
  const [A, B] = PREVIEW_DECKS;
  const laneA = laneFor(A);
  const laneB = laneFor(B);
  const c = getContext();
  if (!laneA || !laneB || !c) { onError?.('This phone can’t preview mixes.'); onEnd?.(); return () => {}; }
  const token: { stop?: () => void } = {};
  current = token;
  let iv: ReturnType<typeof setInterval> | null = null;

  const finish = () => {
    if (iv) clearInterval(iv);
    iv = null;
    if (current === token) current = null;
    [A, B].forEach((d) => { try { d.pause(); } catch { /* noop */ } });
    resetLane(laneA, { keepLevel: false });
    resetLane(laneB, { keepLevel: false });
    onEnd?.();
  };
  token.stop = finish;

  resetLane(laneA, { keepLevel: false });
  resetLane(laneB, { keepLevel: false });
  laneB.fade.gain.setValueAtTime(0, c.currentTime);
  setLaneLevel(laneA, gainA, 0.02);
  setLaneLevel(laneB, gainB, 0.02);

  const bar = plan.barSec || 2;
  const from = Math.max(0, plan.aStart - 2 * bar);
  const until = Math.max(plan.aEnd, plan.windowEnd) + 2 * bar;
  try {
    await Promise.all([A.load(urlA), B.load(urlB)]);
  } catch {
    if (current !== token) return () => {};
    onError?.('Couldn’t load the songs for a preview.');
    finish();
    return () => {};
  }
  if (current !== token) return () => {};
  A.currentTime = from;
  B.playbackRate = plan.rate || 1;

  try { await A.play(); } catch { onError?.('Tap Preview again to allow sound.'); finish(); return () => {}; }
  scheduleBlend(laneA, laneB, plan, A.currentTime, gainB);

  let bStarted = false;
  let glideAt: number | null = null;
  iv = setInterval(() => {
    if (current !== token) { if (iv) clearInterval(iv); return; }
    const x = A.currentTime;
    onTime?.(x);
    if (!bStarted && x >= plan.bStartAt - 0.6) {
      bStarted = true;
      B.currentTime = Math.max(0, expectedB(plan, x + 0.05));
      B.play().catch(() => {});
    }
    if (bStarted && x >= plan.bStartAt && x < plan.aEnd && plan.rate) {
      const err = B.currentTime - expectedB(plan, x);
      if (Math.abs(err) > 0.3) B.currentTime = expectedB(plan, x);
      else B.playbackRate = plan.rate * (1 - Math.max(-0.03, Math.min(0.03, err * 0.8)));
    }
    if (x >= plan.aEnd && glideAt == null) glideAt = Date.now();
    if (glideAt != null && (plan as any).glideSec) {
      const k = Math.min(1, (Date.now() - glideAt) / ((plan as any).glideSec * 1000));
      B.playbackRate = (plan.rate || 1) + (1 - (plan.rate || 1)) * k;
    }
    if (x >= until || A.ended) finish();
  }, 200);

  return finish;
}

export function stopPreview(): void {
  if (current?.stop) current.stop();
  current = null;
}
