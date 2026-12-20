// src/utils/lyricLinePref.ts — mobile copy of web src/utils/lyricLinePref.js.
// The "Lyrics under the cover" setting on Now Playing (the ⋯ menu switch),
// remembered on this device. On unless switched off.
import { deviceStore } from './deviceStore';

const PREF_KEY = 'unis_np_lyric_line';

export function lyricLineOn(): boolean {
  return deviceStore.getItem(PREF_KEY) !== 'off';
}

export function setLyricLineOn(on: boolean): void {
  deviceStore.setItem(PREF_KEY, on ? 'on' : 'off');
}
