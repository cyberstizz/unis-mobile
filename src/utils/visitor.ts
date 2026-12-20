// src/utils/visitor.ts — mobile copy of web src/utils/visitor.js.
//
// Visitors: people who joined Unis from outside an open area (the waitlist
// form). They can listen, like, make playlists, follow, comment and message.
// Voting and uploads wait until their own city opens; the server enforces
// both (VisitorService on the backend). Their profile shows their real city:
// "Dallas, TX · Visitor".
//
// The signed-in user (useAuth().user) and public profiles both carry:
//   visitor           true for a visitor
//   visitorCity       "Dallas" (or what they typed for "Other")
//   visitorStateCode  "TX"
//   visitorStateName  "Texas"
import { Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { WEB_ORIGIN } from '../config/links';

/** The one area open today; the visitor messages name it. */
export const OPEN_AREA_NAME = 'Harlem';

export const isVisitor = (user: any): boolean => Boolean(user && user.visitor);

/** "Dallas, TX", or null for someone who isn't a visitor. */
export const visitorPlace = (user: any): string | null => {
  if (!isVisitor(user)) return null;
  const city = (user.visitorCity || '').trim();
  const state = (user.visitorStateCode || '').trim();
  if (city && state) return `${city}, ${state}`;
  return city || state || null;
};

/** "Dallas" for sentences like "your vote opens the day Dallas does". */
export const visitorCity = (user: any): string => (user?.visitorCity || '').trim() || 'your city';

/** "Dallas, TX · Visitor", for profile chips. */
export const visitorChip = (user: any): string | null => {
  const place = visitorPlace(user);
  return place ? `${place} · Visitor` : null;
};

interface FeedbackLike {
  success?: (message: string) => unknown;
  error?: (message: string) => unknown;
  info?: (message: string) => unknown;
}

/**
 * Share a visitor's referral code through the phone's share sheet, or copy it
 * if sharing fails. Every outcome gets a toast (feedback from useFeedback).
 */
export async function shareVisitorCode(user: any, feedback?: FeedbackLike | null): Promise<void> {
  const code = user?.referralCode;
  if (!code) {
    feedback?.error?.('Your code isn’t ready yet. Try again in a moment.');
    return;
  }
  const city = visitorCity(user);
  const url = `${WEB_ORIGIN}/waitlist?ref=${encodeURIComponent(code)}`;
  const text = `I'm on Unis. Use my code ${code} to help open it in ${city}.`;
  try {
    const result = await Share.share({ title: 'Join me on Unis', message: `${text} ${url}`, url });
    if (result.action === Share.sharedAction) feedback?.success?.('Shared');
    return; // dismissed: they closed the share sheet, nothing to say
  } catch {
    // fall through to copying
  }
  try {
    await Clipboard.setStringAsync(`${text} ${url}`);
    feedback?.success?.(`Copied your code, ${code}`);
  } catch {
    feedback?.info?.(`Your code: ${code}`);
  }
}
