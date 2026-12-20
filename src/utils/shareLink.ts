// src/utils/shareLink.ts — mobile copy of web src/utils/shareLink.js.
//
// Share links: the clean public page address (https://unismusic.com/song/…),
// plus the sharer's own referral code when they're signed in, so anyone who
// joins from the link is credited to them. Link previews (cover card) come
// from the web app's netlify/edge-functions/link-preview.js.
import * as SecureStore from 'expo-secure-store';
import axiosInstance from '../services/axiosInstance';
import { WEB_ORIGIN } from '../config/links';

let codeCache: { userId: string | null; code: string | null; at: number } = { userId: null, code: null, at: 0 };

const userIdFromToken = async (): Promise<string | null> => {
  try {
    const token = await SecureStore.getItemAsync('token');
    if (!token) return null;
    return JSON.parse(atob(token.split('.')[1])).userId ?? null;
  } catch {
    return null;
  }
};

async function myCode(): Promise<string | null> {
  const userId = await userIdFromToken();
  if (!userId) return null;
  if (codeCache.userId === userId && codeCache.code && Date.now() - codeCache.at < 3600000) return codeCache.code;
  try {
    const res = await axiosInstance.get(`/v1/users/profile-summary/${userId}`);
    const code = res.data?.referralCode || null;
    codeCache = { userId, code, at: Date.now() };
    return code;
  } catch {
    return null;
  }
}

/** `https://unismusic.com/${kind}/${id}` with ?ref=YOURCODE when signed in. */
export async function shareUrl(kind: string, id: string): Promise<string> {
  const base = `${WEB_ORIGIN}/${kind}/${id}`;
  const code = await myCode();
  return code ? `${base}?ref=${encodeURIComponent(code)}` : base;
}

// Fetch the code ahead of time, so sharing doesn't wait on the network.
setTimeout(() => { myCode(); }, 4000);
