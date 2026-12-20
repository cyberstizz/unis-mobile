// src/utils/statsFormat.ts — mobile copy of web src/utils/statsFormat.js.
// Words and numbers for Your stats (StatsScreen) and Rewind (RewindScreen).
// (Web also keeps the themed logo files here; on the phone the share card
// draws components/UnisWordmark, which follows the theme by itself.)

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-11-05' → Date at local midnight (no time-zone shift). */
const day = (iso: string) => {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

export const shortDate = (iso: string): string => {
  const d = day(iso);
  return `${SHORT[d.getMonth()]} ${d.getDate()}`;
};

/** 'Nov 5 – Dec 2' or 'Jan 1 – Dec 2, 2027' */
export const rangeLabel = (from?: string | null, to?: string | null, withYear = false): string => {
  if (!from || !to) return '';
  const label = `${shortDate(from)} – ${shortDate(to)}`;
  return withYear ? `${label}, ${day(to).getFullYear()}` : label;
};

/** 51,600 s → '14 h 20 m'; 2,700 s → '45 min' */
export const durationLabel = (secs: any): string => {
  const s = Math.max(0, Math.round(Number(secs) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h >= 100) return `${h.toLocaleString()} h`;
  if (h > 0) return m ? `${h} h ${m} m` : `${h} h`;
  return `${Math.max(1, m)} min`;
};

/** Average per day, in words: 'about 31 min a day' */
export const perDayLabel = (secs: any, days: any): string => {
  if (!secs || !days) return '';
  const mins = Math.round(secs / 60 / days);
  if (mins < 1) return 'under a minute a day';
  if (mins >= 120) return `about ${(mins / 60).toFixed(1).replace('.0', '')} h a day`;
  return `about ${mins} min a day`;
};

export const count = (n: any): string => Number(n || 0).toLocaleString();
export const plural = (n: any, one: string, many: string): string => `${count(n)} ${Number(n) === 1 ? one : many}`;
