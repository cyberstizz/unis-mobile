// src/utils/bottomBar.ts — what the bottom bar tells the rest of the app.
//
// Web's BottomBar sets --unis-bar-lift on <html> and classes on <body>; the
// app has neither, so this small store carries the same two facts:
//
//   • whether the bar is showing → useBottomBarLift() gives the space it takes
//     (its height plus the home-indicator area), so the mini player sits on
//     top of it and screens pad their content (components/Layout.tsx).
//   • whether a screen wants the bar out of the way → setChromeImmersive(true)
//     while a message thread is open (web: body.udm-immersive), false after.
//
// The bar also steps aside while the keyboard is up and while Now Playing is
// open; it works those out itself (components/BottomBar.tsx).
import { useSyncExternalStore } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** The bar's height above the home-indicator area (web: 62px). */
export const BOTTOM_BAR_HEIGHT = 62;

let shown = false;
let immersive = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => { subs.delete(fn); };
};

/** Called by BottomBar only. */
export function setBottomBarShown(value: boolean): void {
  if (shown === value) return;
  shown = value;
  emit();
}

/** A screen that needs the whole height (a message thread) hides the bar while open. */
export function setChromeImmersive(value: boolean): void {
  if (immersive === value) return;
  immersive = value;
  emit();
}

export const useBottomBarShown = (): boolean => useSyncExternalStore(subscribe, () => shown, () => shown);

export const useChromeImmersive = (): boolean => useSyncExternalStore(subscribe, () => immersive, () => immersive);

/** Space the bar covers at the bottom of the screen right now (0 while it's away). */
export function useBottomBarLift(): number {
  const insets = useSafeAreaInsets();
  return useBottomBarShown() ? BOTTOM_BAR_HEIGHT + insets.bottom : 0;
}
