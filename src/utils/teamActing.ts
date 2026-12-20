// src/utils/teamActing.ts — mobile copy of web src/utils/teamActing.js.
// Which artist's page a team member is working on.
//
// While set, every API request carries "X-Unis-Act-As: <artistId>" (added in
// services/axiosInstance.ts). The backend (TeamActAsFilter) only honours it on
// dashboard requests — uploads, edits, releases, stats — for accepted team
// members. Everything else (likes, votes, messages, payouts…) always runs as
// the member themself, so leaving it set while browsing is safe.
//
// Web keeps this per browser tab (sessionStorage). The app's equivalent is
// memory: it lasts until the app is closed and is cleared on logout
// (AuthContext calls setActing(null)), so it never carries over to another
// account.

export interface Acting {
  artistId: string;
  username?: string;
  photoUrl?: string | null;
  role?: 'MANAGER' | 'VIEWER';
  memberId?: string;
}

let current: Acting | null = null;
const listeners = new Set<(value: Acting | null) => void>();

/** { artistId, username, photoUrl, role: 'MANAGER'|'VIEWER', memberId } or null. */
export const getActing = (): Acting | null => current;

export const setActing = (value: Acting | null | undefined): void => {
  current = value && value.artistId ? value : null;
  listeners.forEach((fn) => fn(current));
};

export const subscribeActing = (fn: (value: Acting | null) => void): (() => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};
