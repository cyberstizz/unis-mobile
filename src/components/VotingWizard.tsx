// src/components/VotingWizard.tsx
// ─────────────────────────────────────────────────────────────
// Mobile port of web src/votingWizard.jsx (Dec 2026 vote sheet: Scout,
// Sketch, Ship; Master Craftsmanship pass Dec 16 2026).
//
// One sheet: the nominee's cover runs across the top and fades into its own
// colours (the "poster", read with useArtworkPalette like the song page and
// the player), then the race, every place the vote counts, what each side
// gets, and one button you press and hold for a second. Then a full-screen
// "your vote is in" in the same colours, with when the results come in.
//
// Colour rule: the art's colours where the art is; everywhere else the user's
// theme colour, never a plain grey.
//
// Opened from the Vote tab (filters.fromBallot) the race is the one on
// screen. Opened anywhere else (song page, artist page, the player) the six
// races show as a grid, with the ones you've already used marked "Voted".
//
// Before anything is sent, problems get their own sheet, still under the
// nominee's poster: signed out, phone not verified, a nominee outside every
// race the voter is part of (refused: you vote where you live), or a race
// that couldn't load. Visitors get the visitor lock sheet instead.
//
// Same rules as web:
//   • ONE VOTE, COUNTED UP THE CHAIN (nominee breadcrumb ∩
//     /v1/vote/eligible-jurisdictions, most local first).
//   • Every ID is resolved up front; a doomed request is never sent.
//   • Can't close mid-submit (the result would be hidden).
//   • Artwork: every candidate URL is tried in order, then the placeholder.
// ─────────────────────────────────────────────────────────────
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';
import axiosInstance from '../services/axiosInstance';
import { useAuth } from '../context/AuthContext';
import { useReward, formatScore } from '../context/RewardContext';
import { useFeedback } from '../context/FeedbackContext';
import { GENRE_IDS, GENRE_NAMES, JURISDICTION_IDS, INTERVAL_IDS } from '../utils/IdMappings';
import { VOTE_POINTS, INTERVAL_WEIGHTS } from '../data/helpFigures';
import { buildUrl } from '../utils/buildUrl';
import { PERIODS, periodOf, normalizeBallot, type Ballot } from '../utils/ballot';
import { normalizeBoard } from '../utils/standings';
import { shareUrl } from '../utils/shareLink';
import { nameOf } from '../utils/displayName';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import useArtworkPalette from '../hooks/useArtworkPalette';
import HoldToVote from './HoldToVote';
import PhoneVerificationModal from './PhoneVerificationModal';
import VisitorLockSheet from './VisitorLockSheet';
import VoteCard from './VoteCard';
import { SERIF } from './ui/kit';
import type { Nominee, VoteResult, VotingWizardProps } from '../types/voting';

const FALLBACK_ART = require('../../assets/theQuiet.jpg');
const FALLBACK_KEY = '__fallback__';

// ── Artwork ─────────────────────────────────────────────────
const ARTWORK_KEYS = ['imageUrl', 'artworkUrl', 'photoUrl', 'artwork', 'image', 'coverUrl', 'cover', 'thumbnailUrl', 'pictureUrl'];
function toImageSrc(raw: any): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (/^(data:|file:|content:|asset:)/i.test(value)) return value;
  try { return buildUrl(value) || null; } catch { return value; }
}
function collectArtwork(obj: any, out: string[]) {
  if (!obj || typeof obj !== 'object') return;
  for (const k of ARTWORK_KEYS) {
    const src = toImageSrc(obj[k]);
    if (src && !out.includes(src)) out.push(src);
  }
}
function artworkCandidatesFor(n: any): string[] {
  const out: string[] = [];
  if (!n) return out;
  collectArtwork(n, out);
  collectArtwork(n.song || n.track || n.artistProfile || n.user, out);
  return out;
}

// ── Intervals ───────────────────────────────────────────────
const INTERVAL_ALIASES: Record<string, string> = {
  day: 'daily', week: 'weekly', month: 'monthly', quarter: 'quarterly', 'semi-annual': 'midterm', year: 'annual', yearly: 'annual',
};
function normalizeInterval(value: any): string {
  const k = String(value || '').toLowerCase();
  const key = INTERVAL_ALIASES[k] || k;
  return INTERVAL_IDS[key] ? key : 'daily';
}
const INTERVAL_NOUN: Record<string, string> = { daily: 'day', weekly: 'week', monthly: 'month', quarterly: 'quarter', midterm: 'half-year', annual: 'year' };

function nomineeHomeJurisdictionId(n: any): string | null {
  if (!n) return null;
  if (n.jurisdictionId) return n.jurisdictionId;
  if (n.jurisdiction && typeof n.jurisdiction === 'object' && n.jurisdiction.jurisdictionId) return n.jurisdiction.jurisdictionId;
  if (typeof n.jurisdiction === 'string') {
    const slug = n.jurisdiction.toLowerCase().trim().replace(/\s+/g, '-');
    return JURISDICTION_IDS[slug] || null;
  }
  return null;
}
const formatText = (str: any) => (str ? String(str).replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '');

// When a race's results come in, in words.
const RESULTS_FALLBACK: Record<string, string> = { daily: 'tonight at midnight', weekly: 'Sunday at midnight' };
function closeLabel(intervalKey: string) {
  return RESULTS_FALLBACK[intervalKey] || `when the ${INTERVAL_NOUN[intervalKey] || 'period'} ends`;
}
const joinPlaces = (names: string[]) => {
  const list = names.filter(Boolean);
  if (list.length <= 1) return list[0] || '';
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
};

const ICON_PATHS: Record<string, string> = {
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  guest: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  area: 'M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21zM12 7v4M12 13.5h.01',
  load: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4',
  duplicate: 'M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  error: 'M12 8v5M12 16.5h.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
};

const EMPTY_EXTRAS = { genreId: null as string | null, artwork: null as string | null, pending: false };
type Status = 'loading' | 'ready' | 'unresolved' | 'none';
type Issue = { kind: string; title: string; body: string; actionLabel: string; onAction: () => void; secondaryLabel?: string; onSecondary?: () => void };

const VotingWizard: React.FC<VotingWizardProps> = ({ visible, onClose, onVoteSuccess, nominee, userId, filters }) => {
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const { height: screenH, width: screenW } = useWindowDimensions();
  const { user, isGuest, refreshUser, logout } = useAuth() as any;
  const { setScoreTotal, displayedScore } = useReward();
  const feedback = useFeedback();

  const [currentFilters, setCurrentFilters] = useState({ selectedGenre: 'rap', selectedType: 'artist', selectedInterval: 'daily' });
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [jurisdictionOptions, setJurisdictionOptions] = useState<{ jurisdictionId: string; name: string }[]>([]);
  const [jurisdictionStatus, setJurisdictionStatus] = useState<Status>('loading');
  const [reloadKey, setReloadKey] = useState(0);
  const [nomineeExtras, setNomineeExtras] = useState(EMPTY_EXTRAS);
  const [voteResult, setVoteResult] = useState<VoteResult>({ status: 'idle', message: '' });
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [armed, setArmed] = useState(false);
  const [ballot, setBallot] = useState<Ballot | null>(null);
  const [standing, setStanding] = useState<{ rank: number; place: string } | null>(null);
  const [artworkSrc, setArtworkSrc] = useState<string | null>(null);
  const palette = useArtworkPalette(artworkSrc && artworkSrc !== FALLBACK_KEY ? artworkSrc : null);
  const cardRef = useRef<View>(null);
  const slide = useRef(new Animated.Value(0)).current;

  const prevShowRef = useRef(false);
  const latestRef = useRef({ nominee, filters });
  latestRef.current = { nominee, filters };
  const selectedNominee: Nominee | null = nominee;
  const nomineeName = (selectedNominee?.name || '').trim();
  const fromBallot = Boolean((filters as any)?.fromBallot);

  // Reset only on the open transition.
  useEffect(() => {
    if (visible && !prevShowRef.current) {
      const { nominee: n, filters: f } = latestRef.current;
      setVoteResult({ status: 'idle', message: '' });
      setSharing(false);
      setSubmitting(false);
      submittingRef.current = false;
      setShowPhoneModal(false);
      setArtworkSrc(null);
      setBallot(null);
      setStanding(null);
      setJurisdictionOptions([]);
      setJurisdictionStatus('loading');
      setCurrentFilters({
        selectedGenre: n?.genreKey || f?.selectedGenre || 'rap',
        selectedType: n?.type || f?.selectedType || 'artist',
        selectedInterval: normalizeInterval(f?.selectedInterval),
      });
      slide.setValue(0);
      Animated.timing(slide, { toValue: 1, duration: 280, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }).start();
    }
    prevShowRef.current = visible;
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nominee context + where the vote counts.
  useEffect(() => {
    if (!visible || !nominee) return undefined;
    let cancelled = false;
    (async () => {
      setJurisdictionStatus('loading');
      let homeId = nomineeHomeJurisdictionId(nominee);
      const hasArtwork = artworkCandidatesFor(nominee).length > 0;
      const canFetch = Boolean(nominee.id) && (nominee.type === 'artist' || nominee.type === 'song');
      const needDetails = canFetch && (!homeId || !nominee.genreId || !hasArtwork);
      setNomineeExtras({ ...EMPTY_EXTRAS, pending: needDetails });
      if (needDetails) {
        try {
          const url = nominee.type === 'artist' ? `/v1/users/profile/${nominee.id}` : `/v1/media/song/${nominee.id}`;
          const res = await axiosInstance.get(url);
          if (cancelled) return;
          const d = res?.data || {};
          homeId = homeId || d.jurisdiction?.jurisdictionId || null;
          setNomineeExtras({ genreId: d.genre?.genreId || null, artwork: toImageSrc(nominee.type === 'artist' ? d.photoUrl : d.artworkUrl), pending: false });
        } catch (err) {
          if (cancelled) return;
          console.error('[VotingWizard] Could not load nominee details:', { nomineeId: nominee.id, err });
          setNomineeExtras(EMPTY_EXTRAS);
        }
      }
      if (!homeId) {
        console.error('[VotingWizard] Nominee jurisdiction unresolved — refusing to guess.', { nomineeId: nominee.id, type: nominee.type });
        setJurisdictionOptions([]);
        setJurisdictionStatus('unresolved');
        return;
      }
      const [crumbRes, eligibleRes] = await Promise.allSettled([
        axiosInstance.get(`/v1/jurisdictions/${homeId}/breadcrumb`),
        axiosInstance.get('/v1/vote/eligible-jurisdictions'),
      ]);
      if (cancelled) return;
      if (crumbRes.status !== 'fulfilled') {
        console.error('[VotingWizard] Failed to load nominee jurisdiction chain:', crumbRes.reason);
        setJurisdictionOptions([]);
        setJurisdictionStatus('unresolved');
        return;
      }
      const chain = (Array.isArray(crumbRes.value?.data) ? crumbRes.value.data : [])
        .filter((j: any) => j && j.jurisdictionId && j.votingEnabled !== false)
        .map((j: any) => ({ jurisdictionId: j.jurisdictionId, name: j.name }))
        .reverse();
      let options = chain;
      if (eligibleRes.status === 'fulfilled' && Array.isArray(eligibleRes.value?.data)) {
        const eligible = new Set(eligibleRes.value.data.map((j: any) => j?.jurisdictionId).filter(Boolean));
        options = chain.filter((o: any) => eligible.has(o.jurisdictionId));
      } else {
        console.warn('[VotingWizard] Could not load your eligible jurisdictions; server will validate.', (eligibleRes as any).reason);
      }
      if (options.length === 0) {
        setJurisdictionOptions([]);
        setJurisdictionStatus(chain.length > 0 ? 'none' : 'unresolved');
        return;
      }
      setJurisdictionOptions(options);
      setJurisdictionStatus('ready');
    })();
    return () => { cancelled = true; };
  }, [visible, nominee?.id, nominee?.type, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Your ballot (outside the Vote tab), so used races show "Voted" up front.
  useEffect(() => {
    if (!visible || fromBallot || !user || isGuest) return undefined;
    let cancelled = false;
    axiosInstance.get('/v1/vote/ballot')
      .then((res) => { if (!cancelled) setBallot(normalizeBallot(res.data)); })
      .catch((err) => {
        console.warn('[VotingWizard] ballot unavailable (no "Voted" marks):', err?.response?.status, err?.message);
        if (!cancelled) setBallot(null);
      });
    return () => { cancelled = true; };
  }, [visible, fromBallot, user, isGuest]);

  // Artwork: try each candidate until one loads.
  const artCandidates = useMemo(() => {
    const list = artworkCandidatesFor(selectedNominee);
    if (nomineeExtras.artwork && !list.includes(nomineeExtras.artwork)) list.push(nomineeExtras.artwork);
    if (!nomineeExtras.pending) list.push(FALLBACK_KEY);
    return list;
  }, [selectedNominee, nomineeExtras.artwork, nomineeExtras.pending]);
  const artKey = JSON.stringify(artCandidates);
  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    const list: string[] = JSON.parse(artKey);
    (async () => {
      for (const src of list) {
        if (!active) return;
        if (src === FALLBACK_KEY) { setArtworkSrc(FALLBACK_KEY); return; }
        try {
          const ok = await Image.prefetch(src);
          if (ok && active) { setArtworkSrc(src); return; }
        } catch {
          console.warn('[VotingWizard] Artwork failed to load, trying next source:', src);
        }
      }
      if (active) setArtworkSrc(null);
    })();
    return () => { active = false; };
  }, [visible, artKey]);

  const handleClose = () => { if (submittingRef.current) return; onClose?.(); };

  // ── Derived ───────────────────────────────────────────────
  const resolvedGenreId =
    selectedNominee?.genreId || nomineeExtras.genreId || GENRE_IDS[currentFilters.selectedGenre]
    || GENRE_IDS[String(currentFilters.selectedGenre || '').toLowerCase()] || null;
  const genreLabel = formatText(GENRE_NAMES[resolvedGenreId || ''] || currentFilters.selectedGenre);
  const voteType = currentFilters.selectedType;
  const isSongVote = voteType === 'song';
  const typeWord = formatText(voteType);
  const intervalKey = currentFilters.selectedInterval;
  const period = periodOf(intervalKey);
  const intervalNoun = INTERVAL_NOUN[intervalKey] || formatText(intervalKey);
  const category = `${typeWord} of the ${period.race}`;
  const weight = (INTERVAL_WEIGHTS as any[]).find((w) => w.key === intervalKey)?.weight || null;
  const chainNames = jurisdictionOptions.map((o) => o.name);
  const raceJurisdiction = jurisdictionOptions[0] || null;
  const pickArtist: string | null = isSongVote
    ? (selectedNominee?.artistName || nameOf(selectedNominee?.artist) || (typeof selectedNominee?.artist === 'string' ? selectedNominee.artist : null))
    : null;

  const nomineeLine = (() => {
    const pts = Number(selectedNominee?.points);
    const j: any = selectedNominee?.jurisdiction;
    const place = j && typeof j === 'string' ? j : j?.name || '';
    const bits: string[] = [];
    if (isSongVote && pickArtist) bits.push(`by ${pickArtist}`);
    if (selectedNominee?.rank && pts > 0) bits.push(`#${selectedNominee.rank}${place ? ` in ${place}` : ''} · ${pts.toLocaleString('en-US')} pts`);
    else if (place) bits.push(place);
    return bits.join(' · ');
  })();

  const usedRace = (key: string) => {
    const votes = ballot?.[key]?.votes || [];
    return votes.some((v: any) => v.targetType === voteType && (!v.genreId || !resolvedGenreId || v.genreId === resolvedGenreId));
  };
  const usedHere = !fromBallot && usedRace(intervalKey);

  let issue: Issue | null = null;
  if (isGuest) {
    issue = {
      kind: 'guest',
      title: `Sign in to vote for ${nomineeName || 'this nominee'}`,
      body: 'Votes decide who wins in Harlem. Join free with an invite code, or sign in.',
      actionLabel: 'Sign in or join',
      onAction: () => { onClose?.(); logout?.(); },
    };
  } else if (user && !user.phoneVerified) {
    issue = {
      kind: 'phone',
      title: 'Verify your phone to vote',
      body: 'One person, one vote. A quick text code keeps races fair, and it takes about a minute. Your pick stays saved.',
      actionLabel: 'Verify my phone',
      onAction: () => setShowPhoneModal(true),
    };
  } else if (jurisdictionStatus === 'unresolved') {
    issue = {
      kind: 'load',
      title: 'Couldn’t load this race',
      body: `We couldn’t confirm where ${nomineeName || 'this nominee'} can be voted on, so we won’t guess. Check your connection and try again.`,
      actionLabel: 'Try again',
      onAction: () => setReloadKey((k) => k + 1),
    };
  } else if (jurisdictionStatus === 'none') {
    issue = {
      kind: 'area',
      title: 'You can’t vote in this race',
      body: `You vote in your own neighborhood’s races. ${nomineeName || 'This nominee'} isn’t in any race you’re part of.`,
      actionLabel: 'See races near you',
      onAction: () => { onClose?.(); openScreen('Vote'); },
    };
  }

  const canVote = !issue && !usedHere && Boolean(user) && jurisdictionStatus === 'ready' && Boolean(resolvedGenreId) && Boolean(INTERVAL_IDS[intervalKey]);

  // ── Submit ────────────────────────────────────────────────
  const castVote = async () => {
    if (submittingRef.current || !selectedNominee) return;
    setVoteResult({ status: 'idle', message: '' });
    if (!user?.phoneVerified) {
      setVoteResult({ status: 'ineligible', message: isGuest ? 'Sign in to vote' : 'Verify your phone to vote', details: isGuest ? 'Sign in to vote.' : 'Verify your phone number to vote.' });
      return;
    }
    const genreId = resolvedGenreId;
    const jurisdictionId = raceJurisdiction?.jurisdictionId || null;
    const intervalId = INTERVAL_IDS[intervalKey];
    const missing = (!genreId && 'genre') || (!jurisdictionId && 'jurisdiction') || (!intervalId && 'interval');
    if (missing) {
      console.error(`[VotingWizard] Vote blocked — unresolved ${missing}:`, { genreId, jurisdictionId, intervalId, nomineeId: selectedNominee.id });
      setVoteResult({ status: 'error', message: 'Your vote wasn’t sent', details: `We couldn't identify this vote's ${missing}. Close this and try again — if it keeps happening, contact support.` });
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await axiosInstance.post('/v1/vote/submit', { userId, targetType: voteType, targetId: selectedNominee.id, genreId, jurisdictionId, intervalId });
      const rawBefore = displayedScore ?? user?.score ?? user?.totalScore ?? user?.points ?? null;
      let scoreBefore: number | null = null;
      let scoreAfter: number | null = null;
      if (rawBefore != null && Number.isFinite(Number(rawBefore))) {
        scoreBefore = Number(rawBefore);
        scoreAfter = scoreBefore + VOTE_POINTS;
        setScoreTotal(scoreAfter);
      }
      setVoteResult({ status: 'success', message: 'Vote recorded', points: VOTE_POINTS, scoreBefore, scoreAfter });
      const params = new URLSearchParams({ type: voteType, jurisdictionId: jurisdictionId as string, intervalId, limit: '50', offset: '0', genreId: genreId as string });
      axiosInstance.get(`/v1/awards/standings?${params.toString()}`)
        .then((res) => {
          const me = normalizeBoard(res.data).entries.find((e: any) => e.id === selectedNominee.id);
          if (me?.rank) setStanding({ rank: me.rank, place: raceJurisdiction?.name || '' });
        })
        .catch((err) => console.warn('[VotingWizard] standing after vote unavailable:', err?.message));
    } catch (err: any) {
      const resp = err?.response;
      const status = resp?.status;
      const data = resp?.data;
      const serverMsg = (data && typeof data === 'object' && (data.message || data.error)) || (typeof data === 'string' && data.trim() ? data.trim() : '');
      console.error('Vote submission failed:', { status, serverMsg });
      if (!resp) {
        setVoteResult({ status: 'network', message: 'Couldn’t reach Unis', details: 'Check your connection and try again. Your vote was not counted.' });
      } else if (status === 409) {
        setVoteResult({ status: 'duplicate', message: 'You already voted in this race', details: serverMsg || `It's one ${voteType} vote per genre for ${intervalNoun === 'day' ? 'today' : `this ${intervalNoun}`}, and votes can't be changed.` });
      } else if (status === 403) {
        setVoteResult({ status: 'ineligible', message: 'This vote wasn’t accepted', details: serverMsg || 'You are not eligible to cast this vote.' });
      } else if (status >= 400 && status < 500) {
        setVoteResult({ status: 'error', message: 'This vote wasn’t accepted', details: serverMsg || `The server turned this vote down (code ${status}). Close this and try again.` });
      } else {
        setVoteResult({ status: 'error', message: 'Your vote wasn’t sent', details: serverMsg ? `${serverMsg} — your vote was not counted.` : `Something went wrong on our end (code ${status}). Your vote was not counted — please try again.` });
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // ── Share (story image + link with the voter's referral code) ──
  const shareMyPick = async () => {
    if (sharing || !selectedNominee) return;
    setSharing(true);
    const place = raceJurisdiction?.name || '';
    let link = '';
    try { link = await shareUrl(isSongVote ? 'song' : 'artist', selectedNominee.id); } catch { /* link left out */ }
    const text = `I voted for ${nomineeName}${pickArtist ? ` by ${pickArtist}` : ''} for ${category}${place ? ` in ${place}` : ''} on Unis. Cast yours:`;
    try {
      let uri: string | null = null;
      try {
        uri = await captureRef(cardRef, { format: 'png', quality: 1, width: 1080, height: 1920 } as any);
      } catch (err: any) {
        console.error('[VotingWizard] share image failed, sharing the link instead:', err?.message);
      }
      if (uri && (await Sharing.isAvailableAsync())) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: `My vote for ${category}`, UTI: 'public.png' });
        if (link) await Share.share({ message: `${text} ${link}` });
      } else {
        await Share.share({ message: link ? `${text} ${link}` : text, title: `My vote for ${category}` });
      }
    } catch (err: any) {
      console.error('[VotingWizard] share failed:', err?.message);
      feedback.error("Couldn't open sharing. Try again.");
    } finally {
      setSharing(false);
    }
  };

  // ── Pieces ────────────────────────────────────────────────
  const artSource = artworkSrc === FALLBACK_KEY ? FALLBACK_ART : artworkSrc ? { uri: artworkSrc } : null;
  const glow = palette.ready ? palette.glow : t.primary;
  const deep = palette.ready ? palette.deep : mix(t.primary, '#07090f', 0.78);
  const accent = palette.ready ? mix(palette.glow, '#ffffff', 0.35) : mix(t.primary, '#ffffff', 0.45);

  const poster = (compact = false) => {
    const h = compact ? Math.min(220, screenW * 0.55) : Math.min(380, screenW * 0.95);
    return (
      <View style={{ height: h }}>
        {artSource && <Image source={artSource} style={[StyleSheet.absoluteFill, !isSongVote && { top: 0 }]} resizeMode="cover" />}
        <LinearGradient colors={['rgba(0,0,0,0.25)', 'transparent', rgba(deep, 0.75), deep]} locations={[0, 0.3, 0.72, 1]} style={StyleSheet.absoluteFill} />
        <View style={styles.grabber} />
        <Pressable onPress={handleClose} disabled={submitting} style={styles.close} accessibilityLabel="Close" hitSlop={8}>
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none"><Path d="M6 6l12 12M18 6L6 18" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" /></Svg>
        </Pressable>
        <View style={styles.posterWords}>
          <Text style={styles.race}>
            {typeWord} <Text style={[styles.raceEm, { color: accent }]}>of the {period.race}</Text>
            {!!genreLabel && <Text style={styles.raceGenre}> · {genreLabel}</Text>}
          </Text>
          <Text style={[styles.name, nomineeName.length > 16 && { fontSize: 36, lineHeight: 40 }]} numberOfLines={2}>{nomineeName}</Text>
          {!!nomineeLine && <Text style={styles.line} numberOfLines={1}>{nomineeLine}</Text>}
        </View>
      </View>
    );
  };

  const iconTile = (kind: string) => (
    <View style={[styles.iconTile, { backgroundColor: rgba(glow, 0.25) }]}>
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none"><Path d={ICON_PATHS[kind] || ICON_PATHS.error} stroke="#fff" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" /></Svg>
    </View>
  );

  const renderProblem = ({ kind, title, body, primary, secondary }: { kind: string; title: string; body: string; primary: { label: string; onPress: () => void }; secondary?: { label: string; onPress: () => void } | null }) => (
    <>
      {poster(true)}
      <View style={styles.body} accessibilityLiveRegion="polite">
        <View style={styles.problemHead}>{iconTile(kind)}<Text style={styles.problemTitle}>{title}</Text></View>
        <Text style={styles.problemBody}>{body}</Text>
        <Pressable onPress={primary.onPress} style={[styles.btn, { backgroundColor: t.primary }]}><Text style={styles.btnText}>{primary.label}</Text></Pressable>
        {secondary && <Pressable onPress={secondary.onPress} style={styles.textBtn}><Text style={styles.textBtnText}>{secondary.label}</Text></Pressable>}
      </View>
    </>
  );

  const renderIssue = (i: Issue) => renderProblem({
    kind: i.kind, title: i.title, body: i.body,
    primary: { label: i.actionLabel, onPress: i.onAction },
    secondary: { label: i.secondaryLabel || 'Not now', onPress: i.onSecondary || handleClose },
  });

  const renderError = () => {
    const { status, message, details } = voteResult;
    const retry = status === 'network' || status === 'error';
    return renderProblem({
      kind: status === 'duplicate' ? 'duplicate' : 'error',
      title: message,
      body: details || '',
      primary: retry ? { label: 'Try again', onPress: () => setVoteResult({ status: 'idle', message: '' }) } : { label: 'Close', onPress: handleClose },
      secondary: retry ? { label: 'Not now', onPress: handleClose } : null,
    });
  };

  const holdHint = jurisdictionStatus === 'loading' ? 'Checking where your vote counts…'
    : usedHere ? 'Pick a race you haven’t used yet'
      : armed ? 'Tap again to confirm' : 'Press and hold for one second';

  const renderMain = () => (
    <>
      {poster(false)}
      <View style={styles.body}>
        {!fromBallot && (
          <View style={styles.periods} accessibilityLabel="Which race">
            {PERIODS.map((p) => {
              const selected = p.key === intervalKey;
              const used = usedRace(p.key);
              return (
                <Pressable
                  key={p.key}
                  onPress={() => setCurrentFilters((f) => ({ ...f, selectedInterval: p.key }))}
                  disabled={submitting}
                  style={[styles.period, selected && { backgroundColor: rgba(glow, 0.35), borderColor: accent }, used && !selected && { opacity: 0.6 }]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={used ? `${p.chip}: you already voted` : p.chip}
                >
                  <Text style={styles.periodName}>{p.chip}</Text>
                  {used && <Text style={[styles.periodMark, { color: accent }]}>Voted</Text>}
                </Pressable>
              );
            })}
          </View>
        )}

        <Text style={styles.label}>Your vote counts in</Text>
        {jurisdictionStatus === 'loading' ? (
          <View style={styles.chain} accessibilityLabel="Loading where your vote counts">
            {[0, 1, 2].map((i) => <View key={i} style={[styles.sk, { width: 80 + i * 20 }]} />)}
          </View>
        ) : (
          <View style={styles.chain}>
            {chainNames.map((n, i) => (
              <View key={n} style={styles.stop}>
                <View style={[styles.dot, { backgroundColor: i === 0 ? accent : rgba(accent, 0.5) }]} />
                <Text style={styles.stopName}>{n}</Text>
              </View>
            ))}
          </View>
        )}

        <View style={styles.facts}>
          <View style={styles.fact}>
            <Text style={styles.factLabel} numberOfLines={1}>{nomineeName || 'They'} gets</Text>
            <Text style={styles.factValue}>{weight ? `+${weight}` : '+1 vote'}</Text>
            <Text style={styles.factSub}>toward {category}</Text>
          </View>
          <View style={styles.fact}>
            <Text style={styles.factLabel}>You get</Text>
            <Text style={styles.factValue}>+{VOTE_POINTS}</Text>
            <Text style={styles.factSub}>points for you</Text>
          </View>
        </View>

        <Text style={[styles.fine, usedHere && { color: accent }]}>
          {usedHere
            ? `You already used your ${voteType} vote for ${period.noun}. Pick another race above.`
            : `This is your one ${voteType} vote for ${period.noun}. It can’t be changed once it’s in.`}
        </Text>

        <HoldToVote label="Hold to vote" name={nomineeName} onConfirm={castVote} disabled={!canVote} busy={submitting} onArmedChange={setArmed} color={palette.ready ? palette.glow : t.primary} />
        <Text style={styles.hint}>{holdHint}</Text>
        <Pressable onPress={handleClose} disabled={submitting} style={styles.textBtn}><Text style={styles.textBtnText}>Not now</Text></Pressable>
      </View>
    </>
  );

  const renderDone = () => {
    const { points = VOTE_POINTS, scoreAfter } = voteResult;
    const hasScore = typeof scoreAfter === 'number';
    const where = chainNames.length ? joinPlaces(chainNames) : '';
    const size = Math.min(screenW * 0.62, 260);
    return (
      <View style={[styles.done, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }]} accessibilityLiveRegion="polite">
        <LinearGradient colors={[mix(glow, '#07090f', 0.35), deep, '#07090f']} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
        <Pressable onPress={handleClose} style={[styles.close, { top: insets.top + 12 }]} accessibilityLabel="Close">
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none"><Path d="M6 6l12 12M18 6L6 18" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" /></Svg>
        </Pressable>
        <View style={styles.doneStage}>
          <View style={{ width: size, height: size }}>
            <View style={[styles.doneArt, { borderRadius: isSongVote ? 22 : size / 2, shadowColor: glow }]}>
              {artSource && <Image source={artSource} style={StyleSheet.absoluteFill} />}
            </View>
            <View style={[styles.doneCheck, { backgroundColor: t.primary }, isSongVote ? { right: -10, bottom: -10 } : { right: 6, bottom: 6 }]}>
              <Svg width={22} height={22} viewBox="0 0 24 24" fill="none"><Path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" /></Svg>
            </View>
          </View>
        </View>
        <View style={styles.doneWords}>
          <Text style={styles.doneEyebrow}>
            {typeWord} <Text style={[styles.raceEm, { color: accent }]}>of the {period.race}</Text>{raceJurisdiction?.name ? ` · ${raceJurisdiction.name}` : ''}
          </Text>
          <Text style={styles.doneHead}>Your vote is in for <Text style={[styles.doneHeadEm, { color: accent }]}>{nomineeName}</Text></Text>
          <Text style={styles.doneLine}>
            {where ? `Counted in ${where}. ` : ''}
            {hasScore ? <>You’re at <Text style={styles.strong}>{formatScore(scoreAfter)} points</Text> (+{points}).</> : <>You get <Text style={styles.strong}>+{points} points</Text>.</>}
          </Text>
          <View style={styles.pills}>
            {standing && <View style={styles.pill}><Text style={styles.pillText}><Text style={styles.strong}>#{standing.rank}</Text>{standing.place ? ` in ${standing.place}` : ''} right now</Text></View>}
            <View style={styles.pill}><Text style={styles.pillText}>Results {closeLabel(intervalKey)}</Text></View>
          </View>
          <View style={styles.doneActions}>
            <Pressable onPress={shareMyPick} disabled={sharing} style={[styles.btn, styles.ghost, { flex: 1 }]}><Text style={styles.btnText}>{sharing ? 'Making image…' : 'Share my vote'}</Text></Pressable>
            <Pressable onPress={() => onVoteSuccess?.(selectedNominee?.id || '')} style={[styles.btn, { flex: 1, backgroundColor: '#fff' }]}><Text style={[styles.btnText, { color: '#07090f' }]}>Done</Text></Pressable>
          </View>
        </View>
        {/* The story image, drawn off screen for capture. */}
        <View style={styles.offscreen} pointerEvents="none">
          <View ref={cardRef} collapsable={false}>
            <VoteCard
              kind={isSongVote ? 'song' : 'artist'}
              name={nomineeName}
              artistName={pickArtist}
              award={category}
              place={raceJurisdiction?.name || ''}
              genre={genreLabel}
              closes={`Voting for this ${intervalNoun} closes ${closeLabel(intervalKey)}`}
              art={artSource}
              themeColor={t.primary}
            />
          </View>
        </View>
      </View>
    );
  };

  if (visible && user?.visitor) {
    return <VisitorLockSheet kind="vote" nomineeName={nomineeName} onClose={onClose} />;
  }

  const done = voteResult.status === 'success';
  const failed = voteResult.status !== 'idle' && !done;
  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [40, 0] });

  return (
    <>
      <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={handleClose}>
        {done ? renderDone() : (
          <View style={styles.overlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} accessibilityLabel="Close" />
            <Animated.View style={[styles.sheet, { maxHeight: screenH - insets.top - 12, backgroundColor: deep, transform: [{ translateY }], opacity: slide }]} accessibilityViewIsModal accessibilityLabel={nomineeName ? `Vote for ${nomineeName}` : 'Vote'}>
              <ScrollView bounces={false} contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}>
                {failed ? renderError() : issue ? renderIssue(issue) : renderMain()}
              </ScrollView>
            </Animated.View>
          </View>
        )}
      </Modal>
      <PhoneVerificationModal
        show={showPhoneModal}
        onClose={() => setShowPhoneModal(false)}
        onVerified={async () => {
          setShowPhoneModal(false);
          try { await refreshUser?.(); } catch (e) { console.error('[VotingWizard] refreshUser after phone verification failed:', e); }
        }}
      />
    </>
  );
};

export default VotingWizard;

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: 'hidden' },
  grabber: { position: 'absolute', top: 8, alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.55)' },
  close: { position: 'absolute', top: 14, right: 14, width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)', zIndex: 2 },
  posterWords: { position: 'absolute', left: 20, right: 20, bottom: 14 },
  race: { color: '#fff', fontSize: 14, fontWeight: '800', letterSpacing: 0.3 },
  raceEm: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400', fontSize: 17 },
  raceGenre: { color: 'rgba(255,255,255,0.7)', fontWeight: '700' },
  name: { color: '#fff', fontSize: 44, lineHeight: 48, fontWeight: '800', letterSpacing: -1, marginTop: 4 },
  line: { color: 'rgba(255,255,255,0.78)', fontSize: 13.5, marginTop: 4 },
  body: { paddingHorizontal: 20, paddingTop: 14, gap: 12 },
  periods: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  period: { width: '31.5%', minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.05)', alignItems: 'center', justifyContent: 'center', paddingVertical: 6 },
  periodName: { color: '#fff', fontSize: 13.5, fontWeight: '800' },
  periodMark: { fontSize: 11, fontWeight: '800', marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.6 },
  label: { color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', marginTop: 4 },
  chain: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  stopName: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  sk: { height: 30, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  facts: { flexDirection: 'row', gap: 10 },
  fact: { flex: 1, padding: 14, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)' },
  factLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 12.5, fontWeight: '700' },
  factValue: { color: '#fff', fontSize: 28, fontWeight: '800', marginTop: 2 },
  factSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12 },
  fine: { color: 'rgba(255,255,255,0.7)', fontSize: 13, lineHeight: 18 },
  hint: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, textAlign: 'center', marginTop: -4 },
  btn: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  ghost: { backgroundColor: 'rgba(255,255,255,0.12)' },
  btnText: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  textBtn: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 16 },
  textBtnText: { color: 'rgba(255,255,255,0.75)', fontSize: 14.5, fontWeight: '700' },
  problemHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconTile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  problemTitle: { flex: 1, color: '#fff', fontSize: 20, fontWeight: '800' },
  problemBody: { color: 'rgba(255,255,255,0.75)', fontSize: 14.5, lineHeight: 21 },
  done: { flex: 1, paddingHorizontal: 22 },
  doneStage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  doneArt: { flex: 1, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.08)', shadowOpacity: 0.6, shadowRadius: 40, shadowOffset: { width: 0, height: 20 }, elevation: 12 },
  doneCheck: { position: 'absolute', width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#0a0c14' },
  doneWords: { gap: 10 },
  doneEyebrow: { color: '#fff', fontSize: 14, fontWeight: '800' },
  doneHead: { color: '#fff', fontSize: 30, lineHeight: 35, fontWeight: '800', letterSpacing: -0.5 },
  doneHeadEm: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  doneLine: { color: 'rgba(255,255,255,0.8)', fontSize: 15, lineHeight: 21 },
  strong: { color: '#fff', fontWeight: '800' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.1)' },
  pillText: { color: 'rgba(255,255,255,0.85)', fontSize: 13 },
  doneActions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  offscreen: { position: 'absolute', left: -10000, top: 0 },
});
