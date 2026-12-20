// src/utils/deviceStore.ts — the app's stand-in for the web's localStorage.
//
// Web utils read settings synchronously (getPlaybackSettings(), lyricLineOn(),
// loadQueueState()…). SecureStore is async and meant for small secrets (the
// JWT), so it can't hold a 300-song queue. This keeps every value in memory,
// reads synchronously, and saves the whole store to one JSON file in the
// app's document folder a moment after each change.
//
//   await hydrateDeviceStore();            // once, at app start (App.tsx)
//   deviceStore.getItem('key')             // string | null, sync
//   deviceStore.setItem('key', 'value')    // sync; saved to disk shortly after
//   deviceStore.removeItem('key')
//   onDeviceStoreReady(fn)                 // runs once the file has been read
//
// Before hydration finishes, reads return null (same as an empty
// localStorage), and anything written is kept and saved together with what
// was on disk.
import * as FileSystem from 'expo-file-system/legacy';

const FILE = `${FileSystem.documentDirectory || ''}unis-device-store.json`;
const SAVE_DELAY_MS = 400;

const mem = new Map<string, string>();
const writtenBeforeReady = new Set<string>();
let ready = false;
let hydrating: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const readyListeners = new Set<() => void>();

function scheduleSave() {
  if (!FileSystem.documentDirectory) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const data = JSON.stringify(Object.fromEntries(mem));
    FileSystem.writeAsStringAsync(FILE, data).catch((err) => {
      console.warn('[deviceStore] could not save:', err?.message || err);
    });
  }, SAVE_DELAY_MS);
}

export function hydrateDeviceStore(): Promise<void> {
  if (ready) return Promise.resolve();
  if (hydrating) return hydrating;
  hydrating = (async () => {
    try {
      if (FileSystem.documentDirectory) {
        const info = await FileSystem.getInfoAsync(FILE);
        if (info.exists) {
          const raw = await FileSystem.readAsStringAsync(FILE);
          const parsed = JSON.parse(raw || '{}');
          if (parsed && typeof parsed === 'object') {
            Object.entries(parsed).forEach(([k, v]) => {
              // A value set before the file was read is newer: keep it.
              if (typeof v === 'string' && !writtenBeforeReady.has(k)) mem.set(k, v);
            });
          }
        }
      }
    } catch (err: any) {
      console.warn('[deviceStore] could not read saved values:', err?.message || err);
    } finally {
      ready = true;
      writtenBeforeReady.clear();
      readyListeners.forEach((fn) => {
        try { fn(); } catch (e) { console.warn('[deviceStore] ready listener failed', e); }
      });
      readyListeners.clear();
    }
  })();
  return hydrating;
}

export const isDeviceStoreReady = (): boolean => ready;

/** Runs fn once the saved values are loaded (right away if they already are). Returns an unsubscribe. */
export function onDeviceStoreReady(fn: () => void): () => void {
  if (ready) {
    fn();
    return () => {};
  }
  readyListeners.add(fn);
  return () => { readyListeners.delete(fn); };
}

export const deviceStore = {
  getItem(key: string): string | null {
    return mem.has(key) ? (mem.get(key) as string) : null;
  },
  setItem(key: string, value: string): void {
    mem.set(key, String(value));
    if (!ready) writtenBeforeReady.add(key);
    scheduleSave();
  },
  removeItem(key: string): void {
    mem.delete(key);
    if (!ready) writtenBeforeReady.add(key);
    scheduleSave();
  },
  /** Every key, for prefix sweeps (clearAllQueueState). */
  keys(): string[] {
    return [...mem.keys()];
  },
};

export default deviceStore;
