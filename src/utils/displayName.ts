// src/utils/displayName.ts — mobile copy of web src/utils/displayName.js.

/**
 * The name people see for an account: the artist name (spaces allowed,
 * "Midnight Avenue") when one is set, otherwise the username. The username
 * stays the @handle for logins, links and codes.
 */
export function nameOf(user: any, fallback = ''): string {
  if (!user || typeof user !== 'object') return fallback;
  const shown = typeof user.displayName === 'string' ? user.displayName.trim() : '';
  return shown || user.username || fallback;
}

/** The @handle line under an artist name, or '' when they'd read the same. */
export function handleUnder(user: any): string {
  if (!user?.username) return '';
  const shown = nameOf(user);
  return shown && shown !== user.username ? `@${user.username}` : '';
}

/** Artist name rules, matching the server: 2 to 40 characters. */
export const ARTIST_NAME_MAX = 40;

// Unicode letter/number classes, same as web. Built at runtime with a plain
// fallback so an engine without \p{…} support can't crash the app on import.
const makeRe = (src: string, flags: string, fallback: RegExp): RegExp => {
  try {
    return new RegExp(src, flags);
  } catch {
    return fallback;
  }
};
const ALLOWED = makeRe("^[\\p{L}\\p{M}\\p{N} .'’&\\-_$!]+$", 'u', /^[A-Za-z0-9À-ÿ .'’&\-_$!]+$/);
const HAS_LETTER_OR_NUMBER = makeRe('[\\p{L}\\p{N}]', 'u', /[A-Za-z0-9À-ÿ]/);

/** '' when fine (or blank, which means "use the username"), else the problem. */
export function artistNameProblem(raw: any): string {
  const name = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!name) return '';
  if (name.length < 2 || name.length > ARTIST_NAME_MAX) return 'Your artist name needs 2 to 40 characters.';
  if (!ALLOWED.test(name) || !HAS_LETTER_OR_NUMBER.test(name)) return "Artist names can use letters, numbers, spaces and . ' & - _ $ !";
  return '';
}
