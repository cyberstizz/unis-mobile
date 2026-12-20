// src/utils/momentsPref.ts — mobile copy of web src/utils/momentsPref.js.
// The "Moments" setting on Now Playing (the ⋯ card's switch), remembered on
// this device. OFF until the listener switches it on: someone new to the
// player sees a calm screen, and people who want comments riding along the
// song turn it on in one tap.
//
// On: comment pins sit on the waveform, a comment rises under the cover when
// the song reaches it, and a comment written from Now Playing is stamped with
// the second it was written at.
import { deviceStore } from './deviceStore';

const PREF_KEY = 'unis_np_moments';

export function momentsOn(): boolean {
  return deviceStore.getItem(PREF_KEY) === 'on';
}

export function setMomentsOn(on: boolean): void {
  deviceStore.setItem(PREF_KEY, on ? 'on' : 'off');
}
