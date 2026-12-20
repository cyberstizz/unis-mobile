// src/utils/releaseAlerts.ts — mobile copy of web src/utils/releaseAlerts.js.
// Release alerts: new music from artists you follow.
//
// The backend (ReleaseAlertController) keeps one alert per artist per day and
// works out who sees it from the follows table. This file is the app's one
// way in: reads, writes, the words, and a "changed" event so the header
// badge, the Messages row and Home all update together.
//
// Web fires window event 'unis:release-alerts-changed'; the app uses the
// appEvents bus with the same name minus the prefix:
//   onAppEvent(ALERTS_CHANGED, reload)
import axiosInstance from '../services/axiosInstance';
import { emitAppEvent } from './appEvents';

export const ALERTS_CHANGED = 'release-alerts-changed';

export const announceAlertsChanged = (): void => emitAppEvent(ALERTS_CHANGED);

const get = (url: string) => axiosInstance.get(url).then((r) => r.data);

export type AlertLevel = 'ALL' | 'MAJOR' | 'OFF';

export interface AlertItem {
  kind: 'RELEASE' | 'SONG' | string;
  releaseId?: string;
  songId?: string;
  releaseType?: string;
  songCount?: number;
  [k: string]: any;
}

/** { unseen, seenAt, inApp, email, preview: [item, item, item] } */
export const fetchAlertSummary = () => get('/v1/release-alerts/summary');

/** Newest first, the last 90 days. */
export const fetchAlerts = (): Promise<AlertItem[]> =>
  get('/v1/release-alerts').then((d) => (Array.isArray(d) ? d : []));

export const markAlertsSeen = (): Promise<void> =>
  axiosInstance.post('/v1/release-alerts/seen').then(() => announceAlertsChanged());

/** { inApp, email } */
export const fetchAlertSettings = () => get('/v1/release-alerts/settings');

export const saveAlertSettings = (patch: { inApp?: boolean; email?: boolean }) =>
  axiosInstance.put('/v1/release-alerts/settings', patch).then((r) => {
    announceAlertsChanged();
    return r.data;
  });

/** { following, level } for one artist. */
export const fetchFollowLevel = (artistId: string) => get(`/v1/release-alerts/follow/${artistId}`);

export const saveFollowLevel = (artistId: string, level: AlertLevel) =>
  axiosInstance.put(`/v1/release-alerts/follow/${artistId}`, { level }).then((r) => {
    announceAlertsChanged();
    return r.data;
  });

/** Followed artists with their bell: [{ artistId, name, photoUrl, level }] */
export const fetchFollowedArtists = (): Promise<any[]> =>
  get('/v1/release-alerts/follows').then((d) => (Array.isArray(d) ? d : []));

/** The artist's latest alert (dashboard), or null. */
export const fetchReach = () => get('/v1/release-alerts/reach').then((d) => d || null);

// ── Words ────────────────────────────────────────────────────────────────────

export const ALERT_LEVELS: { key: AlertLevel; label: string; sub: string }[] = [
  { key: 'ALL', label: 'Every release', sub: 'Singles, EPs, mixtapes and albums' },
  { key: 'MAJOR', label: 'Big releases only', sub: 'Albums, EPs and mixtapes' },
  { key: 'OFF', label: 'Off', sub: 'Stay following, no alerts' },
];

export const levelLabel = (key?: string | null): string =>
  (ALERT_LEVELS.find((l) => l.key === key) || ALERT_LEVELS[0]).label;

const RELEASE_WORD: Record<string, string> = { ALBUM: 'an album', EP: 'an EP', MIXTAPE: 'a mixtape', SINGLE: 'a single' };

/** "dropped an EP", "dropped a new song", "dropped an album and 2 new songs". Same words as the email. */
export const alertVerb = (item?: AlertItem | null): string => {
  if (!item) return '';
  const n = Number(item.songCount || 0);
  if (item.kind === 'RELEASE') {
    const what = RELEASE_WORD[item.releaseType || ''] || 'a single';
    if (n === 1) return `dropped ${what} and a new song`;
    if (n > 1) return `dropped ${what} and ${n} new songs`;
    return `dropped ${what}`;
  }
  return n > 1 ? `dropped ${n} new songs` : 'dropped a new song';
};

/**
 * Where an alert goes. Web returns a path; the app needs a screen:
 *   navigation.navigate('Home', { screen: target.screen, params: target.params })
 */
export const alertTarget = (item?: AlertItem | null): { screen: 'Release' | 'Song'; params: Record<string, string | undefined> } =>
  item?.kind === 'RELEASE'
    ? { screen: 'Release', params: { releaseId: item.releaseId } }
    : { screen: 'Song', params: { songId: item?.songId } };

const DAY = 24 * 60 * 60 * 1000;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "Today", "Yesterday", "Mon", "Nov 18". */
export const alertWhen = (iso: string, now: Date = new Date()): string => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const days = Math.round((startOfDay(now) - startOfDay(new Date(t))) / DAY);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return new Date(t).toLocaleDateString('en-US', { weekday: 'short' });
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/** "This week" / "Earlier" sections for the list. */
export const alertGroup = (iso: string, now: Date = new Date()): 'This week' | 'Earlier' => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 'Earlier';
  return startOfDay(now) - startOfDay(new Date(t)) < 7 * DAY ? 'This week' : 'Earlier';
};

/** "Nia Brooks and 1 other dropped music" for the Messages row (names from the summary). */
export const alertRowLine = (namesIn?: (string | null | undefined)[] | null): string => {
  const names = (namesIn || []).filter(Boolean) as string[];
  if (names.length === 0) return 'From artists you follow';
  const others = names.length - 1;
  const who = others === 0 ? names[0] : `${names[0]} and ${others} other${others === 1 ? '' : 's'}`;
  return `${who} dropped music`;
};
