// src/utils/queuePersistence.ts — mobile copy of web src/utils/queuePersistence.js.
//
// Keeps the play queue across app restarts. PlayerContext saves on a debounce
// and restores once at start-up (after hydrateDeviceStore() has run).
//
// SIZE
// A full song object is ~756 bytes, so a 300-track queue is ~222 KB. That
// lives in the deviceStore JSON file (not SecureStore, which is meant for
// small secrets). The cap below is a sanity guard, not a real constraint.
//
// PRIVACY
// The key is namespaced per user and cleared on logout. Without that, signing
// out and back in as someone else on a shared phone would surface the
// previous account's queue.
import { deviceStore } from './deviceStore';

const STORAGE_PREFIX = 'unis.queue';

// Bump when the persisted shape changes. Old payloads are dropped rather than
// fed to a player that no longer understands them.
const SCHEMA_VERSION = 1;

// Sanity cap, not a budget constraint — see the size note above.
const MAX_PERSISTED_TRACKS = 500;

// Stale queues are dropped. A week-old queue is not something the user is
// still trying to resume.
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const keyFor = (userId?: string | null) => `${STORAGE_PREFIX}.${userId || 'guest'}`;

export type RepeatMode = 'off' | 'all' | 'one';

export interface QueueState {
  queue: any[];
  originalQueue: any[];
  currentIndex: number;
  currentMedia: any | null;
  queueSource: any | null;
  isShuffled: boolean;
  repeatMode: RepeatMode;
  autoplay: boolean;
  currentTime: number;
}

/**
 * Persist the queue. Called on a debounce from PlayerContext.
 *
 * `isPlaying` is deliberately NOT persisted: the queue comes back paused and
 * the listener presses play, the same as on web.
 */
export function saveQueueState(userId: string | null | undefined, state: Partial<QueueState> | null | undefined): boolean {
  try {
    const {
      queue = [],
      originalQueue = [],
      currentIndex = 0,
      currentMedia = null,
      queueSource = null,
      isShuffled = false,
      repeatMode = 'off',
      autoplay = false,
      currentTime = 0,
    } = state || {};

    if (!queue.length && !currentMedia) {
      clearQueueState(userId);
      return true;
    }

    const payload = {
      v: SCHEMA_VERSION,
      savedAt: Date.now(),
      queue: queue.slice(0, MAX_PERSISTED_TRACKS),
      originalQueue: originalQueue.slice(0, MAX_PERSISTED_TRACKS),
      currentIndex,
      currentMedia,
      queueSource,
      isShuffled,
      repeatMode,
      autoplay,
      // Resume position, so a restart mid-track picks up where it left off.
      currentTime,
    };

    deviceStore.setItem(keyFor(userId), JSON.stringify(payload));
    return true;
  } catch (err: any) {
    // Losing the persisted queue must never break playback: degrade to
    // in-memory only.
    console.warn('[QueuePersistence] Could not save queue state:', err?.name || err);
    clearQueueState(userId);
    return false;
  }
}

/**
 * Restore a previously persisted queue. Returns null when there is nothing
 * usable, so the caller can just fall through to empty state.
 */
export function loadQueueState(userId: string | null | undefined): QueueState | null {
  try {
    const raw = deviceStore.getItem(keyFor(userId));
    if (!raw) return null;

    const parsed = JSON.parse(raw);

    if (parsed?.v !== SCHEMA_VERSION) {
      console.log('[QueuePersistence] Dropping queue saved under an older schema');
      clearQueueState(userId);
      return null;
    }

    if (!parsed.savedAt || Date.now() - parsed.savedAt > MAX_AGE_MS) {
      console.log('[QueuePersistence] Dropping stale queue');
      clearQueueState(userId);
      return null;
    }

    if (!Array.isArray(parsed.queue)) return null;

    // Guard the index against a truncated or edited queue.
    const safeIndex =
      Number.isInteger(parsed.currentIndex) &&
      parsed.currentIndex >= 0 &&
      parsed.currentIndex < parsed.queue.length
        ? parsed.currentIndex
        : 0;

    console.log(`[QueuePersistence] Restored ${parsed.queue.length} tracks`);

    return {
      queue: parsed.queue,
      originalQueue: Array.isArray(parsed.originalQueue) ? parsed.originalQueue : parsed.queue,
      currentIndex: safeIndex,
      currentMedia: parsed.currentMedia ?? parsed.queue[safeIndex] ?? null,
      queueSource: parsed.queueSource ?? null,
      isShuffled: Boolean(parsed.isShuffled),
      repeatMode: ['off', 'all', 'one'].includes(parsed.repeatMode) ? parsed.repeatMode : 'off',
      autoplay: Boolean(parsed.autoplay),
      currentTime: Number.isFinite(parsed.currentTime) ? parsed.currentTime : 0,
    };
  } catch (err: any) {
    console.warn('[QueuePersistence] Could not restore queue state:', err?.name || err);
    clearQueueState(userId);
    return null;
  }
}

/** Remove one user's persisted queue. Call on logout. */
export function clearQueueState(userId: string | null | undefined): void {
  deviceStore.removeItem(keyFor(userId));
}

/**
 * Remove every persisted queue regardless of user. Use in the logout path and
 * the session-expired handler, where the userId may already be gone.
 */
export function clearAllQueueState(): void {
  deviceStore.keys().forEach((key) => {
    if (key.startsWith(STORAGE_PREFIX)) deviceStore.removeItem(key);
  });
  console.log('[QueuePersistence] Cleared all persisted queues');
}

export default { saveQueueState, loadQueueState, clearQueueState, clearAllQueueState };
