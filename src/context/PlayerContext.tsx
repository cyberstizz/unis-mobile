// src/context/PlayerContext.tsx
// ─────────────────────────────────────────────────────────────
// Mobile port of web src/context/playercontext.jsx (Dec 2026).
//
// The queue model is web's, exactly:
//   • The queue is the ONE place playback happens.
//   • requestPlay(song): plays now. Empty queue → it becomes the queue;
//     otherwise it slots in right after the current song and the rest of the
//     queue picks up after it. (Nov 30 2026: the "Play now / Add to queue"
//     prompt is gone; "Play next" and "Add to queue" live in the song menu.)
//   • requestPlayCollection({ tracks, playlist, startIndex, shuffle, title }):
//     a playlist plays now the same way — never replaces the queue. Its
//     entries carry origin { type:'playlist', name, batchId } so the queue
//     panel shows them as a group. queueCollection() appends one instead.
//   • Every entry has its own `qid` (the same song can be queued twice);
//     `id` stays the song id, which play counting relies on.
//   • next()/prev() skip songs on the user's Don't Play list and songs the
//     server says were removed. Repeat: off → all → one. No autoplay: when
//     the queue runs out the music stops (queueEnded) and the listener can
//     tap "Play similar music" (playSimilarNow).
//   • Every queue change confirms itself with a toast (FeedbackContext);
//     removals carry an Undo.
//   • The queue is saved per user (utils/queuePersistence, in deviceStore)
//     and restored paused when that user's session starts. Sign-out and an
//     expired session wipe it.
//
// Sound (Dec 2026): the native audio engine, same design as web.
//   • Two decks (utils/audioDeck.ts), native <Audio> elements mounted by
//     components/AudioDecks.tsx, both routed through one audio graph
//     (utils/audioGraph.ts). activeDeckRef is web's audioRef: the deck holding
//     the song on screen.
//   • utils/playbackEngine.ts levels every song, and runs Crossfade / Unis
//     Mix on the spare deck; when a blend makes the next song audible it
//     swaps the decks and calls advanceTo() (no reload).
//   • The lock screen, headphones and car controls drive the player
//     (utils/nowPlayingControls.ts). The sleep timer fades the active deck.
// ─────────────────────────────────────────────────────────────
import React, { createContext, useState, useContext, useEffect, useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { useAuth } from './AuthContext';
import { useFeedback } from './FeedbackContext';
import { saveQueueState, loadQueueState, clearAllQueueState, QueueState } from '../utils/queuePersistence';
import { loadAnalysis } from '../utils/songAnalysis';
import { songToTrack } from '../utils/songTrack';
import { onAppEvent, emitAppEvent } from '../utils/appEvents';
import { DECKS, Deck } from '../utils/audioDeck';
import { getContext } from '../utils/audioGraph';
import playbackEngine, { EngineHost } from '../utils/playbackEngine';
import { bindSleepMedia } from '../utils/sleepTimer';
import { showNowPlaying, hideNowPlaying, bindNowPlayingHandlers } from '../utils/nowPlayingControls';
import AudioDecks from '../components/AudioDecks';
import { createPlayerClock, PlayerClock } from '../utils/playerClock';

// ─── Types ──────────────────────────────────────────────────────────

/** Anything that can be played. Callers pass loose song objects. */
export interface MediaItem {
  id?: string;
  songId?: string;
  title?: string;
  artist?: string;
  artistName?: string;
  artistId?: string | null;
  url?: string | null;
  fileUrl?: string | null;
  artwork?: string | null;
  artworkUrl?: string | null;
  duration?: number;
  jurisdiction?: any;
  playlistItemId?: string;
  genre?: any;
  source?: string | null;
  type?: string;
  [key: string]: any;
}

/**
 * Where a queue entry came from. 'playlist': part of a playlist poured in;
 * 'autoplay': added by "Play similar music" (playlistId '' and no cover).
 */
export interface QueueOrigin {
  type: 'playlist' | 'autoplay';
  playlistId: string;
  name: string;
  coverUrl: string | null;
  batchId: string;
}

/** A queue entry: the song plus its own queue identity. */
export interface NormalizedTrack extends MediaItem {
  id: string;
  songId: string;
  qid: string;
  origin: QueueOrigin | null;
  title: string;
  artist: string;
  artwork: string;
  artworkUrl: string;
  url: string;
  fileUrl: string;
}

export interface TransformedPlaylist {
  id: string;
  playlistId: string;
  name: string;
  type?: string;
  visibility?: string;
  songCount?: number;
  followerCount?: number;
  coverImageUrl?: string | null;
  firstFourArtworks?: string[];
  creatorName?: string;
  creatorId?: string;
  updatedAt?: string;
  description?: string;
  tracks: NormalizedTrack[];
  [key: string]: any;
}

export interface PendingCollection {
  tracks: MediaItem[];
  origin: QueueOrigin | null;
  title: string;
  artwork: string | null;
  startTitle: string | null;
  shuffled: boolean;
}

export interface CollectionOptions {
  tracks: MediaItem[];
  playlist?: { playlistId?: string; id?: string; name?: string; coverUrl?: string | null } | null;
  startIndex?: number;
  shuffle?: boolean;
  /** Name for the toasts when there's no playlist (an artist's "play all" passes the artist's name). */
  title?: string | null;
}

/** A playlist owner's saved Unis Mix (GET /v1/playlists/{id}/mix). */
export interface PlaylistMix {
  enabled: boolean;
  transitions: { fromSongId: string; toSongId: string; style: string; bars: number; startShift: number }[];
  [k: string]: any;
}

export type MixOverride = { style: string; bars: number; startShift: number } | null;

export type RepeatMode = 'off' | 'all' | 'one';

interface PlayerContextType {
  // Playback state
  isPlaying: boolean;
  isExpanded: boolean;
  currentMedia: NormalizedTrack | null;
  /** Milliseconds. */
  position: number;
  /** Milliseconds. */
  duration: number;
  loading: boolean;
  isBuffering: boolean;
  repeatMode: RepeatMode;
  /** Set by prev() so the header logo can sway the other way: { dir: -1, at: ms }. */
  navDirectionRef: React.MutableRefObject<{ dir: number; at: number } | null>;
  /**
   * The live playback time in seconds, outside React state (utils/playerClock):
   * bars, labels and lyrics read it with useClock() and redraw on their own.
   */
  clock: PlayerClock;
  /** The deck holding the song on screen (web: audioRef). */
  activeDeckRef: React.MutableRefObject<Deck>;
  /** The player fills onOutgoingFinished: a blend made the outgoing song count as played to the end. */
  engineCallbacksRef: React.MutableRefObject<{ onOutgoingFinished: ((item: any) => void) | null }>;

  // Queue state
  queue: NormalizedTrack[];
  currentIndex: number;
  queueSource: string | null;
  isShuffled: boolean;
  /** True when playback stopped because the queue ran out. */
  queueEnded: boolean;

  // Library
  playlists: TransformedPlaylist[];
  followedPlaylists: TransformedPlaylist[];
  showPlaylistManager: boolean;
  blockedSongIds: Set<string>;
  isTrackBlocked: (track: any) => boolean;
  loadBlockedSongs: () => Promise<void>;

  // Playback controls
  playMedia: (media: MediaItem, newQueue?: MediaItem[], source?: string | null) => void;
  requestPlay: (song: MediaItem) => void;
  requestPlayCollection: (opts: CollectionOptions) => void;
  queueCollection: (opts: CollectionOptions) => void;
  togglePlayPause: () => Promise<void>;
  next: () => void;
  prev: () => void;
  seekTo: (positionMs: number) => Promise<void>;
  cycleRepeat: () => void;
  playSimilarNow: () => Promise<void>;
  /** The saved position to resume at after a restart, once: { currentTime } in seconds, or null. */
  consumePendingResume: () => { currentTime: number } | null;

  // Queue ops
  playQueueIndex: (index: number) => void;
  playNext: (song: MediaItem, origin?: QueueOrigin | null) => void;
  playLater: (song: MediaItem, origin?: QueueOrigin | null) => void;
  removeFromQueue: (index: number) => void;
  removeQueueItems: (qids: string[]) => void;
  moveQueueItemsNext: (qids: string[]) => void;
  reorderQueue: (fromIndexOrQueue: number | NormalizedTrack[], toIndex?: number) => void;
  moveQueueItem: (fromIndex: number, toIndex: number) => void;
  clearQueue: (opts?: { silent?: boolean }) => Promise<void>;
  toggleShuffle: () => void;
  saveQueueAsPlaylist: (name: string) => Promise<string | undefined>;

  // Unis Mix (playlist transitions)
  playlistMixes: Map<string, PlaylistMix>;
  reloadPlaylistMix: (playlistId: string) => void;
  mixOverrideFor: (a: NormalizedTrack | null | undefined, b: NormalizedTrack | null | undefined) => MixOverride;

  // UI
  toggleExpand: () => void;
  setExpanded: (v: boolean) => void;
  openPlaylistManager: () => void;
  closePlaylistManager: () => void;

  clearPlayer: () => Promise<void>;

  // Playlist CRUD
  createPlaylist: (name: string, type?: string, options?: { visibility?: string; description?: string | null; jurisdictionId?: string | null; coverImageUrl?: string | null }) => Promise<void>;
  addToPlaylist: (playlistId: string, track: MediaItem) => Promise<void>;
  removeFromPlaylist: (playlistId: string, playlistItemId: string) => Promise<void>;
  reorderPlaylist: (playlistId: string, newOrderedTracks: { playlistItemId?: string }[]) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  updatePlaylist: (playlistId: string, updates: any) => Promise<void>;
  updatePlaylistName: (playlistId: string, newName: string) => Promise<void>;
  loadPlaylist: (playlist: any) => Promise<void>;
  refreshPlaylists: () => Promise<void>;

  // Following + community
  loadFollowedPlaylists: () => Promise<void>;
  loadPlaylistDetails: (playlistId: string) => Promise<TransformedPlaylist | null>;
  followPlaylist: (playlistId: string) => Promise<void>;
  unfollowPlaylist: (playlistId: string) => Promise<void>;
  suggestSong: (playlistId: string, songId: string) => Promise<any>;
  voteOnSuggestion: (playlistId: string, itemId: string, voteType: string) => Promise<any>;
  blockSong: (songId: string) => Promise<void>;
  unblockSong: (songId: string) => Promise<void>;
}

const PlayerContext = createContext<PlayerContextType | undefined>(undefined);

export const usePlayer = (): PlayerContextType => {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used within PlayerProvider');
  return ctx;
};

// ─── Helpers ────────────────────────────────────────────────────────

const newQid = () => `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function fisherYatesShuffle<T>(array: T[]): T[] {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

/** Any loose song object → a queue entry with absolute URLs and a fresh qid. */
const toQueueItem = (track: MediaItem, origin: QueueOrigin | null = null): NormalizedTrack => {
  const id = (track.songId || track.id) as string;
  const art = buildUrl(track.artworkUrl || track.artwork || null) || '';
  const url = buildUrl(track.url || track.fileUrl || null) || '';
  const jurisdiction = typeof track.jurisdiction === 'object' && track.jurisdiction ? track.jurisdiction.name : track.jurisdiction;
  const genre = typeof track.genre === 'object' && track.genre ? track.genre.name : track.genre;
  return {
    ...track,
    id,
    songId: id,
    qid: newQid(),
    origin,
    title: track.title || 'Untitled',
    artist: track.artist || track.artistName || '',
    artwork: art,
    artworkUrl: art,
    url,
    fileUrl: url,
    jurisdiction,
    genre,
  };
};

const ensureQid = (track: any): NormalizedTrack =>
  track && track.qid ? track : { ...track, qid: newQid(), origin: track?.origin ?? null };

// Upgrades a saved queue whose entries lack qids. If anything lacks one, the
// shuffle "original order" can't be matched back reliably, so it's reset to
// the current order (shuffle off). The listener keeps every song and their
// place in the queue.
function migrateRestoredQueue(restored: QueueState | null): QueueState | null {
  if (!restored) return null;
  const queue = Array.isArray(restored.queue) ? restored.queue : [];
  const original = Array.isArray(restored.originalQueue) ? restored.originalQueue : [];
  const allHaveQids = queue.every((t) => t && t.qid) && original.every((t) => t && t.qid);
  if (allHaveQids) return restored;

  const upgraded = queue.map(ensureQid);
  const idx = Math.min(Math.max(restored.currentIndex ?? 0, 0), Math.max(upgraded.length - 1, 0));
  return {
    ...restored,
    queue: upgraded,
    originalQueue: upgraded,
    isShuffled: false,
    currentIndex: idx,
    currentMedia: upgraded[idx] ?? restored.currentMedia ?? null,
  };
}

// What requestPlayCollection / queueCollection pour into the queue.
// Returns null when nothing in `tracks` can play.
function buildCollection({ tracks, playlist, startIndex = 0, shuffle = false, title = null }: CollectionOptions): PendingCollection | null {
  const playable = (tracks || []).filter((t) => t && (t.url || t.fileUrl));
  if (playable.length === 0) return null;

  const from = Math.max(0, Math.min(startIndex, playable.length - 1));
  const ordered = shuffle ? fisherYatesShuffle(playable) : playable.slice(from);

  const origin: QueueOrigin | null = playlist
    ? {
        type: 'playlist',
        playlistId: (playlist.playlistId || playlist.id) as string,
        name: playlist.name || 'Playlist',
        coverUrl: playlist.coverUrl || null,
        batchId: newQid(),
      }
    : null;

  return {
    tracks: ordered,
    origin,
    title: playlist?.name || title || 'Playlist',
    artwork: playlist?.coverUrl || ordered[0]?.artworkUrl || ordered[0]?.artwork || null,
    // Set only when the user tapped a specific row ("play from here").
    startTitle: !shuffle && from > 0 ? ordered[0]?.title || null : null,
    shuffled: shuffle,
  };
}

const quoted = (title?: string | null, fallback = 'Song') => (title ? `“${title}”` : fallback);
const songsWord = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

const transformSummary = (pl: any): TransformedPlaylist => ({
  id: pl.playlistId,
  playlistId: pl.playlistId,
  name: pl.name,
  type: pl.type || 'personal',
  visibility: pl.visibility || 'private',
  songCount: pl.songCount || 0,
  followerCount: pl.followerCount || 0,
  coverImageUrl: pl.coverImageUrl,
  creatorName: pl.creatorName,
  creatorId: pl.creatorId,
  firstFourArtworks: pl.firstFourArtworks || [],
  updatedAt: pl.updatedAt,
  tracks: [],
});

/** Full playlist response → tracks with absolute URLs (web normalizePlaylistResponse). */
const normalizePlaylistResponse = (data: any): TransformedPlaylist | null => {
  if (!data) return null;
  return {
    ...data,
    id: data.playlistId,
    playlistId: data.playlistId,
    tracks: (data.tracks || []).map((t: any) => {
      const art = buildUrl(t.artworkUrl) || '';
      const url = buildUrl(t.fileUrl) || '';
      return {
        ...t,
        id: t.songId,
        songId: t.songId,
        qid: t.playlistItemId || t.songId,
        origin: null,
        title: t.title,
        artist: t.artistName,
        artworkUrl: art,
        artwork: art,
        fileUrl: url,
        url,
      };
    }),
  };
};

type RemovedEntry = { item: NormalizedTrack; index: number };

// ─── Provider ───────────────────────────────────────────────────────

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, authLoaded } = useAuth();
  const userId = user?.userId ?? null;
  const feedback = useFeedback();

  const [isExpanded, setIsExpanded] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentMedia, setCurrentMedia] = useState<NormalizedTrack | null>(null);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);

  const [queue, setQueue] = useState<NormalizedTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [queueSource, setQueueSource] = useState<string | null>(null);
  const [isShuffled, setIsShuffled] = useState(false);
  const [originalQueue, setOriginalQueue] = useState<NormalizedTrack[]>([]);
  const [queueEnded, setQueueEnded] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');

  const [playlists, setPlaylists] = useState<TransformedPlaylist[]>([]);
  const [followedPlaylists, setFollowedPlaylists] = useState<TransformedPlaylist[]>([]);
  const [blockedSongIds, setBlockedSongIds] = useState<Set<string>>(() => new Set());
  const [removedSongIds, setRemovedSongIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [showPlaylistManager, setShowPlaylistManager] = useState(false);

  // The deck holding the song on screen. The engine moves it to the other
  // deck when a blend hands the next song over.
  const activeDeckRef = useRef<Deck>(DECKS[0]);
  const [clock] = useState(() => createPlayerClock());
  const engineCallbacksRef = useRef<{ onOutgoingFinished: ((item: any) => void) | null }>({ onOutgoingFinished: null });
  const loadSeq = useRef(0);
  // Bumped whenever a transition should (re)start audio for currentMedia.
  const [playToken, setPlayToken] = useState(0);
  const repeatModeRef = useRef<RepeatMode>('off');
  repeatModeRef.current = repeatMode;
  const nextRef = useRef<() => void>(() => {});
  const navDirectionRef = useRef<{ dir: number; at: number } | null>(null);

  // Position in ms, outside state, for the saved queue (state updates twice a
  // second and would re-save the queue each time).
  const positionRef = useRef(0);
  positionRef.current = position;

  // ─── Queue persistence ─────────────────────────────────────────
  // Saving starts only after this user's saved queue has been read, so the
  // empty starting state can never overwrite it.
  const canSaveRef = useRef(false);
  const pendingResumeRef = useRef<{ currentTime: number } | null>(null);
  const lastUserRef = useRef<string | null>(null);

  const consumePendingResume = useCallback(() => {
    const pending = pendingResumeRef.current;
    pendingResumeRef.current = null;
    return pending;
  }, []);

  const snapshotQueueState = useCallback(
    (): Partial<QueueState> => ({
      queue,
      originalQueue,
      currentIndex,
      currentMedia,
      queueSource,
      isShuffled,
      repeatMode,
      currentTime: positionRef.current / 1000,
    }),
    [queue, originalQueue, currentIndex, currentMedia, queueSource, isShuffled, repeatMode],
  );

  // Debounced write: drag-to-reorder fires continuously.
  useEffect(() => {
    if (!canSaveRef.current || !userId) return undefined;
    const timer = setTimeout(() => saveQueueState(userId, snapshotQueueState()), 500);
    return () => clearTimeout(timer);
  }, [snapshotQueueState, userId]);

  // Flush right away when the app goes to the background (the system may
  // close it there), so the last changes and the position aren't lost.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && canSaveRef.current && userId) saveQueueState(userId, snapshotQueueState());
    });
    return () => sub.remove();
  }, [snapshotQueueState, userId]);

  // ─── The live clock ────────────────────────────────────────────
  // Read straight from the playing deck ten times a second while music plays
  // (the deck's own reports come four times a second), so lyrics and the
  // waveform move smoothly. Paused, it holds still.
  useEffect(() => {
    if (!isPlaying) {
      clock.set(activeDeckRef.current.src ? activeDeckRef.current.currentTime : positionRef.current / 1000);
      return undefined;
    }
    const id = setInterval(() => {
      const deck = activeDeckRef.current;
      if (deck.src) clock.set(deck.currentTime);
    }, 100);
    return () => clearInterval(id);
  }, [isPlaying, clock]);

  // ─── Audio engine start-up ─────────────────────────────────────
  // The graph (and the playback audio session) starts with the player; the
  // sleep timer is told which deck to fade.
  useEffect(() => {
    getContext();
    bindSleepMedia(() => activeDeckRef.current);
    return () => { DECKS.forEach((d) => d.unload()); };
  }, []);

  // ─── Library loading ───────────────────────────────────────────
  const loadUserPlaylists = useCallback(async () => {
    try {
      setLoading(true);
      const res = await axiosInstance.get('/v1/playlists/mine');
      setPlaylists((res.data || []).map(transformSummary));
    } catch (error) {
      console.error('Failed to load playlists:', error);
      setPlaylists([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadFollowedPlaylists = useCallback(async () => {
    try {
      const res = await axiosInstance.get('/v1/playlists/following');
      setFollowedPlaylists((res.data || []).map(transformSummary));
    } catch (error) {
      console.error('Failed to load followed playlists:', error);
      setFollowedPlaylists([]);
    }
  }, []);

  const loadBlockedSongs = useCallback(async () => {
    try {
      const res = await axiosInstance.get('/v1/playlists/blocked-songs');
      const ids = (res.data || []).map((b: any) => b.songId || b.song?.songId || b.id).filter(Boolean);
      setBlockedSongIds(new Set(ids));
    } catch (error) {
      // Leave the existing list alone — a blip must not un-block anything.
      console.error('Failed to load blocked songs:', error);
    }
  }, []);

  // Fired by the song screen the moment the user toggles "Don't Play".
  useEffect(() => onAppEvent('blocked-songs-changed', () => { loadBlockedSongs(); }), [loadBlockedSongs]);

  // ─── Audio core (the decks) ────────────────────────────────────
  /** Stop everything: any blend ends, both decks let go of their songs. */
  const unload = useCallback(async () => {
    playbackEngine.onUserJump();
    DECKS.forEach((d) => d.unload());
  }, []);

  const handleLoadError = useCallback(
    async (media: NormalizedTrack) => {
      const songId = media?.id;
      if (!songId) return;
      const failed = () =>
        feedback.error(`Couldn’t play ${quoted(media.title, 'this song')}. Check your connection and try again.`, {
          id: 'player-play-error',
        });
      try {
        const res = await axiosInstance.get(`/v1/media/song/${songId}`);
        if (!res.data?.removed) { failed(); return; }
      } catch (err: any) {
        if (err?.response?.status !== 404) { failed(); return; }
      }
      feedback.info(`${quoted(media.title, 'A song in your queue')} is no longer on Unis — skipped`);
      setRemovedSongIds((prev) => (prev.has(songId) ? prev : new Set(prev).add(songId)));
    },
    [feedback],
  );

  // Deck events → player state. Only the active deck speaks: after a blend
  // swaps the decks, the outgoing song's outro is ignored.
  const lastPosSetRef = useRef(0);
  useEffect(() => {
    const offs: (() => void)[] = [];
    DECKS.forEach((deck) => {
      const live = () => activeDeckRef.current === deck;
      offs.push(deck.on('time', (s: number) => {
        if (!live()) return;
        const ms = Math.round(s * 1000);
        positionRef.current = ms;
        // State twice a second is plenty for the bars and labels.
        const now = Date.now();
        if (now - lastPosSetRef.current >= 450) {
          lastPosSetRef.current = now;
          setPosition(ms);
        }
      }));
      offs.push(deck.on('load', () => {
        if (!live()) return;
        const d = deck.duration;
        if (Number.isFinite(d) && d > 0) setDuration(Math.round(d * 1000));
      }));
      offs.push(deck.on('play', () => { if (live()) { setIsPlaying(true); } }));
      offs.push(deck.on('pause', () => {
        if (!live()) return;
        setIsPlaying(false);
        setIsBuffering(false);
        playbackEngine.onPause();
      }));
      offs.push(deck.on('waiting', () => { if (live()) setIsBuffering(true); }));
      offs.push(deck.on('playing', () => { if (live()) setIsBuffering(false); }));
      offs.push(deck.on('ended', () => {
        if (!live()) return;
        if (repeatModeRef.current === 'one') {
          deck.seekTo(0);
          deck.play().catch(() => {});
          return;
        }
        setIsPlaying(false);
        nextRef.current();
      }));
    });
    return () => offs.forEach((off) => off());
  }, []);

  // Load + play whenever a transition asks for it (playToken). A blend's
  // handoff never comes through here: advanceTo() moves the queue without a
  // token, because the engine already has that song playing.
  useEffect(() => {
    if (playToken === 0) return;
    const media = currentMedia;
    const deck = activeDeckRef.current;
    if (playbackEngine.consumeHandoff(media)) return;
    const seq = ++loadSeq.current;
    playbackEngine.onTrackChange();
    if (!media || !media.url) {
      deck.unload();
      return;
    }
    // A queue restored after a restart resumes where it was left, once.
    const resume = consumePendingResume();
    const startSec = resume && resume.currentTime > 0 ? resume.currentTime : 0;
    positionRef.current = Math.round(startSec * 1000);
    clock.set(startSec);
    setPosition(positionRef.current);
    setDuration(0);
    setIsBuffering(true);
    deck
      .load(media.url)
      .then(() => {
        if (seq !== loadSeq.current) return undefined;
        const d = deck.duration;
        if (Number.isFinite(d) && d > 0) setDuration(Math.round(d * 1000));
        if (startSec > 0) {
          // Guard against a song that got shorter (re-encoded upload).
          deck.seekTo(Number.isFinite(d) && d > 1 ? Math.min(startSec, d - 1) : startSec);
        }
        return deck.play();
      })
      .then(() => {
        if (seq !== loadSeq.current) return;
        setIsPlaying(true);
        playbackEngine.onTrackChange();   // levels the new song now that it's routed
      })
      .catch((error: any) => {
        if (seq !== loadSeq.current) return;
        if (error?.message === 'replaced' || error?.message === 'unloaded') return;
        console.error('Failed to load track:', error?.message || error);
        setIsPlaying(false);
        setIsBuffering(false);
        emitAppEvent('playback-failed'); // the header logo shakes (web: the media 'error' event)
        handleLoadError(media);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playToken]);

  const go = useCallback((index: number, item: NormalizedTrack | null) => {
    setCurrentIndex(index);
    setCurrentMedia(item);
    setPlayToken((t) => t + 1);
  }, []);

  /** Resume the current song (load it first if nothing is loaded). */
  const resumeCurrent = useCallback(async () => {
    const deck = activeDeckRef.current;
    if (!deck.src) {
      setPlayToken((t) => t + 1);
      return;
    }
    if (deck.paused) {
      try {
        await deck.play();
        setIsPlaying(true);
      } catch (err) {
        console.error('Play failed:', err);
      }
    }
  }, []);

  // ─── Blocked / removed ─────────────────────────────────────────
  const isTrackBlocked = useCallback(
    (track: any) => {
      if (!track) return false;
      const id = track.id || track.songId;
      return blockedSongIds.has(id) || removedSongIds.has(id);
    },
    [blockedSongIds, removedSongIds],
  );

  // ─── Transport ─────────────────────────────────────────────────
  // next() governs QUEUE ADVANCEMENT only (skip button, song ended). A song
  // the user explicitly chooses still plays even if blocked.
  const next = useCallback(() => {
    if (queue.length === 0) return;
    let idx = currentIndex + 1;
    while (idx < queue.length && isTrackBlocked(queue[idx])) idx++;

    if (idx >= queue.length) {
      if (repeatMode === 'all') {
        let wrapped = 0;
        while (wrapped <= currentIndex && isTrackBlocked(queue[wrapped])) wrapped++;
        if (wrapped > currentIndex || wrapped >= queue.length) {
          setIsPlaying(false);
          return;
        }
        go(wrapped, queue[wrapped]);
        return;
      }
      // The end of the queue: the music stops here.
      setIsPlaying(false);
      setQueueEnded(true);
      return;
    }
    go(idx, queue[idx]);
  }, [queue, currentIndex, repeatMode, isTrackBlocked, go]);
  nextRef.current = next;

  // A new song clears the "end of your queue" state.
  useEffect(() => {
    if (currentMedia) setQueueEnded(false);
  }, [currentMedia]);

  const prev = useCallback(() => {
    if (queue.length === 0) return;
    // Like the lock-screen rule on web: more than 3s in restarts the song.
    if (position > 3000 && activeDeckRef.current.src) {
      playbackEngine.onUserJump();
      activeDeckRef.current.seekTo(0);
      positionRef.current = 0;
      clock.set(0);
      setPosition(0);
      return;
    }
    let idx = currentIndex;
    let steps = 0;
    do {
      idx = (idx - 1 + queue.length) % queue.length;
      steps++;
    } while (isTrackBlocked(queue[idx]) && steps < queue.length);
    if (isTrackBlocked(queue[idx])) return;
    navDirectionRef.current = { dir: -1, at: Date.now() };
    go(idx, queue[idx]);
  }, [queue, currentIndex, isTrackBlocked, go, position]);

  const togglePlayPause = useCallback(async () => {
    const deck = activeDeckRef.current;
    if (!deck.src) {
      // Nothing loaded (restored queue, or after an error) — load the current entry.
      if (currentMedia) setPlayToken((t) => t + 1);
      return;
    }
    if (deck.paused) {
      try {
        await deck.play();
        setIsPlaying(true);
      } catch (err) {
        console.error('Play failed:', err);
      }
    } else {
      deck.pause();
      setIsPlaying(false);
      playbackEngine.onPause();   // a blend in progress finishes at once
    }
  }, [currentMedia]);

  const seekTo = useCallback(async (positionMs: number) => {
    const ms = Math.max(0, positionMs);
    playbackEngine.onUserJump();
    activeDeckRef.current.seekTo(ms / 1000);
    positionRef.current = ms;
    clock.set(ms / 1000);
    setPosition(ms);
  }, [clock]);

  const cycleRepeat = useCallback(() => {
    const nextMode: RepeatMode = repeatModeRef.current === 'off' ? 'all' : repeatModeRef.current === 'all' ? 'one' : 'off';
    setRepeatMode(nextMode);
    feedback.info(nextMode === 'all' ? 'Repeating your queue' : nextMode === 'one' ? 'Repeating this song' : 'Repeat off', {
      id: 'player-repeat',
    });
  }, [feedback]);

  // ─── Unis Mix: playlists' saved transitions ────────────────────
  // Fetched once per session for every playlist in the queue. The Mix editor
  // emits 'playlist-mix-changed' ({ playlistId }) after a save.
  const [mixes, setMixes] = useState<Map<string, PlaylistMix>>(() => new Map());
  const mixRequestedRef = useRef<Set<string>>(new Set());
  const loadMix = useCallback((playlistId: string, force = false) => {
    if (!playlistId || (!force && mixRequestedRef.current.has(playlistId))) return;
    mixRequestedRef.current.add(playlistId);
    axiosInstance
      .get(`/v1/playlists/${playlistId}/mix`)
      .then((res) => setMixes((m) => new Map(m).set(playlistId, res.data)))
      .catch(() => setMixes((m) => new Map(m).set(playlistId, { enabled: false, transitions: [] })));
  }, []);
  useEffect(() => {
    const ids = new Set(queue.filter((t) => t?.origin?.type === 'playlist').map((t) => (t.origin as QueueOrigin).playlistId));
    ids.forEach((id) => loadMix(id));
  }, [queue, loadMix]);
  useEffect(
    () => onAppEvent('playlist-mix-changed', (detail) => {
      const id = detail?.playlistId;
      if (id) loadMix(id, true);
    }),
    [loadMix],
  );

  /** A playlist owner's saved transition between two queue items, or null (Auto). */
  const overrideFor = useCallback(
    (a: NormalizedTrack | null | undefined, b: NormalizedTrack | null | undefined): MixOverride => {
      const oa = a?.origin;
      const ob = b?.origin;
      if (!oa || oa.type !== 'playlist' || !ob || oa.batchId !== ob.batchId) return null;
      const mix = mixes.get(oa.playlistId);
      if (!mix?.enabled) return null;
      const from = a?.id || a?.songId;
      const to = b?.id || b?.songId;
      const t = (mix.transitions || []).find((x) => x.fromSongId === from && x.toSongId === to);
      return t ? { style: t.style, bars: t.bars, startShift: t.startShift } : null;
    },
    [mixes],
  );

  // The server's measurements (loudness, tempo, waveform) for what's coming up.
  useEffect(() => {
    if (queue.length) loadAnalysis(queue.slice(Math.max(0, currentIndex - 1), currentIndex + 40));
  }, [queue, currentIndex]);

  // ─── Sound engine host ─────────────────────────────────────────
  /** The song next() would play, without moving: { item, index } or null. */
  const peekNext = useCallback((): { item: NormalizedTrack; index: number } | null => {
    if (queue.length === 0 || repeatMode === 'one') return null;
    let idx = currentIndex + 1;
    while (idx < queue.length && isTrackBlocked(queue[idx])) idx++;
    if (idx < queue.length) return { item: queue[idx], index: idx };
    if (repeatMode === 'all') {
      let w = 0;
      while (w <= currentIndex && isTrackBlocked(queue[w])) w++;
      if (w >= currentIndex || w >= queue.length) return null;
      return { item: queue[w], index: w };
    }
    return null;
  }, [queue, currentIndex, repeatMode, isTrackBlocked]);

  /** Move to what peekNext() returned, without reloading (the engine already plays it). */
  const advanceTo = (target: { item: any; index: number }) => {
    if (!target?.item) return;
    setQueueEnded(false);
    setCurrentIndex(target.index);
    setCurrentMedia(queue[target.index]);
  };

  // Read through a ref, so the engine always sees the current queue.
  const engineHostRef = useRef<EngineHost | null>(null);
  engineHostRef.current = {
    getCurrent: () => currentMedia,
    getQueueItems: () => queue,
    peekNext,
    advanceTo,
    overrideFor,
    isRepeatOne: () => repeatMode === 'one',
    onOutgoingFinished: (item) => engineCallbacksRef.current.onOutgoingFinished?.(item),
  };
  useEffect(() => { playbackEngine.attach(activeDeckRef, engineHostRef); }, []);

  // After a blend hands the next song over, the queue moved without a reload:
  // pick up the incoming deck's state.
  useEffect(() => {
    const deck = activeDeckRef.current;
    if (!currentMedia || !deck.src || deck.src !== currentMedia.url) return;
    const d = deck.duration;
    if (Number.isFinite(d) && d > 0) setDuration(Math.round(d * 1000));
    positionRef.current = Math.round(deck.currentTime * 1000);
    clock.set(deck.currentTime);
    setPosition(positionRef.current);
    setIsPlaying(!deck.paused);
  }, [currentMedia]);

  // ─── Queue engine ──────────────────────────────────────────────
  const playQueueIndex = useCallback((index: number) => {
    const item = queue[index];
    if (!item) return;
    go(index, item);
  }, [queue, go]);

  /**
   * Pour a collection of tracks into the queue.
   *   mode 'empty' → the queue was empty; the collection becomes the queue
   *   mode 'now'   → insert right after the current song and start playing
   *   mode 'end'   → append after everything already queued
   */
  const insertCollection = useCallback(
    (collection: PendingCollection, mode: 'empty' | 'now' | 'end') => {
      const items = (collection?.tracks || []).map((t) => toQueueItem(t, collection.origin));
      if (items.length === 0) return;

      // A specific row the user tapped plays even if it's on their Don't Play
      // list. Otherwise start at the first track they haven't blocked.
      let first = 0;
      if (!collection.startTitle) {
        const i = items.findIndex((t) => !isTrackBlocked(t));
        first = i >= 0 ? i : 0;
      }

      if (mode === 'empty' || queue.length === 0) {
        setQueue(items);
        setOriginalQueue(items);
        setIsShuffled(false);
        setQueueSource(null);
        go(first, items[first]);
        return;
      }

      if (mode === 'now') {
        const insertAt = Math.min(currentIndex + 1, queue.length);
        const nq = [...queue];
        nq.splice(insertAt, 0, ...items);
        setQueue(nq);
        setOriginalQueue(isShuffled ? [...originalQueue, ...items] : nq);
        const target = insertAt + first;
        go(target, nq[target]);
        return;
      }

      setQueue((p) => [...p, ...items]);
      setOriginalQueue((p) => [...p, ...items]);
    },
    [queue, originalQueue, currentIndex, isShuffled, isTrackBlocked, go],
  );

  /**
   * Play one song now.
   *   Empty queue          → it becomes the queue and plays.
   *   Already the current  → resumes if paused, otherwise keeps playing.
   *   Something queued     → it plays now, slotted in right after the current
   *                          song. The rest of the queue picks up after it.
   */
  const requestPlay = useCallback(
    (song: MediaItem) => {
      if (!song) return;
      if (queue.length === 0) {
        const item = toQueueItem(song, null);
        setQueue([item]);
        setOriginalQueue([item]);
        setIsShuffled(false);
        setQueueSource(null);
        go(0, item);
        return;
      }

      const sid = song.songId || song.id;
      const cur = currentMedia;
      if (cur && sid && String(cur.songId || cur.id) === String(sid) && (cur.type || 'song') === (song.type || 'song')) {
        resumeCurrent();
        return;
      }

      const hadUpcoming = currentIndex < queue.length - 1;
      const item = toQueueItem(song, null);
      const insertAt = Math.min(currentIndex + 1, queue.length);
      const nq = [...queue];
      nq.splice(insertAt, 0, item);
      setQueue(nq);
      setOriginalQueue(isShuffled ? [...originalQueue, item] : nq);
      go(insertAt, item);
      if (hadUpcoming) feedback.info(`Playing ${quoted(song.title)} · your queue picks up after it`);
    },
    [queue, currentIndex, currentMedia, originalQueue, isShuffled, go, resumeCurrent, feedback],
  );

  /**
   * Play a playlist now (or the rest of one, from a tapped row). Same rules
   * as one song: it slots in right after the current song and the queue
   * picks up after it. Nothing is wiped.
   */
  const requestPlayCollection = useCallback(
    (opts: CollectionOptions) => {
      const collection = buildCollection(opts);
      if (!collection) return;

      if (queue.length === 0) {
        insertCollection(collection, 'empty');
        return;
      }

      const hadUpcoming = currentIndex < queue.length - 1;
      insertCollection(collection, 'now');
      feedback.success(
        hadUpcoming
          ? `Playing ${quoted(collection.title, 'playlist')} · your queue picks up after it`
          : `Playing ${quoted(collection.title, 'playlist')}`,
      );
    },
    [queue.length, currentIndex, insertCollection, feedback],
  );

  /**
   * "Add to queue" for a whole playlist or release (its ⋯ menu): append it
   * after everything already queued. With nothing queued it simply plays.
   */
  const queueCollection = useCallback(
    (opts: CollectionOptions) => {
      const collection = buildCollection({ ...opts, startIndex: 0, shuffle: false });
      if (!collection) return;

      if (queue.length === 0) {
        insertCollection(collection, 'empty');
        feedback.success(`Playing ${quoted(collection.title, 'playlist')}`);
        return;
      }

      insertCollection(collection, 'end');
      feedback.success(`Added ${quoted(collection.title, 'playlist')} to your queue · ${songsWord(collection.tracks.length)}`);
    },
    [queue.length, insertCollection, feedback],
  );

  /** End of the queue: "Play similar music", only when the listener taps it. */
  const playSimilarNow = useCallback(async () => {
    const last = currentMedia || queue[queue.length - 1];
    const seed = last?.id || last?.songId;
    if (!seed) return;
    try {
      const res = await axiosInstance.get(`/v1/media/song/${seed}/recommended?limit=12`);
      const batchId = newQid();
      const origin: QueueOrigin = { type: 'autoplay', playlistId: '', name: 'Similar music', coverUrl: null, batchId };
      const items = (Array.isArray(res.data) ? res.data : [])
        .map((song: any) => songToTrack(song, 'autoplay'))
        .filter((t: any) => t && t.url && !isTrackBlocked(t))
        .slice(0, 8)
        .map((t: any) => toQueueItem(t, origin));
      if (!items.length) {
        feedback.info('No similar songs yet', { id: 'player-similar' });
        return;
      }
      const start = queue.length;
      setQueue((q) => [...q, ...items]);
      setOriginalQueue((o) => [...o, ...items]);
      setQueueEnded(false);
      go(start, items[0]);
      feedback.success('Playing similar music', { id: 'player-similar' });
    } catch {
      feedback.error('Couldn’t load similar music. Try again.', { id: 'player-similar' });
    }
  }, [currentMedia, queue, isTrackBlocked, go, feedback]);

  /** Legacy entry point. Jumps to a queued entry, or plays a song now. */
  const playMedia = useCallback(
    (media: MediaItem, newQueue: MediaItem[] = [], sourceName: string | null = null) => {
      if (!media) return;
      if (newQueue.length > 0) {
        const items = newQueue.map((t) => toQueueItem(t, null));
        const found = items.findIndex((t) => t.id === (media.songId || media.id));
        const startIdx = found >= 0 ? found : 0;
        setQueue(items);
        setOriginalQueue(items);
        setIsShuffled(false);
        setQueueSource(sourceName);
        go(startIdx, items[startIdx]);
        return;
      }
      let idx = media.qid ? queue.findIndex((t) => t.qid === media.qid) : -1;
      if (idx < 0) idx = queue.findIndex((t) => t.id === (media.songId || media.id));
      if (idx >= 0) {
        go(idx, queue[idx]);
        return;
      }
      requestPlay(media);
    },
    [queue, go, requestPlay],
  );

  // Functional updates, so several calls in a row each build on the last.
  const playNext = useCallback(
    (song: MediaItem, origin: QueueOrigin | null = null) => {
      if (!song) return;
      const item = toQueueItem(song, origin);
      const insertInto = (list: NormalizedTrack[]) => {
        const nq = [...list];
        nq.splice(Math.min(currentIndex + 1, list.length), 0, item);
        return nq;
      };
      setQueue(insertInto);
      setOriginalQueue((p) => (isShuffled ? [...p, item] : insertInto(p)));
      feedback.success(`${quoted(song.title)} plays next`);
    },
    [currentIndex, isShuffled, feedback],
  );

  const playLater = useCallback(
    (song: MediaItem, origin: QueueOrigin | null = null) => {
      if (!song) return;
      const item = toQueueItem(song, origin);
      setQueue((p) => [...p, item]);
      setOriginalQueue((p) => [...p, item]);
      feedback.success(`Added ${quoted(song.title)} to your queue`);
    },
    [feedback],
  );

  // Always the latest queue state, for actions that run later from a toast
  // button (Undo) or act on several entries at once.
  const latestQueueRef = useRef<{ queue: NormalizedTrack[]; currentIndex: number; isShuffled: boolean }>({
    queue: [],
    currentIndex: 0,
    isShuffled: false,
  });
  latestQueueRef.current = { queue, currentIndex, isShuffled };

  /**
   * Remove entries by qid and return them with the positions they held, so
   * the removal can be undone. The playing entry is never removed.
   */
  const removeQueueEntries = useCallback(
    (qids: string[]): RemovedEntry[] => {
      const drop = new Set(qids || []);
      const current = queue[currentIndex];
      if (current) drop.delete(current.qid);
      if (drop.size === 0) return [];
      const removed: RemovedEntry[] = [];
      queue.forEach((t, i) => { if (drop.has(t.qid)) removed.push({ item: t, index: i }); });
      const nq = queue.filter((t) => !drop.has(t.qid));
      const newIndex = current ? nq.findIndex((t) => t.qid === current.qid) : 0;
      setQueue(nq);
      setOriginalQueue((p) => p.filter((t) => !drop.has(t.qid)));
      setCurrentIndex(newIndex >= 0 ? newIndex : 0);
      return removed;
    },
    [queue, currentIndex],
  );

  /** Put removed entries back where they were (Undo). A double tap is safe. */
  const restoreQueueEntries = useCallback((entries: RemovedEntry[]) => {
    const { queue: q, currentIndex: ci, isShuffled: shuffled } = latestQueueRef.current;
    const have = new Set(q.map((t) => t.qid));
    const back = (entries || [])
      .filter((e) => e?.item?.qid && !have.has(e.item.qid))
      .sort((a, b) => a.index - b.index);
    if (back.length === 0) return;
    const current = q[ci];
    const nq = [...q];
    back.forEach(({ item, index }) => nq.splice(Math.min(index, nq.length), 0, item));
    setQueue(nq);
    setOriginalQueue((p) => (shuffled ? [...p, ...back.map((e) => e.item)] : nq));
    const newIndex = current ? nq.findIndex((t) => t.qid === current.qid) : 0;
    setCurrentIndex(newIndex >= 0 ? newIndex : 0);
  }, []);

  // The queue panel's remove actions, with an Undo toast. (Automatic clean-ups
  // use removeQueueEntries directly so they can't announce themselves.)
  const removeQueueItems = useCallback(
    (qids: string[]) => {
      const removed = removeQueueEntries(qids);
      if (removed.length === 0) return;
      const undo = { action: { label: 'Undo', onClick: () => restoreQueueEntries(removed) } };
      if (removed.length === 1) feedback.success(`Removed ${quoted(removed[0].item.title)} from your queue`, undo);
      else feedback.success(`Removed ${songsWord(removed.length)} from your queue`, undo);
    },
    [removeQueueEntries, restoreQueueEntries, feedback],
  );

  /** Move several entries to play right after the current song, keeping their order (select mode's "Play next"). */
  const moveQueueItemsNext = useCallback(
    (qids: string[]) => {
      const { queue: q, currentIndex: ci, isShuffled: shuffled } = latestQueueRef.current;
      const current = q[ci];
      const pick = new Set(qids || []);
      if (current) pick.delete(current.qid);
      const moving = q.filter((t) => pick.has(t.qid));
      if (moving.length === 0) return;
      const rest = q.filter((t) => !pick.has(t.qid));
      const at = current ? rest.findIndex((t) => t.qid === current.qid) + 1 : 0;
      const nq = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
      setQueue(nq);
      if (!shuffled) setOriginalQueue(nq);
      const newIndex = current ? nq.findIndex((t) => t.qid === current.qid) : 0;
      setCurrentIndex(newIndex >= 0 ? newIndex : 0);
      feedback.success(moving.length === 1 ? `${quoted(moving[0].title)} plays next` : `${songsWord(moving.length)} play next`);
    },
    [feedback],
  );

  const removeFromQueue = useCallback(
    (index: number) => {
      const item = queue[index];
      if (item) removeQueueItems([item.qid]);
    },
    [queue, removeQueueItems],
  );

  const applyOrder = useCallback(
    (nq: NormalizedTrack[]) => {
      const current = queue[currentIndex];
      setQueue(nq);
      if (!isShuffled) setOriginalQueue(nq);
      const newIndex = current ? nq.findIndex((t) => t.qid === current.qid) : -1;
      setCurrentIndex(newIndex >= 0 ? newIndex : 0);
    },
    [queue, currentIndex, isShuffled],
  );

  const moveQueueItem = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= queue.length || toIndex >= queue.length) return;
      const nq = [...queue];
      const [moved] = nq.splice(fromIndex, 1);
      nq.splice(toIndex, 0, moved);
      applyOrder(nq);
    },
    [queue, applyOrder],
  );

  /** reorderQueue(newQueue) like web, or reorderQueue(from, to) like the old mobile API. */
  const reorderQueue = useCallback(
    (fromOrQueue: number | NormalizedTrack[], toIndex?: number) => {
      if (Array.isArray(fromOrQueue)) applyOrder(fromOrQueue);
      else if (typeof toIndex === 'number') moveQueueItem(fromOrQueue, toIndex);
    },
    [applyOrder, moveQueueItem],
  );

  const clearQueue = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      const hadSongs = queue.length > 0;
      loadSeq.current++;
      await unload();
      setQueue([]);
      setOriginalQueue([]);
      setCurrentIndex(0);
      setCurrentMedia(null);
      setQueueSource(null);
      setIsShuffled(false);
      setIsPlaying(false);
      setPosition(0);
      setDuration(0);
      if (hadSongs && !silent) feedback.success('Queue cleared');
    },
    [queue.length, unload, feedback],
  );

  const toggleShuffle = useCallback(() => {
    const current = queue[currentIndex];
    if (isShuffled) {
      setQueue(originalQueue);
      setIsShuffled(false);
      const newIndex = current ? originalQueue.findIndex((t) => t.qid === current.qid) : -1;
      setCurrentIndex(newIndex >= 0 ? newIndex : 0);
      feedback.info('Shuffle off', { id: 'player-shuffle' });
    } else {
      const rest = queue.filter((_, i) => i !== currentIndex);
      setOriginalQueue(queue);
      setQueue(current ? [current, ...fisherYatesShuffle(rest)] : fisherYatesShuffle(rest));
      setIsShuffled(true);
      setCurrentIndex(0);
      feedback.info('Shuffle on', { id: 'player-shuffle' });
    }
  }, [queue, currentIndex, isShuffled, originalQueue, feedback]);

  const saveQueueAsPlaylist = useCallback(
    async (name: string) => {
      if (queue.length === 0) throw new Error('Queue is empty');
      const createRes = await axiosInstance.post('/v1/playlists', { name });
      const newPlaylistId = createRes.data?.playlistId;
      let failed = 0;
      for (const track of queue) {
        const songId = track.songId || track.id;
        if (!songId) continue;
        try {
          await axiosInstance.post(`/v1/playlists/${newPlaylistId}/tracks`, { songId });
        } catch (err: any) {
          // A song queued twice is rejected as a duplicate — expected, not a failure.
          const data = err?.response?.data;
          const msg = typeof data === 'string' ? data : data?.message || '';
          if (!msg.includes('already in')) failed += 1;
        }
      }
      if (failed > 0) feedback.error(`${songsWord(failed)} couldn’t be added to “${name}”`);
      await loadUserPlaylists();
      return newPlaylistId;
    },
    [queue, feedback, loadUserPlaylists],
  );

  // ─── Lock screen, headphones, car ──────────────────────────────
  // Shown when a song is on, updated on song / state / seek changes (the
  // system moves the progress itself in between).
  const controlsRef = useRef({ togglePlayPause, next, prev, seekTo, isPlaying });
  controlsRef.current = { togglePlayPause, next, prev, seekTo, isPlaying };
  useEffect(() => bindNowPlayingHandlers({
    play: () => { if (!controlsRef.current.isPlaying) controlsRef.current.togglePlayPause(); },
    pause: () => { if (controlsRef.current.isPlaying) controlsRef.current.togglePlayPause(); },
    next: () => controlsRef.current.next(),
    prev: () => controlsRef.current.prev(),
    seekTo: (s) => controlsRef.current.seekTo(s * 1000),
  }), []);

  const nowPlayingSeekRef = useRef(0);
  useEffect(() => {
    if (!currentMedia) { hideNowPlaying(); return; }
    showNowPlaying({
      title: currentMedia.title,
      artist: currentMedia.artist,
      artwork: currentMedia.artworkUrl || null,
      duration: duration > 0 ? duration / 1000 : undefined,
      elapsed: positionRef.current / 1000,
      playing: isPlaying,
    });
    // A seek (position jumped) is sent once, below.
    nowPlayingSeekRef.current = positionRef.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMedia, isPlaying, duration]);
  useEffect(() => {
    if (!currentMedia) return;
    // Readings come about twice a second, so a jump of over 2.5 s is a seek.
    const jumped = Math.abs(position - nowPlayingSeekRef.current) > 2500;
    nowPlayingSeekRef.current = position;
    if (!jumped) return;
    showNowPlaying({
      title: currentMedia.title,
      artist: currentMedia.artist,
      artwork: currentMedia.artworkUrl || null,
      duration: duration > 0 ? duration / 1000 : undefined,
      elapsed: position / 1000,
      playing: isPlaying,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position]);

  // ─── Removed songs: skip + drop ────────────────────────────────
  useEffect(() => {
    if (removedSongIds.size === 0) return;
    const currentId = currentMedia?.id;
    if (currentId && removedSongIds.has(currentId)) {
      next();
      return;
    }
    const stale = queue.filter((t) => removedSongIds.has(t.id)).map((t) => t.qid);
    if (stale.length > 0) removeQueueEntries(stale);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [removedSongIds, currentMedia]);

  // ─── Session lifecycle ─────────────────────────────────────────
  const clearPlayer = useCallback(async () => {
    loadSeq.current++;
    await unload();
    hideNowPlaying();
    setCurrentMedia(null);
    setQueue([]);
    setOriginalQueue([]);
    setCurrentIndex(0);
    setQueueSource(null);
    setIsShuffled(false);
    setQueueEnded(false);
    setIsPlaying(false);
    setIsBuffering(false);
    setIsExpanded(false);
    setPosition(0);
    setDuration(0);
    setPlaylists([]);
    setFollowedPlaylists([]);
    setBlockedSongIds(new Set());
    setShowPlaylistManager(false);
  }, [unload]);

  // Sign-in: load the library and bring back this user's saved queue (paused).
  // Sign-out or an expired session: stop, clear everything, and wipe the
  // saved queue so the next account on this phone never sees it.
  useEffect(() => {
    if (!authLoaded) return;
    const prevUser = lastUserRef.current;
    lastUserRef.current = userId;

    if (prevUser && !userId) {
      canSaveRef.current = false;
      pendingResumeRef.current = null;
      clearPlayer();
      clearAllQueueState();
      return;
    }

    if (userId && userId !== prevUser) {
      loadUserPlaylists();
      loadFollowedPlaylists();
      loadBlockedSongs();

      const restored = migrateRestoredQueue(loadQueueState(userId));
      if (restored && restored.queue.length) {
        setQueue(restored.queue);
        setOriginalQueue(restored.originalQueue);
        setCurrentIndex(restored.currentIndex);
        setCurrentMedia(restored.currentMedia);
        setQueueSource(restored.queueSource);
        setIsShuffled(restored.isShuffled);
        setRepeatMode(restored.repeatMode);
        if (restored.currentTime > 0) {
          pendingResumeRef.current = { currentTime: restored.currentTime };
          setPosition(Math.round(restored.currentTime * 1000));
        }
      }
      canSaveRef.current = true;
    }
  }, [authLoaded, userId, clearPlayer, loadUserPlaylists, loadFollowedPlaylists, loadBlockedSongs]);

  // ─── Playlist CRUD ─────────────────────────────────────────────
  const loadPlaylistDetails = useCallback(async (playlistId: string) => {
    try {
      const res = await axiosInstance.get(`/v1/playlists/${playlistId}`);
      return normalizePlaylistResponse(res.data);
    } catch (error) {
      console.error('Failed to load playlist details:', error);
      return null;
    }
  }, []);

  const createPlaylist = async (
    name: string,
    type = 'personal',
    options: { visibility?: string; description?: string | null; jurisdictionId?: string | null; coverImageUrl?: string | null } = {},
  ) => {
    await axiosInstance.post('/v1/playlists', {
      name,
      type,
      visibility: options.visibility || 'private',
      description: options.description || null,
      jurisdictionId: options.jurisdictionId || null,
      coverImageUrl: options.coverImageUrl || null,
    });
    await loadUserPlaylists();
  };

  const addToPlaylist = async (playlistId: string, track: MediaItem) => {
    const songId = track.songId || track.id;
    await axiosInstance.post(`/v1/playlists/${playlistId}/tracks`, { songId });
    await loadUserPlaylists();
  };

  const removeFromPlaylist = async (playlistId: string, playlistItemId: string) => {
    await axiosInstance.delete(`/v1/playlists/${playlistId}/tracks/${playlistItemId}`);
    await loadUserPlaylists();
  };

  const reorderPlaylist = async (playlistId: string, newOrderedTracks: { playlistItemId?: string }[]) => {
    const orderedIds = newOrderedTracks.map((t) => t.playlistItemId).filter(Boolean);
    await axiosInstance.put(`/v1/playlists/${playlistId}/reorder`, orderedIds);
    await loadUserPlaylists();
  };

  const deletePlaylist = async (playlistId: string) => {
    await axiosInstance.delete(`/v1/playlists/${playlistId}`);
    await loadUserPlaylists();
  };

  const updatePlaylist = async (playlistId: string, updates: any) => {
    const payload = typeof updates === 'string' ? { name: updates } : updates;
    await axiosInstance.put(`/v1/playlists/${playlistId}`, payload);
    await loadUserPlaylists();
  };

  const followPlaylist = async (playlistId: string) => {
    await axiosInstance.post(`/v1/playlists/${playlistId}/follow`);
    await loadFollowedPlaylists();
  };

  const unfollowPlaylist = async (playlistId: string) => {
    await axiosInstance.delete(`/v1/playlists/${playlistId}/follow`);
    await loadFollowedPlaylists();
  };

  const suggestSong = async (playlistId: string, songId: string) => {
    const res = await axiosInstance.post(`/v1/playlists/${playlistId}/suggest`, { songId });
    return res.data;
  };

  const voteOnSuggestion = async (playlistId: string, itemId: string, voteType: string) => {
    const res = await axiosInstance.post(`/v1/playlists/${playlistId}/tracks/${itemId}/vote`, { voteType });
    return res.data;
  };

  const blockSong = async (songId: string) => {
    await axiosInstance.post('/v1/playlists/blocked-songs', { songId });
    setBlockedSongIds((p) => new Set(p).add(songId));
  };

  const unblockSong = async (songId: string) => {
    await axiosInstance.delete(`/v1/playlists/blocked-songs/${songId}`);
    setBlockedSongIds((p) => {
      const n = new Set(p);
      n.delete(songId);
      return n;
    });
  };

  /** Pours a playlist into the queue (never replaces it). */
  const loadPlaylist = async (pl: any) => {
    if (!pl) return;
    const full = pl.tracks && pl.tracks.length > 0 ? pl : await loadPlaylistDetails(pl.playlistId || pl.id);
    if (!full || !full.tracks || full.tracks.length === 0) return;
    requestPlayCollection({
      tracks: full.tracks,
      playlist: {
        playlistId: full.playlistId || full.id,
        name: full.name,
        coverUrl: full.coverImageUrl ? buildUrl(full.coverImageUrl) : null,
      },
    });
  };

  const openPlaylistManager = useCallback(() => {
    setShowPlaylistManager(true);
    if (userId && playlists.length === 0 && !loading) {
      loadUserPlaylists();
      loadFollowedPlaylists();
    }
  }, [userId, playlists.length, loading, loadUserPlaylists, loadFollowedPlaylists]);

  const value: PlayerContextType = {
    isPlaying,
    isExpanded,
    currentMedia,
    position,
    duration,
    loading,
    isBuffering,
    repeatMode,
    navDirectionRef,
    clock,
    activeDeckRef,
    engineCallbacksRef,

    queue,
    currentIndex,
    queueSource,
    isShuffled,
    queueEnded,

    playlists,
    followedPlaylists,
    showPlaylistManager,
    blockedSongIds,
    isTrackBlocked,
    loadBlockedSongs,

    playMedia,
    requestPlay,
    requestPlayCollection,
    queueCollection,
    togglePlayPause,
    next,
    prev,
    seekTo,
    cycleRepeat,
    playSimilarNow,
    consumePendingResume,

    playQueueIndex,
    playNext,
    playLater,
    removeFromQueue,
    removeQueueItems,
    moveQueueItemsNext,
    reorderQueue,
    moveQueueItem,
    clearQueue,
    toggleShuffle,
    saveQueueAsPlaylist,

    playlistMixes: mixes,
    reloadPlaylistMix: (id) => loadMix(id, true),
    mixOverrideFor: overrideFor,

    toggleExpand: () => setIsExpanded((v) => !v),
    setExpanded: setIsExpanded,
    openPlaylistManager,
    closePlaylistManager: () => setShowPlaylistManager(false),

    clearPlayer,

    createPlaylist,
    addToPlaylist,
    removeFromPlaylist,
    reorderPlaylist,
    deletePlaylist,
    updatePlaylist,
    updatePlaylistName: (id, name) => updatePlaylist(id, { name }),
    loadPlaylist,
    refreshPlaylists: loadUserPlaylists,

    loadFollowedPlaylists,
    loadPlaylistDetails,
    followPlaylist,
    unfollowPlaylist,
    suggestSong,
    voteOnSuggestion,
    blockSong,
    unblockSong,
  };

  return (
    <PlayerContext.Provider value={value}>
      <AudioDecks />
      {children}
    </PlayerContext.Provider>
  );
};

export default PlayerContext;
