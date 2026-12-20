// src/components/Player.tsx
// ─────────────────────────────────────────────────────────────
// Mobile port of web src/player.jsx (Dec 2026 redesign), phone layout.
//
// Audio lives in the PlayerContext (two native decks, utils/audioDeck +
// utils/playbackEngine). This component is the look and the play counting:
//
//   Mini player  — artwork-tinted bar above the bottom bar: art + title opens
//                  Now Playing, ⋯ opens the song actions tray, the arrow
//                  shrinks it to art + queue + play (and back), queue opens
//                  Now Playing on Up next, play/pause. Drag the progress line
//                  to seek.
//   Tray         — Vote for this song + Like, then Add / Lyrics / Sleep /
//                  More… (Download, Comments, Playback).
//   Now Playing  — full screen: close (or pull down), wordmark + where it's
//                  playing from, ⋯ menu. The cover swipes to the previous /
//                  next song. Under it one line: the Unis Mix line during a
//                  mix, else a Moment when the song reaches one, else the line
//                  being sung. Then title / artist / like, the waveform (tap
//                  or drag to seek, Moment pins), shuffle · prev · play ·
//                  next · repeat, Vote + Share, and the room tabs: Lyrics, Up
//                  next, Comments. A room replaces the cover (tap its tab
//                  again, or the small cover, to go back).
//   ⋯ menu       — Add, Download, song page, artist page, sleep timer,
//                  Playback settings, and the Lyrics-under-the-cover and
//                  Moments switches.
//
// PLAY-FLOW (the Player is the ONLY place plays are recorded):
//   1. A play counts after 30 seconds of real listening (Spotify and Apple
//      Music count a stream at 30 s); songs under a minute need half their
//      length. Seeking ahead doesn't add listening time.
//   2. Signed in → POST /v1/media/song/{id}/play?source=… → { playId, counted }.
//      A counted play shows "+1 pts · Play counted".
//   3. When the song changes the outgoing play is finished with
//      POST /v1/media/play/complete { playId, percentPlayed }. A Unis Mix that
//      blends the outgoing song out counts it as played to the end.
//   Logged-out listeners pass the same gate; their play goes to
//   anonymous-play (metrics only: no points, no play count, no awards).
//
// Not ported from web: Pocket Lock (a browser workaround — the app keeps
// playing behind the phone's own lock screen, with lock-screen controls), the
// computer dock, and the volume slider (the phone's buttons do that).
// Also here: the light pulse (the glow, halo and cover breathe with the
// drums), motion covers on the cover, and the listen meter for Your stats.
// ─────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import {
  Clapperboard, ChevronDown, Disc3, Download, Ellipsis, Gauge, Heart, ListMusic, MessageCircle, MicVocal,
  Moon, Plus, Repeat, Repeat1, Share2, Shuffle, SkipBack, SkipForward, UserRound,
} from 'lucide-react-native';

import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import { useReward } from '../context/RewardContext';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import axiosInstance from '../services/axiosInstance';
import { getVisitorId } from '../utils/visitorId';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix } from '../theme/unisTheme';
import { VoteIcon, PlayGlyph, PauseGlyph } from '../icons/UnisIcons';
import { useBottomBarLift } from '../utils/bottomBar';
import { pulseValue } from '../utils/lightPulse';
import { useMotionCover } from '../utils/motionCover';
import { setPlaybackSettings } from '../utils/playbackSettings';
import { useClock } from '../utils/playerClock';
import { useSleepTimer } from '../utils/sleepTimer';
import { lyricLineOn, setLyricLineOn } from '../utils/lyricLinePref';
import { momentsOn, setMomentsOn } from '../utils/momentsPref';
import { onAppEvent } from '../utils/appEvents';
import deviceStore from '../utils/deviceStore';
import playbackEngine from '../utils/playbackEngine';
import useArtworkPalette from '../hooks/useArtworkPalette';
import useSongComments from '../hooks/useSongComments';
import useMixShowing from '../hooks/useMixShowing';
import UnisWordmark from './UnisWordmark';
import NowPlayingWave, { ClockText, MomentSlot } from './NowPlayingWave';
import NowPlayingLyricLine from './NowPlayingLyricLine';
import NowPlayingMix, { MixArtFade, MixFromLine, MixLine } from './NowPlayingMix';
import LyricsView from './LyricsView';
import SleepTimerSheet, { SleepChip } from './SleepTimerSheet';
import PlaybackSettingsSheet from './PlaybackSettingsSheet';
import VotingWizard from './VotingWizard';
import PlaylistWizard from './PlaylistWizard';
import QueuePanel from './QueuePanel';
import DownloadModal from './DownloadModal';
import Sheet from './ui/Sheet';
import CommentSection from './Commentsection';
import LightPulse from './LightPulse';
import ListenMeter from './ListenMeter';
import MotionCover from './MotionCover';
import ShareSheetHost from './ShareSheetHost';
import { openShareSheet } from '../utils/shareCode';

const PLAY_COUNT_SECONDS = 30;
const SHORT_SONG_SHARE = 0.5;
const COVER_GAP = 18;
const SWIPE_HINT_KEY = 'unis-np-swipe-hint-seen';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');
// The cover takes the width, but leaves the deck (waveform, transport,
// actions, tabs ≈ 300 pt) and the header and names room on short phones.
const COVER = Math.round(Math.max(200, Math.min(SCREEN_W - 56, 360, SCREEN_H - 550)));

type Room = 'main' | 'lyrics' | 'queue' | 'comments';

const compactCount = (n: number | null | undefined) => {
  if (!n) return '0';
  if (n < 1000) return String(n);
  if (n < 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  if (n < 1e6) return `${Math.round(n / 1000)}K`;
  return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
};

// ── The mini player's progress line, which drags to seek ──
const MiniScrub: React.FC<{ clock: any; durationSec: number; color: string; onSeek: (sec: number) => void }> = ({ clock, durationSec, color, onSeek }) => {
  const pctNow = useClock(clock, (s: number) => (durationSec > 0 ? Math.round(Math.min(1, s / durationSec) * 400) / 4 : 0));
  const [drag, setDrag] = useState<number | null>(null);
  const width = useRef(1);
  const durRef = useRef(durationSec);
  durRef.current = durationSec;
  const pan = useMemo(() => {
    const ratio = (x: number) => Math.min(1, Math.max(0, x / width.current));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => durRef.current > 0,
      onMoveShouldSetPanResponder: () => durRef.current > 0,
      onPanResponderGrant: (e) => setDrag(ratio(e.nativeEvent.locationX) * 100),
      onPanResponderMove: (e) => setDrag(ratio(e.nativeEvent.locationX) * 100),
      onPanResponderRelease: (e) => {
        onSeek(ratio(e.nativeEvent.locationX) * durRef.current);
        setDrag(null);
      },
      onPanResponderTerminate: () => setDrag(null),
    });
  }, [onSeek]);
  const pct = drag ?? pctNow;
  return (
    <View
      style={styles.scrub}
      onLayout={(e) => { width.current = e.nativeEvent.layout.width || 1; }}
      accessibilityRole="adjustable"
      accessibilityLabel="Seek"
      {...pan.panHandlers}
    >
      <View style={styles.scrubTrack}>
        <View style={[styles.scrubFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
      {drag != null && (
        <View style={[styles.scrubBubble, { left: `${Math.max(10, Math.min(90, drag))}%` }]}>
          <Text style={styles.scrubBubbleText}>{formatSec((drag / 100) * durationSec)}</Text>
        </View>
      )}
    </View>
  );
};

function formatSec(sec: number) {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const Player: React.FC = () => {
  const insets = useSafeAreaInsets();
  const t = useUnisTheme();
  const barLift = useBottomBarLift();
  const { user, isGuest } = useAuth();
  const { showReward } = useReward();
  const feedback = useFeedback();
  const {
    currentMedia, isPlaying, isExpanded, isBuffering, duration, queue, currentIndex,
    repeatMode, isShuffled, clock, engineCallbacksRef,
    togglePlayPause, next, prev, seekTo, toggleExpand, setExpanded, cycleRepeat, toggleShuffle,
    showPlaylistManager, closePlaylistManager,
  } = usePlayer();

  const userId = user?.userId ?? null;
  const durSec = duration > 0 ? duration / 1000 : 0;
  const songId: string | null = currentMedia?.id || currentMedia?.songId || null;
  const isVideo = currentMedia?.type === 'video';

  // ── UI state ──
  const [isLiked, setIsLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [trayOpen, setTrayOpen] = useState(false);
  const [trayMore, setTrayMore] = useState(false);
  const [compact, setCompact] = useState(false);
  const [showVoteWizard, setShowVoteWizard] = useState(false);
  const [voteData, setVoteData] = useState<{ nominee: any; filters: any } | null>(null);
  const [showPlaylistWizard, setShowPlaylistWizard] = useState(false);
  const [showDownload, setShowDownload] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showSleep, setShowSleep] = useState(false);
  const [showPlayback, setShowPlayback] = useState(false);
  const [npMore, setNpMore] = useState(false);
  const [mixSheet, setMixSheet] = useState(false);
  const [npMode, setNpMode] = useState<Room>('main');
  const [lyricLine, setLyricLine] = useState(lyricLineOn);
  const [moments, setMoments] = useState(momentsOn);
  const [swipeHint, setSwipeHint] = useState(() => !deviceStore.getItem(SWIPE_HINT_KEY));
  const sleepActive = !!useSleepTimer().mode;

  const trayAnim = useRef(new Animated.Value(0)).current;

  // ── PLAY-FLOW refs ──
  const playRewardedRef = useRef(false);
  const activeSongIdRef = useRef<string | null>(null);
  const currentPlayIdRef = useRef<string | null>(null);
  const currentPlayIsAnonRef = useRef(false);
  const lastPercentRef = useRef(0);
  const outgoingDoneRef = useRef(false); // a Unis Mix finished the outgoing song: keep its 100%
  const listenedRef = useRef(0);         // seconds of real listening to this song
  const lastTickRef = useRef<number | null>(null);
  const [playGate, setPlayGate] = useState(0);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const durationRef = useRef(duration);
  durationRef.current = duration;
  const gateMediaRef = useRef<any>(null);
  gateMediaRef.current = currentMedia;

  const completeCurrentPlay = useCallback(() => {
    const playId = currentPlayIdRef.current;
    if (!playId) return;
    currentPlayIdRef.current = null;
    const percentPlayed = Math.round(lastPercentRef.current * 100) / 100;
    if (currentPlayIsAnonRef.current) {
      currentPlayIsAnonRef.current = false;
      getVisitorId()
        .then((visitorId) => axiosInstance.post('/v1/media/anonymous-play/complete', { playId, visitorId, percentPlayed }))
        .catch((err) => console.error('Logged-out play completion failed:', err));
      return;
    }
    axiosInstance
      .post('/v1/media/play/complete', { playId, percentPlayed })
      .catch((err) => console.error('Play completion failed:', err));
  }, []);

  // A blend that took the outgoing song out counts it as played to the end.
  useEffect(() => {
    const callbacks = engineCallbacksRef.current;
    callbacks.onOutgoingFinished = () => {
      lastPercentRef.current = 100;
      outgoingDoneRef.current = true;
    };
    return () => { callbacks.onOutgoingFinished = null; };
  }, [engineCallbacksRef]);

  // Listening time and the last listened %, from the clock (seconds). Jumps
  // over 1.5 s between readings are seeks, not listening.
  useEffect(() => clock.subscribe(() => {
    const now = clock.get();
    const prevTick = lastTickRef.current;
    if (prevTick != null && isPlayingRef.current) {
      const step = now - prevTick;
      if (step > 0 && step < 1.5) listenedRef.current += step;
    }
    lastTickRef.current = now;
    const d = durationRef.current / 1000;
    if (d > 0 && !outgoingDoneRef.current) lastPercentRef.current = Math.min(100, (now / d) * 100);
    const gm = gateMediaRef.current;
    if (!playRewardedRef.current && gm && gm.type !== 'video' && (gm.id || gm.songId)) {
      const needed = d > 0 ? Math.min(PLAY_COUNT_SECONDS, d * SHORT_SONG_SHARE) : PLAY_COUNT_SECONDS;
      if (listenedRef.current >= needed) setPlayGate((n) => n + 1);
    }
  }), [clock]);

  // Song changed → finish the outgoing play, reset the gate. (qid, so the same
  // song queued twice counts twice.)
  useEffect(() => {
    const id = currentMedia?.qid || songId;
    if (!id || activeSongIdRef.current === id) return;
    completeCurrentPlay();
    activeSongIdRef.current = id;
    playRewardedRef.current = false;
    lastPercentRef.current = 0;
    outgoingDoneRef.current = false;
    listenedRef.current = 0;
    lastTickRef.current = null;
  }, [currentMedia?.qid, songId, completeCurrentPlay]);

  useEffect(() => {
    if (!currentMedia) {
      completeCurrentPlay();
      activeSongIdRef.current = null;
    }
  }, [currentMedia, completeCurrentPlay]);
  useEffect(() => () => completeCurrentPlay(), [completeCurrentPlay]);

  // The listening gate passed → record the play.
  useEffect(() => {
    if (!currentMedia || !songId || playRewardedRef.current || isVideo) return;
    const needed = durSec > 0 ? Math.min(PLAY_COUNT_SECONDS, durSec * SHORT_SONG_SHARE) : PLAY_COUNT_SECONDS;
    if (listenedRef.current < needed) return;
    playRewardedRef.current = true;
    const source = encodeURIComponent(currentMedia.source || 'player');

    if (isGuest || !userId) {
      getVisitorId()
        .then((visitorId) => axiosInstance.post(`/v1/media/song/${songId}/anonymous-play?visitorId=${encodeURIComponent(visitorId)}&source=${source}`))
        .then((res) => {
          currentPlayIdRef.current = res?.data?.playId || null;
          currentPlayIsAnonRef.current = Boolean(res?.data?.playId);
        })
        .catch((err) => console.error('Failed to record logged-out play:', err));
      return;
    }

    axiosInstance
      .post(`/v1/media/song/${songId}/play?source=${source}`)
      .then((res) => {
        currentPlayIdRef.current = res?.data?.playId || null;
        currentPlayIsAnonRef.current = false;
        // Only a counted play earns the point (30-minute cooldown per song).
        if (res?.data?.counted !== false) {
          showReward({ points: 1, label: 'Play counted', type: 'play', anchor: 'player' });
        }
      })
      .catch((err) => {
        console.error('Failed to track rewarded play:', err);
        playRewardedRef.current = false; // allow retry
      });
  }, [currentMedia, songId, playGate, durSec, isGuest, userId, showReward, isVideo]);

  // When the sleep timer runs out the music fades and pauses; say so once.
  useEffect(() => onAppEvent('sleep-ended', () => {
    feedback.info('Sleep timer ended. Music paused.', { id: 'sleep-timer' });
  }), [feedback]);

  // ── Like status ──
  useEffect(() => {
    let alive = true;
    if (!songId || !userId) {
      setIsLiked(false);
      setLikeCount(0);
      return undefined;
    }
    axiosInstance.get(`/v1/media/song/${songId}/is-liked?userId=${userId}`)
      .then((res) => { if (alive) setIsLiked(res.data.isLiked || false); })
      .catch(() => { if (alive) setIsLiked(false); });
    axiosInstance.get(`/v1/media/song/${songId}/likes/count`)
      .then((res) => { if (alive) setLikeCount(res.data.count || 0); })
      .catch(() => { if (alive) setLikeCount(0); });
    return () => { alive = false; };
  }, [songId, userId]);

  const handleLike = async () => {
    if (!songId) return;
    if (!userId) { feedback.info('Sign in to like songs.', { id: 'player-like' }); return; }
    const wasLiked = isLiked;
    try {
      const res = await axiosInstance({ method: wasLiked ? 'delete' : 'post', url: `/v1/media/song/${songId}/like?userId=${userId}` });
      if (res.data.success) {
        const nextLiked = !wasLiked;
        setIsLiked(nextLiked);
        setLikeCount((p) => (wasLiked ? Math.max(0, p - 1) : p + 1));
        const earned = res.data.pointsAwarded;
        const title = currentMedia?.title ? `“${currentMedia.title}”` : 'this song';
        if (nextLiked && (earned === undefined || earned > 0)) {
          showReward({ points: earned || 1, label: 'Like counted', type: 'like', anchor: 'player' });
        } else if (nextLiked) {
          feedback.success(`Liked ${title}`, { id: 'player-like' });
        } else {
          feedback.info(`Removed ${title} from your likes`, { id: 'player-like' });
        }
      } else {
        feedback.error(wasLiked ? "Couldn't remove your like. Try again." : "Couldn't like this song. Try again.");
      }
    } catch (err) {
      console.error('Like toggle failed:', err);
      feedback.error(errorMessage(err, wasLiked ? "Couldn't remove your like. Try again." : "Couldn't like this song. Try again."));
    }
  };

  // ── Vote (real jurisdiction + genre ids from the song) ──
  const handleVote = async () => {
    if (!currentMedia) return;
    setTrayOpen(false);
    setNpMore(false);
    const safeId = currentMedia.id || currentMedia.songId;
    const safeTitle = currentMedia.title || 'Unknown Song';
    const safeArtist = currentMedia.artist || 'Unknown Artist';
    if (!safeId) {
      feedback.error("Can't vote on this track right now. Open its song page and vote from there.");
      return;
    }
    setVoteData(null);
    try {
      const res = await axiosInstance.get(`/v1/media/song/${safeId}`);
      const songData = res.data;
      let jurisdictionName = 'Harlem';
      if (songData.jurisdiction) {
        jurisdictionName = typeof songData.jurisdiction === 'string' ? songData.jurisdiction : songData.jurisdiction.name || jurisdictionName;
      }
      setVoteData({
        nominee: {
          id: safeId,
          name: safeTitle,
          type: 'song',
          jurisdiction: jurisdictionName,
          jurisdictionId: songData.jurisdiction?.jurisdictionId || null,
          genreId: songData.genre?.genreId || null,
          genreKey: songData.genre?.name || 'rap-hiphop',
          artist: safeArtist,
          artwork: currentMedia.artwork,
          artworkUrl: songData.artworkUrl || currentMedia.artworkUrl,
          imageUrl: songData.imageUrl || currentMedia.imageUrl,
        },
        filters: {
          selectedType: 'song',
          selectedGenre: (songData.genre?.name || 'rap-hiphop').toLowerCase().replace('/', '-'),
          selectedInterval: 'daily',
          selectedJurisdiction: jurisdictionName.toLowerCase().replace(/\s+/g, '-'),
        },
      });
    } catch (err) {
      console.error('Vote fetch error:', err);
    }
    setShowVoteWizard(true);
  };

  const fallbackNominee = useMemo(() => {
    if (!currentMedia) return null;
    return {
      id: currentMedia.id || currentMedia.songId,
      name: currentMedia.title,
      type: 'song',
      jurisdiction: currentMedia.jurisdiction,
      genreKey: currentMedia.genreKey || 'rap-hiphop',
      artist: currentMedia.artist,
      artwork: currentMedia.artwork,
      artworkUrl: currentMedia.artworkUrl,
    };
  }, [currentMedia]);

  // ── Navigation ──
  const goToSong = () => {
    if (!songId) return;
    setNpMore(false);
    setTrayOpen(false);
    setExpanded(false);
    openScreen('Song', { songId });
  };
  const goToArtist = () => {
    const artistId = currentMedia?.artistId || currentMedia?.artist_id;
    if (!artistId) return;
    setNpMore(false);
    setTrayOpen(false);
    setExpanded(false);
    openScreen('Artist', { artistId });
  };

  // The one share sheet (link, Unis Code, picture; Poster on your own song).
  const handleShare = () => {
    if (!songId) { feedback.error("Can't share this one right now."); return; }
    openShareSheet({
      kind: 'song',
      id: songId,
      title: currentMedia?.title || 'Untitled',
      subtitle: currentMedia?.artist || currentMedia?.artistName || '',
      artUrl: currentMedia?.artwork || currentMedia?.artworkUrl || null,
      canPoster: !!userId && String(userId) === String(currentMedia?.artistId),
    });
  };

  const seekSec = useCallback((sec: number) => { seekTo(Math.max(0, sec) * 1000); }, [seekTo]);

  // ── Tray ──
  const animateTray = (open: boolean) => {
    Animated.timing(trayAnim, { toValue: open ? 1 : 0, duration: open ? 260 : 200, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    setTrayOpen(open);
    if (!open) setTrayMore(false);
  };
  const trayDo = (fn: () => void) => () => { animateTray(false); fn(); };

  // ── Now Playing ──
  const openNowPlaying = (mode: Room = 'main') => {
    animateTray(false);
    setNpMore(false);
    setNpMode(mode);
    if (!isExpanded) toggleExpand();
  };
  const closeNowPlaying = () => {
    setNpMore(false);
    setMixSheet(false);
    if (isExpanded) toggleExpand();
  };
  const openRoom = (room: Room) => setNpMode((cur) => (cur === room ? 'main' : room));

  const songComments = useSongComments(!isVideo ? songId : null, !!isExpanded && !isVideo);
  const momentList = moments && !isVideo ? songComments.moments : null;
  const toggleMoments = () => {
    const on = !moments;
    setMoments(on);
    setMomentsOn(on);
    feedback.info(on ? 'Moments on: comments now ride along the song' : 'Moments off', { id: 'np-moments' });
  };
  const toggleLyricLine = () => {
    const on = !lyricLine;
    setLyricLine(on);
    setLyricLineOn(on);
    feedback.info(on ? 'Lyrics under the cover: on' : 'Lyrics under the cover: off', { id: 'lyric-line' });
  };

  // The full Unis Mix card closes itself when the mix is over.
  const mixShowingNow = useMixShowing();
  useEffect(() => { if (!mixShowingNow) setMixSheet(false); }, [mixShowingNow]);

  // Closing Now Playing returns to the cover next time.
  useEffect(() => { if (!isExpanded) setNpMode('main'); }, [isExpanded]);

  // ── Queue neighbours for the cover strip ──
  const qLen = queue.length;
  const qIdx = typeof currentIndex === 'number' ? currentIndex : -1;
  const prevItem = !isVideo && qLen > 1 && qIdx >= 0 ? queue[(qIdx - 1 + qLen) % qLen] : null;
  const nextItem = !isVideo && qLen > 1 && qIdx >= 0 && (qIdx < qLen - 1 || repeatMode === 'all') ? queue[(qIdx + 1) % qLen] : null;
  const upNextCount = Math.max(0, qLen - qIdx - 1);
  const neighboursRef = useRef({ prevItem, nextItem });
  neighboursRef.current = { prevItem, nextItem };
  const navRef = useRef({ next, prev, closeNowPlaying });
  navRef.current = { next, prev, closeNowPlaying };

  // ── Gestures: swipe the cover, pull down to close ──
  const swipeX = useRef(new Animated.Value(0)).current;
  const pullY = useRef(new Animated.Value(0)).current;
  const swipeBusy = useRef(false);

  const stagePan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => !swipeBusy.current && (Math.abs(g.dx) > 8 || g.dy > 8),
    onPanResponderMove: (_e, g) => {
      if (Math.abs(g.dx) > Math.abs(g.dy)) {
        const { prevItem: p, nextItem: n } = neighboursRef.current;
        const blocked = (g.dx < 0 && !n) || (g.dx > 0 && !p);
        swipeX.setValue(blocked ? g.dx * 0.22 : g.dx);
      } else if (g.dy > 0) {
        pullY.setValue(g.dy);
      }
    },
    onPanResponderRelease: (_e, g) => {
      if (Math.abs(g.dx) > Math.abs(g.dy)) {
        const step = COVER + COVER_GAP;
        const dir = g.dx < 0 ? 1 : -1;
        const target = dir > 0 ? neighboursRef.current.nextItem : neighboursRef.current.prevItem;
        const far = Math.abs(g.dx) > step * 0.28 || (Math.abs(g.dx) > 40 && Math.abs(g.vx) > 0.55);
        if (far && target) {
          swipeBusy.current = true;
          setSwipeHint(false);
          deviceStore.setItem(SWIPE_HINT_KEY, '1');
          Haptics.selectionAsync().catch(() => {});
          Animated.timing(swipeX, { toValue: -dir * step, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => {
            playbackEngine.onUserJump();
            if (dir > 0) navRef.current.next(); else navRef.current.prev();
            swipeX.setValue(0);
            swipeBusy.current = false;
          });
        } else {
          Animated.spring(swipeX, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
        }
        pullY.setValue(0);
        return;
      }
      swipeX.setValue(0);
      if (g.dy > 110 || (g.dy > 48 && g.vy > 0.6)) {
        Animated.timing(pullY, { toValue: SCREEN_H, duration: 220, useNativeDriver: true }).start(() => {
          navRef.current.closeNowPlaying();
          pullY.setValue(0);
        });
      } else {
        Animated.spring(pullY, { toValue: 0, useNativeDriver: true, bounciness: 2 }).start();
      }
    },
    onPanResponderTerminate: () => {
      Animated.spring(swipeX, { toValue: 0, useNativeDriver: true }).start();
      Animated.spring(pullY, { toValue: 0, useNativeDriver: true }).start();
    },
  }), [swipeX, pullY]);

  // The header and a room's head only pull down.
  const pullPan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => g.dy > 8 && g.dy > Math.abs(g.dx),
    onPanResponderMove: (_e, g) => pullY.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_e, g) => {
      if (g.dy > 110 || (g.dy > 48 && g.vy > 0.6)) {
        Animated.timing(pullY, { toValue: SCREEN_H, duration: 220, useNativeDriver: true }).start(() => {
          navRef.current.closeNowPlaying();
          pullY.setValue(0);
        });
      } else {
        Animated.spring(pullY, { toValue: 0, useNativeDriver: true, bounciness: 2 }).start();
      }
    },
    onPanResponderTerminate: () => Animated.spring(pullY, { toValue: 0, useNativeDriver: true }).start(),
  }), [pullY]);

  // ── Derived look ──
  const artwork: string | null = currentMedia?.artwork || currentMedia?.artworkUrl || null;
  const palette = useArtworkPalette(artwork);
  const motionCover = useMotionCover(!isVideo ? songId : null);
  const [motionShown, setMotionShown] = useState(false);
  const motionLive = !!motionCover.motion && motionCover.allowed && !!isExpanded && npMode === 'main';
  const toggleMotionCovers = () => {
    const on = !motionCover.setting;
    setPlaybackSettings({ motionCovers: on });
    feedback.info(on ? 'Motion covers on' : 'Motion covers off', { id: 'motion-covers' });
  };
  const title = currentMedia?.title || 'Untitled';
  const artist = currentMedia?.artist || currentMedia?.artistName || 'Unknown Artist';
  const jurisdiction = typeof currentMedia?.jurisdiction === 'string' ? currentMedia.jurisdiction : currentMedia?.jurisdiction?.name || null;
  const origin = currentMedia?.origin;
  const fromCaption = origin?.type === 'playlist' && origin.name ? `Playing from ${origin.name}` : jurisdiction;
  const playLabel = isBuffering ? 'Loading' : isPlaying ? 'Pause' : 'Play';
  const accent = mix(t.primary, '#ffffff', 0.35);
  const repeatLabel = repeatMode === 'one' ? 'Repeat: this song' : repeatMode === 'all' ? 'Repeat: the queue' : 'Repeat: off';

  const modals = (
    <>
      <VotingWizard
        visible={showVoteWizard}
        onClose={() => { setShowVoteWizard(false); setVoteData(null); }}
        onVoteSuccess={() => setShowVoteWizard(false)}
        nominee={(voteData?.nominee || fallbackNominee) as any}
        userId={userId as any}
        filters={(voteData?.filters || { selectedType: 'song' }) as any}
      />
      <PlaylistWizard open={showPlaylistWizard || showPlaylistManager} onClose={() => { setShowPlaylistWizard(false); closePlaylistManager(); }} selectedTrack={currentMedia} />
      <DownloadModal
        isOpen={showDownload}
        onClose={() => setShowDownload(false)}
        song={currentMedia ? {
          id: currentMedia.id || currentMedia.songId,
          title: currentMedia.title || 'Untitled',
          artist: currentMedia.artist || 'Unknown Artist',
          artworkUrl: currentMedia.artwork,
          fileName: `${currentMedia.artist || 'Artist'} - ${currentMedia.title || 'Track'}.mp3`,
        } : {}}
      />
      {currentMedia && (
        <Sheet visible={showComments} onClose={() => setShowComments(false)} title="Comments" fullHeight>
          <CommentSection songId={songId as string} userId={userId} songArtistId={currentMedia.artistId || ''} embedded />
        </Sheet>
      )}
      <SleepTimerSheet open={showSleep} onClose={() => setShowSleep(false)} />
      <PlaybackSettingsSheet open={showPlayback} onClose={() => setShowPlayback(false)} />
      <ListenMeter />
      <LightPulse />
      <ShareSheetHost />
    </>
  );

  if (!currentMedia) return modals;

  const openAdd = () => { setNpMore(false); setShowPlaylistWizard(true); };
  const openDownload = () => { setNpMore(false); setShowDownload(true); };
  const openSleep = () => { setNpMore(false); setShowSleep(true); };
  const openPlayback = () => { setNpMore(false); setMixSheet(false); setShowPlayback(true); };

  // ══════════ NOW PLAYING ══════════
  const likeButton = (size: number) => (
    <Pressable
      onPress={handleLike}
      hitSlop={8}
      style={styles.npLike}
      accessibilityRole="button"
      accessibilityState={{ selected: isLiked }}
      accessibilityLabel={isLiked ? `Unlike this song, ${likeCount} likes` : `Like this song, ${likeCount} likes`}
    >
      <Heart size={size} color={isLiked ? accent : '#fff'} fill={isLiked ? accent : 'none'} />
      {size > 24 && <Text style={styles.npLikeCount}>{compactCount(likeCount)}</Text>}
    </Pressable>
  );

  const rooms: { id: Room; label: string; icon: React.ReactNode }[] = [
    ...(!isVideo ? [{ id: 'lyrics' as Room, label: 'Lyrics', icon: <MicVocal size={17} color="#fff" /> }] : []),
    { id: 'queue', label: upNextCount > 0 ? `Up next · ${upNextCount}` : 'Up next', icon: <ListMusic size={17} color="#fff" /> },
    { id: 'comments', label: songComments.count ? `Comments · ${compactCount(songComments.count)}` : 'Comments', icon: <MessageCircle size={17} color="#fff" /> },
  ];

  const renderRoom = (room: Room) => {
    if (room === 'lyrics') {
      return (
        <LyricsView
          embedded
          media={currentMedia}
          clock={clock}
          isPlaying={isPlaying}
          duration={durSec}
          onTogglePlay={togglePlayPause}
          onPrev={() => prev()}
          onNext={() => next()}
          onSeek={seekSec}
          onClose={() => setNpMode('main')}
        />
      );
    }
    if (room === 'comments') {
      return (
        <CommentSection
          embedded
          songId={songId as string}
          userId={userId}
          songArtistId={currentMedia.artistId || ''}
        />
      );
    }
    return <QueuePanel embedded hideModes open={!!isExpanded} onClose={closeNowPlaying} />;
  };

  const hintEl = swipeHint && (prevItem || nextItem) ? (
    <View style={styles.hint}>
      <Text style={styles.hintText}>⟷  Swipe the cover to change songs</Text>
    </View>
  ) : null;
  const lyricLineEl = !isVideo && lyricLine ? (
    <NowPlayingLyricLine media={currentMedia} clock={clock} live={!!isExpanded} onOpen={() => openRoom('lyrics')} />
  ) : null;
  const lineSlot = mixShowingNow && !isVideo ? (
    <MixLine onOpen={() => setMixSheet(true)} />
  ) : (
    <MomentSlot clock={clock} moments={momentList} onOpen={() => openRoom('comments')}>
      {hintEl || lyricLineEl}
    </MomentSlot>
  );

  const prevArt = prevItem ? prevItem.artwork || prevItem.artworkUrl || null : null;
  const nextArt = nextItem ? nextItem.artwork || nextItem.artworkUrl || null : null;

  const nowPlaying = (
    <Animated.View
      style={[styles.np, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 10), transform: [{ translateY: pullY }] }]}
      accessibilityViewIsModal
    >
      <LinearGradient colors={[palette.rest1, palette.rest2, palette.deep]} style={StyleSheet.absoluteFill} />
      {artwork ? <Image source={{ uri: artwork }} style={[StyleSheet.absoluteFill, { opacity: 0.28 }]} blurRadius={40} /> : null}
      <Animated.View
        style={[styles.npGlow, { backgroundColor: palette.glow, opacity: pulseValue.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.62] }) }]}
        pointerEvents="none"
      />
      <LinearGradient colors={['rgba(0,0,0,0.05)', 'rgba(0,0,0,0.55)']} style={StyleSheet.absoluteFill} pointerEvents="none" />

      <View style={styles.npTop} {...pullPan.panHandlers}>
        <Pressable onPress={closeNowPlaying} hitSlop={10} style={styles.npIcon} accessibilityLabel="Close Now Playing">
          <ChevronDown size={28} color="#fff" />
        </Pressable>
        <View style={styles.npBrand}>
          <UnisWordmark height={20} />
          {!!fromCaption && <Text style={styles.npCaption} numberOfLines={1}>{fromCaption}</Text>}
        </View>
        {!!motionCover.motion && !motionCover.systemOff && (
          <Pressable
            onPress={toggleMotionCovers}
            hitSlop={8}
            style={[styles.npIcon, styles.npIconSm]}
            accessibilityLabel="Motion cover"
            accessibilityState={{ selected: motionCover.setting }}
          >
            <Clapperboard size={21} color={motionCover.setting ? '#fff' : 'rgba(255,255,255,0.5)'} />
          </Pressable>
        )}
        <Pressable
          onPress={() => setNpMore(true)}
          hitSlop={10}
          style={styles.npIcon}
          accessibilityLabel={sleepActive ? 'More options (sleep timer on)' : 'More options'}
        >
          <Ellipsis size={26} color="#fff" />
          {sleepActive && <View style={[styles.dot, { backgroundColor: accent }]} />}
        </Pressable>
      </View>

      <View style={styles.npBody}>
        {npMode === 'main' ? (
          <>
            <View style={styles.stage} {...stagePan.panHandlers}>
              <Animated.View style={[styles.strip, { transform: [{ translateX: swipeX }] }]}>
                {prevArt && <Image source={{ uri: prevArt }} style={[styles.cover, styles.peek, { left: -(COVER + COVER_GAP) }]} />}
                <Animated.View
                  pointerEvents="none"
                  style={[styles.halo, {
                    backgroundColor: palette.glow,
                    opacity: pulseValue.interpolate({ inputRange: [0, 1], outputRange: [0, 0.55] }),
                    transform: [{ scale: pulseValue.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }],
                  }]}
                />
                <Animated.View style={[styles.coverWrap, { transform: [{ scale: pulseValue.interpolate({ inputRange: [0, 1], outputRange: [1, 1.015] }) }] }]}>
                  {artwork
                    ? <Image source={{ uri: artwork }} style={[styles.cover, motionShown && motionLive && { opacity: 0 }]} accessibilityLabel={`Artwork for ${title}`} />
                    : <View style={[styles.cover, { backgroundColor: t.soft }]} />}
                  {motionLive && <MotionCover songId={songId} active={isPlaying} onShow={setMotionShown} />}
                  <MixArtFade size={COVER} />
                </Animated.View>
                {nextArt && <Image source={{ uri: nextArt }} style={[styles.cover, styles.peek, { left: COVER + COVER_GAP }]} />}
              </Animated.View>
            </View>
            <View style={styles.line}>{lineSlot}</View>
            <View style={styles.meta}>
              <View style={styles.names}>
                <Text style={styles.npTitle} numberOfLines={1} onPress={goToSong}>{title}</Text>
                <Text style={styles.npArtist} numberOfLines={1}>
                  <Text onPress={goToArtist}>{artist}</Text>
                  {jurisdiction ? <Text style={styles.serif}> · {jurisdiction}</Text> : null}
                </Text>
                <MixFromLine />
              </View>
              {likeButton(26)}
            </View>
          </>
        ) : (
          <View style={styles.room}>
            <View style={styles.roomHead} {...pullPan.panHandlers}>
              <Pressable onPress={() => setNpMode('main')} accessibilityLabel="Back to the cover">
                {artwork ? <Image source={{ uri: artwork }} style={styles.roomArt} /> : <View style={[styles.roomArt, { backgroundColor: t.soft }]} />}
              </Pressable>
              <View style={styles.names}>
                <Text style={styles.roomTitle} numberOfLines={1} onPress={goToSong}>{title}</Text>
                <Text style={styles.roomArtist} numberOfLines={1}>
                  <Text onPress={goToArtist}>{artist}</Text>
                  {jurisdiction ? <Text style={styles.serif}> · {jurisdiction}</Text> : null}
                </Text>
              </View>
              {likeButton(22)}
            </View>
            <View style={styles.roomBody} key={npMode}>{renderRoom(npMode)}</View>
          </View>
        )}
      </View>

      <View style={styles.deck}>
        <NowPlayingWave
          clock={clock}
          duration={durSec}
          songId={isVideo ? null : songId}
          onSeek={seekSec}
          moments={momentList}
          onMoment={(m) => seekSec(m.at)}
          color={accent}
        />
        <View style={styles.transport}>
          <Pressable
            onPress={toggleShuffle}
            disabled={qLen < 2}
            hitSlop={8}
            style={[styles.mode, qLen < 2 && { opacity: 0.35 }]}
            accessibilityLabel="Shuffle"
            accessibilityState={{ selected: isShuffled, disabled: qLen < 2 }}
          >
            <Shuffle size={22} color={isShuffled ? accent : 'rgba(255,255,255,0.75)'} />
            {isShuffled && <View style={[styles.modeDot, { backgroundColor: accent }]} />}
          </Pressable>
          <Pressable onPress={() => prev()} hitSlop={8} style={styles.skip} accessibilityLabel="Previous">
            <SkipBack size={30} color="#fff" fill="#fff" />
          </Pressable>
          <Pressable onPress={togglePlayPause} style={styles.bigPlay} accessibilityLabel={playLabel}>
            {isBuffering ? <ActivityIndicator color="#0b0c10" /> : isPlaying ? <PauseGlyph size={32} color="#0b0c10" /> : <PlayGlyph size={32} color="#0b0c10" />}
          </Pressable>
          <Pressable onPress={() => next()} hitSlop={8} style={styles.skip} accessibilityLabel="Next">
            <SkipForward size={30} color="#fff" fill="#fff" />
          </Pressable>
          <Pressable onPress={cycleRepeat} hitSlop={8} style={styles.mode} accessibilityLabel={repeatLabel}>
            {repeatMode === 'one'
              ? <Repeat1 size={22} color={accent} />
              : <Repeat size={22} color={repeatMode === 'all' ? accent : 'rgba(255,255,255,0.75)'} />}
            {repeatMode !== 'off' && <View style={[styles.modeDot, { backgroundColor: accent }]} />}
          </Pressable>
        </View>
        <View style={styles.actions}>
          <Pressable onPress={handleVote} style={({ pressed }) => [styles.vote, { backgroundColor: t.primary }, pressed && { opacity: 0.88 }]} accessibilityRole="button">
            <VoteIcon size={20} color="#fff" />
            <Text style={styles.voteText}>Vote for this song</Text>
          </Pressable>
          <Pressable onPress={handleShare} style={styles.share} accessibilityLabel="Share this song">
            <Share2 size={21} color="#fff" />
          </Pressable>
        </View>
        <View style={styles.tabs} accessibilityRole="tablist">
          {rooms.map((r) => {
            const on = npMode === r.id;
            return (
              <Pressable
                key={r.id}
                onPress={() => openRoom(r.id)}
                style={[styles.tab, on && styles.tabOn]}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                {r.icon}
                <Text style={styles.tabText} numberOfLines={1}>{r.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* The full Unis Mix card */}
      <Sheet visible={mixSheet} onClose={() => setMixSheet(false)} title="Unis Mix">
        <NowPlayingMix onOpenSettings={openPlayback} live={!!isExpanded} />
      </Sheet>

      {/* ⋯ More options */}
      <Sheet visible={npMore} onClose={() => setNpMore(false)} title={title} subtitle={artist}>
        <ScrollView style={{ maxHeight: SCREEN_H * 0.7 }}>
          {[
            { key: 'add', icon: <Plus size={21} color="#fff" />, label: 'Add to playlist', onPress: openAdd },
            { key: 'dl', icon: <Download size={20} color="#fff" />, label: 'Download', onPress: openDownload },
            { key: 'song', icon: <Disc3 size={21} color="#fff" />, label: 'Go to song page', onPress: goToSong },
            { key: 'artist', icon: <UserRound size={21} color="#fff" />, label: 'Go to artist page', onPress: goToArtist },
            { key: 'sleep', icon: <Moon size={21} color={sleepActive ? accent : '#fff'} fill={sleepActive ? accent : 'none'} />, label: sleepActive ? 'Sleep timer · on' : 'Sleep timer', onPress: openSleep },
            { key: 'pb', icon: <Gauge size={21} color="#fff" />, label: 'Playback settings', onPress: openPlayback },
          ].map((row) => (
            <Pressable key={row.key} onPress={row.onPress} style={({ pressed }) => [styles.moreRow, pressed && { backgroundColor: 'rgba(255,255,255,0.08)' }]} accessibilityRole="button">
              {row.icon}
              <Text style={styles.moreText}>{row.label}</Text>
            </Pressable>
          ))}
          {sleepActive && <View style={{ paddingVertical: 8 }}><SleepChip /></View>}
          <View style={styles.switches}>
            {!isVideo && (
              <SwitchRow
                title="Lyrics under the cover"
                sub="The line being sung, under the cover."
                on={lyricLine}
                onToggle={toggleLyricLine}
                color={t.primary}
              />
            )}
            <SwitchRow
              title="Motion covers"
              sub={motionCover.systemOff ? 'Off while your phone asks for less motion.' : 'Moving art, when the artist adds it.'}
              on={!!motionCover.setting && !motionCover.systemOff}
              onToggle={motionCover.systemOff ? () => {} : toggleMotionCovers}
              color={t.primary}
            />
            {!isVideo && (
              <SwitchRow
                title="Moments"
                sub="Comments pinned to the second they were written. They show on the waveform and under the cover."
                on={moments}
                onToggle={toggleMoments}
                color={t.primary}
              />
            )}
          </View>
        </ScrollView>
      </Sheet>
    </Animated.View>
  );

  // ══════════ MINI PLAYER + TRAY ══════════
  const trayHeight = trayAnim.interpolate({ inputRange: [0, 1], outputRange: [0, trayMore ? 262 : 190] });
  const tile = (label: string, onPress: () => void, on = false) => (
    <Pressable
      key={label}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, on && { backgroundColor: t.soft, borderColor: t.border }, pressed && { transform: [{ scale: 0.96 }] }]}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
    >
      <Text style={styles.tileText}>{label}</Text>
    </Pressable>
  );

  const tray = (
    <Animated.View style={[styles.tray, { height: trayHeight, opacity: trayAnim }]} pointerEvents={trayOpen ? 'auto' : 'none'}>
      <LinearGradient colors={[palette.rest1, palette.deep]} style={styles.trayShell}>
        {artwork ? <Image source={{ uri: artwork }} style={[StyleSheet.absoluteFill, { opacity: 0.18 }]} blurRadius={30} /> : null}
        <View style={styles.trayHead}>
          <Text style={[styles.trayKicker, { color: t.textAccent }]}>Song actions</Text>
          <Text style={styles.trayStatus}>{qLen > 0 ? `${qLen} in queue` : 'Live session'}</Text>
        </View>
        <View style={styles.trayVoteRow}>
          <Pressable onPress={handleVote} style={({ pressed }) => [styles.trayVote, { backgroundColor: t.primary }, pressed && { opacity: 0.9 }]} accessibilityRole="button">
            <VoteIcon size={19} color="#fff" />
            <Text style={styles.voteText}>Vote for this song</Text>
          </Pressable>
          <Pressable
            onPress={handleLike}
            style={[styles.trayLike, isLiked && { backgroundColor: t.soft, borderColor: t.border }]}
            accessibilityLabel={isLiked ? 'Liked, tap to unlike' : 'Like this song'}
            accessibilityState={{ selected: isLiked }}
          >
            <Heart size={20} color="#fff" fill={isLiked ? '#fff' : 'none'} />
          </Pressable>
        </View>
        <View style={styles.trayGrid}>
          {tile('Add', trayDo(() => setShowPlaylistWizard(true)))}
          {tile('Lyrics', () => openNowPlaying('lyrics'))}
          {tile('Sleep', trayDo(() => setShowSleep(true)), sleepActive)}
          {tile(trayMore ? 'Less' : 'More…', () => setTrayMore((v) => !v), trayMore)}
        </View>
        {trayMore && (
          <View style={styles.trayGrid}>
            {tile('Download', trayDo(() => setShowDownload(true)))}
            {tile('Comments', trayDo(() => setShowComments(true)))}
            {tile('Playback', trayDo(() => setShowPlayback(true)))}
          </View>
        )}
      </LinearGradient>
    </Animated.View>
  );

  const miniSurface = mix(palette.ready ? t.primary : t.primary, '#0b0c10', 0.9);
  const queueBtn = (
    <Pressable onPress={() => { const was = compact; openNowPlaying('queue'); if (was) setCompact(false); }} hitSlop={6} style={styles.miniBtn} accessibilityLabel={`Queue${qLen ? `, ${qLen} songs` : ''}`}>
      <ListMusic size={21} color="#fff" />
      {qLen > 0 && (
        <View style={[styles.badge, { backgroundColor: t.primary }]}>
          <Text style={styles.badgeText}>{qLen > 99 ? '99+' : qLen}</Text>
        </View>
      )}
    </Pressable>
  );
  const playBtn = (
    <Pressable onPress={togglePlayPause} style={styles.miniPlay} accessibilityLabel={playLabel}>
      {isBuffering ? <ActivityIndicator size="small" color="#0b0c10" /> : isPlaying ? <PauseGlyph size={20} color="#0b0c10" /> : <PlayGlyph size={20} color="#0b0c10" />}
    </Pressable>
  );

  const mini = compact ? (
    <View style={[styles.compact, { backgroundColor: miniSurface }]}>
      <LinearGradient colors={[palette.glass, 'transparent']} style={StyleSheet.absoluteFill} />
      <Pressable onPress={() => setCompact(false)} accessibilityLabel={`Make the player full size: ${title} by ${artist}`}>
        {artwork ? <Image source={{ uri: artwork }} style={styles.compactArt} /> : <View style={[styles.compactArt, { backgroundColor: t.soft }]} />}
      </Pressable>
      {queueBtn}
      {playBtn}
      <View style={styles.compactProgress}>
        <MiniScrub clock={clock} durationSec={durSec} color={accent} onSeek={seekSec} />
      </View>
    </View>
  ) : (
    <View style={[styles.bar, { backgroundColor: miniSurface }]}>
      <LinearGradient colors={[palette.glass, 'rgba(0,0,0,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <View style={styles.miniRow}>
        <Pressable onPress={() => openNowPlaying('main')} onLongPress={goToSong} style={styles.miniOpen} accessibilityLabel={`Open Now Playing: ${title} by ${artist}`}>
          {artwork ? <Image source={{ uri: artwork }} style={styles.miniArt} /> : <View style={[styles.miniArt, { backgroundColor: t.soft }]} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.miniTitle} numberOfLines={1}>{title}</Text>
            <Text style={styles.miniArtist} numberOfLines={1}>{artist}</Text>
          </View>
        </Pressable>
        <Pressable
          onPress={() => animateTray(!trayOpen)}
          hitSlop={6}
          style={[styles.miniBtn, trayOpen && { backgroundColor: 'rgba(255,255,255,0.14)' }]}
          accessibilityLabel={trayOpen ? 'Close song actions' : 'Song actions: vote, like, add and more'}
          accessibilityState={{ expanded: trayOpen }}
        >
          <Ellipsis size={20} color="#fff" />
        </Pressable>
        <Pressable onPress={() => { animateTray(false); setCompact(true); }} hitSlop={6} style={styles.miniBtn} accessibilityLabel="Shrink the player">
          <ChevronDown size={22} color="#fff" />
        </Pressable>
        {queueBtn}
        {playBtn}
      </View>
      <View style={styles.miniTimes}>
        <MiniScrub clock={clock} durationSec={durSec} color={accent} onSeek={seekSec} />
        <ClockText clock={clock} style={styles.miniClock} />
      </View>
    </View>
  );

  return (
    <>
      {!isExpanded && (
        <View style={[styles.container, { bottom: barLift }]} pointerEvents="box-none">
          {!compact && tray}
          {mini}
        </View>
      )}
      {isExpanded && nowPlaying}
      {modals}
    </>
  );
};

const SwitchRow: React.FC<{ title: string; sub: string; on: boolean; onToggle: () => void; color: string }> = ({ title, sub, on, onToggle, color }) => (
  <Pressable onPress={onToggle} style={styles.switchRow} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={title}>
    <View style={{ flex: 1 }}>
      <Text style={styles.switchTitle}>{title}</Text>
      <Text style={styles.switchSub}>{sub}</Text>
    </View>
    <View style={[styles.switch, on && { backgroundColor: color }]}>
      <View style={[styles.knob, on && { transform: [{ translateX: 18 }] }]} />
    </View>
  </Pressable>
);

const styles = StyleSheet.create({
  container: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 1000 },

  // Mini player
  bar: { marginHorizontal: 8, marginBottom: 6, borderRadius: 18, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  miniRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 8, paddingTop: 8, gap: 2 },
  miniOpen: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 4 },
  miniArt: { width: 44, height: 44, borderRadius: 10 },
  miniTitle: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  miniArtist: { color: 'rgba(255,255,255,0.66)', fontSize: 12.5, marginTop: 1 },
  miniBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  miniPlay: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', marginLeft: 4 },
  miniTimes: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 6, gap: 10 },
  miniClock: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontVariant: ['tabular-nums'] },
  badge: { position: 'absolute', top: 2, right: 0, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  scrub: { flex: 1, height: 22, justifyContent: 'center' },
  scrubTrack: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' },
  scrubFill: { height: 3, borderRadius: 2 },
  scrubBubble: { position: 'absolute', bottom: 18, marginLeft: -22, width: 44, paddingVertical: 3, borderRadius: 8, backgroundColor: '#fff', alignItems: 'center' },
  scrubBubbleText: { color: '#0b0c10', fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
  compact: { alignSelf: 'flex-end', marginRight: 10, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 4, padding: 6, paddingBottom: 12, borderRadius: 24, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)' },
  compactArt: { width: 40, height: 40, borderRadius: 12 },
  compactProgress: { position: 'absolute', left: 10, right: 10, bottom: -4 },

  // Tray
  tray: { marginHorizontal: 8, marginBottom: 6, borderRadius: 20, overflow: 'hidden' },
  trayShell: { flex: 1, padding: 14, gap: 10 },
  trayHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  trayKicker: { fontSize: 11, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  trayStatus: { color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: '600' },
  trayVoteRow: { flexDirection: 'row', gap: 8 },
  trayVote: { flex: 1, height: 46, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  trayLike: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'transparent' },
  trayGrid: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'transparent' },
  tileText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },

  // Now Playing
  np: { ...StyleSheet.absoluteFillObject, zIndex: 2000, backgroundColor: '#0b0c10' },
  npGlow: { position: 'absolute', top: -SCREEN_W * 0.4, left: -SCREEN_W * 0.2, width: SCREEN_W * 1.4, height: SCREEN_W * 1.1, borderRadius: SCREEN_W, opacity: 0.35 },
  npTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, height: 56 },
  npIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  npIconSm: { position: 'absolute', right: 56, top: 6 },
  dot: { position: 'absolute', top: 9, right: 8, width: 8, height: 8, borderRadius: 4 },
  npBrand: { flex: 1, alignItems: 'center', gap: 2 },
  npCaption: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '600', maxWidth: SCREEN_W - 140 },
  npBody: { flex: 1, minHeight: 0 },
  stage: { height: COVER + 40, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  strip: { width: COVER, height: COVER },
  coverWrap: { width: COVER, height: COVER, borderRadius: 18, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 22, shadowOffset: { width: 0, height: 12 }, elevation: 14 },
  cover: { width: COVER, height: COVER, borderRadius: 18 },
  peek: { position: 'absolute', top: 0, opacity: 0.55 },
  halo: { position: 'absolute', left: -18, top: -18, width: COVER + 36, height: COVER + 36, borderRadius: 34 },
  line: { height: 46, justifyContent: 'center', paddingHorizontal: 22, marginTop: 6 },
  meta: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, gap: 12 },
  names: { flex: 1, minWidth: 0 },
  npTitle: { color: '#fff', fontSize: 23, fontWeight: '800', letterSpacing: -0.4 },
  npArtist: { color: 'rgba(255,255,255,0.75)', fontSize: 15.5, marginTop: 3 },
  serif: { fontStyle: 'italic', color: 'rgba(255,255,255,0.62)' },
  npLike: { alignItems: 'center', justifyContent: 'center', minWidth: 40 },
  npLikeCount: { color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '700', marginTop: 2 },
  hint: { alignItems: 'center' },
  hintText: { color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '600' },

  room: { flex: 1, minHeight: 0, paddingHorizontal: 16 },
  roomHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  roomArt: { width: 48, height: 48, borderRadius: 10 },
  roomTitle: { color: '#fff', fontSize: 16.5, fontWeight: '800' },
  roomArtist: { color: 'rgba(255,255,255,0.7)', fontSize: 13.5, marginTop: 2 },
  roomBody: { flex: 1, minHeight: 0 },

  deck: { paddingHorizontal: 20, paddingTop: 8, gap: 10 },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  mode: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  modeDot: { position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: 2 },
  skip: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center' },
  bigPlay: { width: 74, height: 74, borderRadius: 37, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  actions: { flexDirection: 'row', gap: 10 },
  vote: { flex: 1, height: 50, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  voteText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  share: { width: 50, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  tabs: { flexDirection: 'row', gap: 6, paddingTop: 2 },
  tab: { flex: 1, height: 40, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6 },
  tabOn: { backgroundColor: 'rgba(255,255,255,0.14)' },
  tabText: { color: '#fff', fontSize: 12.5, fontWeight: '700', flexShrink: 1 },

  // ⋯ sheet
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingHorizontal: 6, borderRadius: 12 },
  moreText: { color: '#fff', fontSize: 15.5, fontWeight: '600' },
  switches: { marginTop: 8, gap: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.15)', paddingTop: 10 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 6 },
  switchTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  switchSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  switch: { width: 44, height: 26, borderRadius: 13, padding: 2, backgroundColor: 'rgba(255,255,255,0.22)' },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff' },
});

export default Player;
