// src/hooks/useUnreadMessages.ts — mobile port of web src/hooks/useUnreadMessages.js.
// ─────────────────────────────────────────────────────────────
// One unread count for Messages, shared by the header's Messages button and
// the menu's Messages link.
//
//   count = unread chats + unseen release alerts (both live in Messages).
//   Message requests never add to it.
//
// The numbers are fetched once for the whole app, not once per component:
// the first component that asks starts the listeners, the last one to go
// stops them. They refresh when a chat is read or sent ('messages-updated'),
// when alerts change (ALERTS_CHANGED) and when the app comes back to the
// foreground.
// ─────────────────────────────────────────────────────────────
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, NativeEventSubscription } from 'react-native';
import axiosInstance from '../services/axiosInstance';
import { ALERTS_CHANGED } from '../utils/releaseAlerts';
import { onAppEvent } from '../utils/appEvents';

let chats = 0;
let alerts = 0;
let users = 0;
let active = false;
let offs: (() => void)[] = [];
let appStateSub: NativeEventSubscription | null = null;
const subscribers = new Set<() => void>();

const total = () => chats + alerts;
const emit = () => subscribers.forEach((fn) => fn());

async function loadChats() {
  try {
    const res = await axiosInstance.get('/v1/conversations/summary');
    if (!active) return;
    chats = Number(res.data?.unread) || 0;
    emit();
  } catch (err: any) {
    console.error('[Inbox] message count failed (badge hidden):', err?.message || err);
  }
}

async function loadAlerts() {
  try {
    const res = await axiosInstance.get('/v1/release-alerts/summary');
    if (!active) return;
    alerts = Number(res.data?.unseen) || 0;
    emit();
  } catch (err: any) {
    console.error('[Inbox] release alert count failed (not counted):', err?.message || err);
  }
}

const loadAll = () => { loadChats(); loadAlerts(); };

function start() {
  active = true;
  loadAll();
  offs = [onAppEvent('messages-updated', loadChats), onAppEvent(ALERTS_CHANGED, loadAlerts)];
  appStateSub = AppState.addEventListener('change', (state) => { if (state === 'active') loadAll(); });
}

function stop() {
  active = false;
  chats = 0;
  alerts = 0;
  offs.forEach((off) => off());
  offs = [];
  appStateSub?.remove();
  appStateSub = null;
  emit();
}

const subscribe = (fn: () => void) => {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
};

/** Unread Messages count for a signed-in member; always 0 otherwise. */
export default function useUnreadMessages(signedIn: boolean): number {
  useEffect(() => {
    if (!signedIn) return undefined;
    users += 1;
    if (users === 1) start();
    return () => {
      users -= 1;
      if (users === 0) stop();
    };
  }, [signedIn]);

  const count = useSyncExternalStore(subscribe, total, () => 0);
  return signedIn ? count : 0;
}
