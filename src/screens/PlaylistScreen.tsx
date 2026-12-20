// src/screens/PlaylistScreen.tsx — mobile port of web src/playlistPage.jsx
// (v2 + v3 "poster front", Nov 2026; Unis Mix, Dec 2026).
//
//   • Poster front: the cover runs edge to edge and melts into a colour taken
//     from it; the page under it takes that colour, darkened so it never
//     glows (useArtworkPalette). No cover: the first four songs make a 2×2
//     mosaic. Empty: the listener's theme colour.
//   • Never lose the playing song: a Now playing chip and the bar's line jump
//     to its row.
//   • Find in playlist + Sort sit right above the songs. Reordering (row ⋯ →
//     Move up / Move down) only works in Custom order with no filter, so what
//     you move is what's saved.
//   • The bar that follows you (FollowBar): cover, name, Shuffle, and Play
//     once the page's own Play has scrolled away.
//   • Unis Mix: the owner turns Mix on; a chip between songs names each
//     transition ("Bass swap · 4 bars · Auto"); tapping it opens the Mix
//     editor sheet (components/MixEditor).
//
// How it relates to the queue:
//   • Play (and tapping any row) POURS the playlist into the queue right after
//     the current song. It never replaces the queue. "Add to queue" for the
//     whole playlist is in the ⋯ menu.
//   • Row ⋯ (or a long-press) opens the shared song menu, plus Remove from
//     playlist (and Move up / down) for the owner.
//   • Once a playlist is playing, Play becomes pause/resume, and tapping a row
//     jumps to that song inside the copy already in the queue.
//   • Editing this page changes the saved playlist; editing the queue never
//     touches the playlist.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import Svg, { Path } from 'react-native-svg';
import {
  ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Check, ChevronDown, EyeOff, Globe, Heart, ImagePlus, Link2, ListMusic, ListPlus, Lock,
  MoreHorizontal, Music, Pause, Pencil, Play, Search, Share2, Shuffle, ThumbsDown, ThumbsUp, Trash2, X,
} from 'lucide-react-native';
import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { shareUrl } from '../utils/shareLink';
import { openShareSheet } from '../utils/shareCode';
import { emitAppEvent } from '../utils/appEvents';
import { loadAnalysis, getAnalysis, getAnalysisRecord, subscribeAnalysis } from '../utils/songAnalysis';
import { planTransition, planLabel } from '../utils/mixPlanner';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix as mixColor, rgba } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import useArtworkPalette from '../hooks/useArtworkPalette';
import SongMenu, { songMenuLongPress } from '../components/SongMenu';
import MixEditor from '../components/MixEditor';
import FollowBar, { useFollowBar } from '../components/FollowBar';
import AdSlot from '../components/AdSlot';
import Sheet from '../components/ui/Sheet';
import { Eq } from '../components/feed/FeedSections';
import { SERIF } from '../components/ui/kit';

const MIX_ON: any = { transitions: 'mix', mixReleases: true };
const MixIcon: React.FC<{ size?: number; color?: string }> = ({ size = 14, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M19 12a5 5 0 11-10 0 5 5 0 0110 0zM15 12a5 5 0 11-10 0 5 5 0 0110 0z" fill="none" stroke={color} strokeWidth={2.2} /></Svg>
);

const toSeconds = (d: any) => {
  let sec = Number(d);
  if (!d || Number.isNaN(sec)) return 0;
  if (sec > 3600) sec /= 1000;
  return sec;
};
const formatTrackTime = (d: any) => {
  const sec = toSeconds(d);
  return sec ? `${Math.floor(sec / 60)}:${Math.floor(sec % 60).toString().padStart(2, '0')}` : '';
};
const formatTotal = (tracks: any[]) => {
  const total = Math.round(tracks.reduce((s, t) => s + toSeconds(t.duration), 0));
  if (!total) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} hr ${m} min`;
  if (m > 0) return s ? `${m} min ${s} sec` : `${m} min`;
  return `${s} sec`;
};
const formatTimeAgo = (dateStr?: string) => {
  if (!dateStr) return '';
  const mins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};
const normalizeTrack = (track: any) => ({
  ...track,
  id: track.songId || track.id,
  songId: track.songId || track.id,
  playlistItemId: track.playlistItemId,
  title: track.title || 'Untitled',
  artist: track.artistName || track.artist || 'Unknown Artist',
  artistName: track.artistName || track.artist || 'Unknown Artist',
  artworkUrl: buildUrl(track.artworkUrl),
  artwork: buildUrl(track.artworkUrl),
  fileUrl: buildUrl(track.fileUrl),
  url: buildUrl(track.fileUrl),
  duration: track.duration || 0,
  upvotes: track.upvotes || 0,
  downvotes: track.downvotes || 0,
  status: track.status || 'active',
});
const SORTS = [{ id: 'custom', label: 'Custom order' }, { id: 'title', label: 'Title' }, { id: 'artist', label: 'Artist' }, { id: 'added', label: 'Recently added' }];

export default function PlaylistScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const playlistId: string = route.params?.playlistId;
  const t = useUnisTheme();
  const { width } = useWindowDimensions();
  const lift = useBottomBarLift();
  const { user } = useAuth();
  const feedback = useFeedback();
  const {
    loadPlaylistDetails, requestPlayCollection, queueCollection, requestPlay, playQueueIndex, queue, currentMedia, isPlaying, togglePlayPause,
    removeFromPlaylist, reorderPlaylist, updatePlaylist, deletePlaylist, followPlaylist, unfollowPlaylist, voteOnSuggestion,
  } = usePlayer();

  const [playlist, setPlaylist] = useState<any>(null);
  const [tracks, setTracks] = useState<any[]>([]);
  const [pending, setPending] = useState<any[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [section, setSection] = useState<'tracks' | 'suggestions' | 'activity'>('tracks');
  const [activities, setActivities] = useState<any[]>([]);
  const [activityLoaded, setActivityLoaded] = useState(false);
  const [coverError, setCoverError] = useState(false);
  const [headerMenu, setHeaderMenu] = useState(false);
  const [sortMenu, setSortMenu] = useState(false);
  const [songMenu, setSongMenu] = useState<any>(null);
  const [confirmRemove, setConfirmRemove] = useState<any>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editVisibility, setEditVisibility] = useState('private');
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('custom');
  const [mix, setMix] = useState<any>(null);
  const [editPair, setEditPair] = useState<number | null>(null);
  const [, bumpAnalysis] = useState(0);
  const bar = useFollowBar();
  const rowY = useRef<Record<string, number>>({});
  const listY = useRef(0);
  const showToast = useCallback((msg: string, kind: 'success' | 'info' | 'error' = 'success') => (feedback as any)[kind](msg), [feedback]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setStatus('loading');
      setSection('tracks');
      setActivities([]);
      setActivityLoaded(false);
      setCoverError(false);
      setConfirmRemove(null);
      const data: any = await loadPlaylistDetails(playlistId);
      if (cancelled) return;
      if (!data) { setStatus('unavailable'); return; }
      const all = (data.tracks || []).map(normalizeTrack);
      setPlaylist(data);
      setTracks(all.filter((x: any) => x.status === 'active'));
      setPending([]);
      setStatus('ready');
      if (data.type === 'community') {
        try {
          const res = await axiosInstance.get(`/v1/playlists/${data.playlistId || playlistId}/pending`);
          if (!cancelled) setPending((res.data || []).map(normalizeTrack));
        } catch (err) { console.error('Failed to load suggestions:', err); }
      }
    })();
    return () => { cancelled = true; };
  }, [playlistId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pid = playlist?.playlistId || playlist?.id || playlistId;
  const isOwner = !!(playlist?.isOwner ?? playlist?.owner);
  useEffect(() => {
    if (!playlist) return undefined;
    let off = false;
    axiosInstance.get(`/v1/playlists/${pid}/mix`)
      .then((res) => {
        if (off) return;
        const d = res?.data;
        setMix(d && typeof d === 'object' && !Array.isArray(d) ? d : { enabled: false, transitions: [], canEdit: false });
      })
      .catch(() => { if (!off) setMix({ enabled: false, transitions: [], canEdit: false }); });
    return () => { off = true; };
  }, [playlist?.playlistId, playlistId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => subscribeAnalysis(() => bumpAnalysis((n) => n + 1)), []);
  useEffect(() => { if (mix?.enabled && tracks.length) loadAnalysis(tracks); }, [mix?.enabled, tracks]);

  const isFollowing = !!(playlist?.isFollowing ?? playlist?.following);
  const isCommunity = playlist?.type === 'community';
  const isOfficial = playlist?.type === 'official';
  const canFollow = !!user && !isOwner && playlist?.visibility !== 'private';
  const coverUrl = playlist?.coverImageUrl && !coverError ? buildUrl(playlist.coverImageUrl) : null;
  const mosaic = useMemo(() => {
    const seen: string[] = [];
    for (const x of tracks) {
      if (x.artworkUrl && !seen.includes(x.artworkUrl)) seen.push(x.artworkUrl);
      if (seen.length === 4) break;
    }
    return seen;
  }, [tracks]);
  const heroImage = coverUrl || mosaic[0] || null;
  const palette = useArtworkPalette(heroImage);
  const deep = heroImage && palette.ready ? palette.deep : mixColor(t.primary, '#07090f', 0.72);
  const playable = useMemo(() => tracks.filter((x) => x.url || x.fileUrl), [tracks]);
  const playlistRef = useMemo(() => ({ playlistId: pid, name: playlist?.name || 'Playlist', coverUrl: coverUrl || mosaic[0] || null }), [pid, playlist?.name, coverUrl, mosaic]);
  const origin: any = (currentMedia as any)?.origin;
  const playingFromHere = !!(origin?.type === 'playlist' && origin.playlistId === pid);
  const currentItemId = playingFromHere ? (currentMedia as any).playlistItemId : null;
  const rowKey = (x: any) => String(x.playlistItemId || x.id);
  const totalLabel = formatTotal(tracks);
  const visibleTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = tracks.map((x, i) => ({ t: x, i }));
    if (q) list = list.filter(({ t: x }) => `${x.title} ${x.artist}`.toLowerCase().includes(q));
    if (sort === 'title') list = [...list].sort((a, b) => a.t.title.localeCompare(b.t.title));
    else if (sort === 'artist') list = [...list].sort((a, b) => a.t.artist.localeCompare(b.t.artist) || a.t.title.localeCompare(b.t.title));
    else if (sort === 'added') list = [...list].sort((a, b) => (Date.parse(b.t.addedAt) || 0) - (Date.parse(a.t.addedAt) || 0));
    return list;
  }, [tracks, query, sort]);
  const canMove = isOwner && sort === 'custom' && !query.trim();
  const currentTrack = currentItemId ? tracks.find((x) => x.playlistItemId === currentItemId) : null;
  const sortLabel = (SORTS.find((o) => o.id === sort) || SORTS[0]).label;

  const jumpToNowPlaying = () => {
    if (!currentItemId) return;
    const go = () => {
      const y = rowY.current[String(currentItemId)];
      if (y != null) bar.scrollRef.current?.scrollTo?.({ y: Math.max(0, listY.current + y - 200), animated: true });
    };
    const needsRender = section !== 'tracks' || !!query.trim();
    if (section !== 'tracks') setSection('tracks');
    if (query.trim()) setQuery('');
    if (needsRender) setTimeout(go, 120); else go();
  };

  const handleHeroPlay = () => {
    if (playingFromHere) { togglePlayPause(); return; }
    if (!playable.length) return;
    requestPlayCollection({ tracks: playable, playlist: playlistRef } as any);
  };
  const handleShufflePlay = () => { if (playable.length) requestPlayCollection({ tracks: playable, playlist: playlistRef, shuffle: true } as any); };

  // ★ UNIS MIX
  const mixOn = !!mix?.enabled;
  const showGaps = mixOn && section === 'tracks' && sort === 'custom' && !query.trim();
  const toggleMix = async () => {
    if (!isOwner) return;
    const next = !mixOn;
    setMix((m: any) => ({ ...(m || { transitions: [] }), enabled: next }));
    try {
      const res = await axiosInstance.put(`/v1/playlists/${pid}/mix`, { enabled: next });
      setMix(res.data);
      emitAppEvent('playlist-mix-changed', { playlistId: pid });
      showToast(next ? 'Mix on · songs blend into each other' : 'Mix off · your transitions are kept');
    } catch (err) {
      setMix((m: any) => ({ ...(m || {}), enabled: !next }));
      showToast(errorMessage(err, 'Couldn’t change the mix. Try again.'), 'error');
    }
  };
  const openTransition = (i: number) => { if (i >= 0 && i < tracks.length - 1) setEditPair(i); };
  const gapFor = (i: number) => {
    const a = tracks[i];
    const b = tracks[i + 1];
    if (!a || !b) return null;
    const saved = (mix?.transitions || []).find((x: any) => x.fromSongId === (a.songId || a.id) && x.toSongId === (b.songId || b.id));
    const ra: any = getAnalysisRecord(a);
    const rb: any = getAnalysisRecord(b);
    const plan = saved?.style === 'none' ? null : planTransition({
      a: getAnalysis(a), b: getAnalysis(b),
      durA: ra?.durationMs ? ra.durationMs / 1000 : (a.duration > 1000 ? a.duration / 1000 : 200),
      durB: rb?.durationMs ? rb.durationMs / 1000 : (b.duration > 1000 ? b.duration / 1000 : 200),
      settings: MIX_ON, override: saved && saved.style !== 'auto' ? { style: saved.style, bars: saved.bars, startShift: saved.startShift } : null,
    } as any);
    const label = plan ? planLabel(plan) : 'None';
    const sub = saved && saved.style !== 'auto' ? (isOwner ? 'You set this' : `Set by ${playlist?.creatorName || 'the owner'}`) : 'Auto';
    return { label, sub, isOwn: !!saved && saved.style !== 'auto' };
  };

  const handleRowPlay = (index: number) => {
    const track = tracks[index];
    if (!track) return;
    if (playingFromHere && currentItemId && currentItemId === track.playlistItemId) { togglePlayPause(); return; }
    if (playingFromHere) {
      const batch = origin.batchId;
      const qi = (queue as any[]).findIndex((q) => q.origin?.batchId === batch && q.playlistItemId === track.playlistItemId);
      if (qi >= 0) { playQueueIndex(qi); return; }
    }
    const startIndex = playable.indexOf(track);
    if (startIndex < 0) { showToast('This song is unavailable right now', 'info'); return; }
    requestPlayCollection({ tracks: playable, playlist: playlistRef, startIndex } as any);
  };

  const openSongMenu = (track: any) => setSongMenu({
    song: track, key: Date.now(), row: rowKey(track),
    origin: { type: 'playlist', playlistId: pid, name: playlistRef.name, coverUrl: playlistRef.coverUrl, batchId: `single-${track.playlistItemId || track.id}-${Date.now()}` },
  });
  const handleQueuePlaylist = () => {
    setHeaderMenu(false);
    if (!playable.length) { showToast('No playable songs in this playlist', 'info'); return; }
    queueCollection({ tracks: playable, playlist: playlistRef } as any);
  };

  const moveRow = async (track: any, d: number) => {
    const from = tracks.findIndex((x) => rowKey(x) === rowKey(track));
    const to = from + d;
    if (from < 0 || to < 0 || to >= tracks.length) return;
    const before = tracks;
    const after = [...tracks];
    const [moved] = after.splice(from, 1);
    after.splice(to, 0, moved);
    setTracks(after);
    try { await reorderPlaylist(pid, after); showToast('Order saved'); } catch { setTracks(before); showToast("Couldn't save the new order. Try again.", 'error'); }
  };
  const doRemove = async (track: any) => {
    setConfirmRemove(null);
    const before = tracks;
    setTracks((prev) => prev.filter((x) => rowKey(x) !== rowKey(track)));
    try {
      await removeFromPlaylist(pid, track.playlistItemId);
      setPlaylist((prev: any) => (prev ? { ...prev, songCount: Math.max(0, (prev.songCount || 1) - 1) } : prev));
      showToast(`Removed “${track.title}” from this playlist`);
    } catch {
      setTracks(before);
      showToast("Couldn't remove that song. Try again.", 'error');
    }
  };

  const handleFollow = async () => {
    const was = isFollowing;
    setPlaylist((prev: any) => ({ ...prev, isFollowing: !was, following: !was, followerCount: Math.max(0, (prev.followerCount || 0) + (was ? -1 : 1)) }));
    try {
      if (was) await unfollowPlaylist(pid); else await followPlaylist(pid);
      showToast(was ? `Removed “${playlist?.name || 'playlist'}” from your library` : `Added “${playlist?.name || 'playlist'}” to your library`);
    } catch {
      setPlaylist((prev: any) => ({ ...prev, isFollowing: was, following: was, followerCount: Math.max(0, (prev.followerCount || 0) + (was ? 1 : -1)) }));
      showToast(was ? "Couldn't remove it from your library. Try again." : "Couldn't add it to your library. Try again.", 'error');
    }
  };

  const sharePlaylist = () => {
    setHeaderMenu(false);
    openShareSheet({
      kind: 'playlist', id: pid, title: playlist?.name || 'Playlist', subtitle: playlist?.creatorName || '', artUrl: heroImage,
      blocked: playlist?.visibility === 'private' ? 'This playlist is private, so only you can open it. Make it unlisted or public in Edit details to share it.' : null,
    } as any);
  };
  const copyLink = async () => {
    setHeaderMenu(false);
    const url = await shareUrl('playlist', pid);
    try { await Clipboard.setStringAsync(url); showToast('Link copied'); } catch { showToast(`Copy this link: ${url}`, 'info'); }
  };
  const openEdit = () => {
    setHeaderMenu(false);
    setEditName(playlist.name || '');
    setEditDescription(playlist.description || '');
    setEditVisibility(playlist.visibility || 'private');
    setEditOpen(true);
  };
  const saveEdit = async () => {
    const updates: any = {};
    if (editName.trim() && editName.trim() !== playlist.name) updates.name = editName.trim();
    if (editDescription !== (playlist.description || '')) updates.description = editDescription;
    if (!isCommunity && editVisibility !== playlist.visibility) updates.visibility = editVisibility;
    if (!Object.keys(updates).length) { setEditOpen(false); showToast('No changes to save', 'info'); return; }
    setSaving(true);
    try {
      await updatePlaylist(pid, updates);
      setPlaylist((prev: any) => ({ ...prev, ...updates }));
      setEditOpen(false);
      showToast('Playlist details saved');
    } catch (error) {
      showToast(errorMessage(error, "Couldn't save your changes. Try again."), 'error');
    } finally {
      setSaving(false);
    }
  };
  const pickCover = async () => {
    setHeaderMenu(false);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: true, aspect: [1, 1] });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    if (a.fileSize && a.fileSize > 5 * 1024 * 1024) { showToast('Cover images must be under 5 MB. Pick a smaller one.', 'error'); return; }
    const ext = (a.uri.split('.').pop() || 'jpg').toLowerCase();
    setUploadingCover(true);
    try {
      const fd = new FormData();
      fd.append('cover', { uri: a.uri, name: a.fileName || `cover.${ext}`, type: a.mimeType || `image/${ext === 'png' ? 'png' : 'jpeg'}` } as any);
      const r = await axiosInstance.post(`/v1/playlists/${pid}/cover`, fd);
      setCoverError(false);
      setPlaylist((prev: any) => ({ ...prev, coverImageUrl: r.data.coverImageUrl }));
      showToast('Cover updated');
    } catch (error) {
      showToast(errorMessage(error, "Couldn't upload that image. Try again."), 'error');
    } finally {
      setUploadingCover(false);
    }
  };
  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deletePlaylist(pid);
      showToast(`Deleted “${playlist?.name || 'playlist'}”`);
      if (nav.canGoBack()) nav.goBack(); else openScreen('Playlists');
    } catch {
      setDeleting(false);
      setDeleteOpen(false);
      showToast("Couldn't delete the playlist. Try again.", 'error');
    }
  };
  const openSection = async (next: 'tracks' | 'suggestions' | 'activity') => {
    setSection(next);
    if (next === 'activity' && !activityLoaded) {
      try { const res = await axiosInstance.get(`/v1/playlists/${pid}/activity?page=0&size=30`); setActivities(res.data || []); } catch { setActivities([]); } finally { setActivityLoaded(true); }
    }
  };
  const handleVote = async (track: any, voteType: 'up' | 'down') => {
    if (!user) { showToast('Sign in to vote on suggestions', 'info'); return; }
    if (track.myVote === voteType) { showToast(`You already voted ${voteType === 'up' ? 'for' : 'against'} “${track.title}”`, 'info'); return; }
    try {
      const result = await voteOnSuggestion(pid, track.playlistItemId, voteType);
      if (result.status === 'active') {
        setPending((prev) => prev.filter((x) => x.playlistItemId !== track.playlistItemId));
        setTracks((prev) => [...prev, normalizeTrack({ ...track, ...result, status: 'active' })]);
        showToast(`Your vote put “${track.title}” in the playlist`);
      } else if (result.status === 'removed') {
        setPending((prev) => prev.filter((x) => x.playlistItemId !== track.playlistItemId));
        showToast(`Your vote took “${track.title}” off the suggestions`);
      } else {
        showToast(voteType === 'up' ? `Voted for “${track.title}”` : `Voted against “${track.title}”`);
        setPending((prev) => prev.map((x) => (x.playlistItemId === track.playlistItemId ? { ...x, upvotes: result.upvotes, downvotes: result.downvotes, myVote: voteType } : x)));
      }
    } catch (error) {
      showToast(errorMessage(error, "Couldn't record your vote. Try again."), 'error');
    }
  };
  const goBack = () => (nav.canGoBack() ? nav.goBack() : openScreen('Playlists'));

  if (status === 'loading') {
    return (
      <View style={styles.root}>
        <View style={[styles.sk, { height: width, borderRadius: 0 }]} />
        <View style={{ padding: 16, gap: 10 }}>{Array.from({ length: 6 }).map((_, i) => <View key={i} style={[styles.sk, { height: 56 }]} />)}</View>
      </View>
    );
  }
  if (status === 'unavailable' || !playlist) {
    return (
      <View style={[styles.root, styles.center, { padding: 24 }]}>
        <ListMusic size={34} color="rgba(255,255,255,0.7)" />
        <Text style={styles.unavTitle}>This playlist isn’t available</Text>
        <Text style={styles.muted}>It may be private, or it may have been deleted.</Text>
        <Pressable onPress={() => openScreen('Playlists')} style={[styles.pill, { marginTop: 14 }]}><Text style={styles.pillText}>Back to your library</Text></Pressable>
      </View>
    );
  }

  const typeLabel = isCommunity ? 'Community playlist' : isOfficial ? 'Official playlist' : 'Playlist';
  const showHeroPause = playingFromHere && isPlaying;
  const songsWord = `${tracks.length} song${tracks.length !== 1 ? 's' : ''}`;
  const barLine = [songsWord, playlist.creatorName].filter(Boolean).join(' · ');
  const posterH = width;
  const accent = mixColor(heroImage && palette.ready ? palette.glow : t.primary, '#ffffff', 0.45);
  const VisIcon = playlist.visibility === 'public' ? Globe : playlist.visibility === 'unlisted' ? EyeOff : Lock;

  const ownerActions = isOwner && songMenu ? [
    ...(canMove ? [
      { key: 'up', label: 'Move up', icon: <ArrowUp size={20} color="#fff" />, onSelect: (s: any) => moveRow(s, -1) },
      { key: 'down', label: 'Move down', icon: <ArrowDown size={20} color="#fff" />, onSelect: (s: any) => moveRow(s, 1) },
    ] : []),
    { key: 'remove', label: 'Remove from playlist', icon: <Trash2 size={20} color="#ff6b6b" />, danger: true, onSelect: (s: any) => setConfirmRemove(s) },
  ] : [];

  return (
    <View style={[styles.root, { backgroundColor: '#07090f' }]}>
      <FollowBar bar={bar} backdrop={heroImage}>
        <View style={styles.fbWho}>
          {heroImage ? <Image source={{ uri: heroImage }} style={styles.fbCover} /> : <View style={[styles.fbCover, styles.center, { backgroundColor: rgba(t.primary, 0.5) }]}><Music size={16} color="#fff" /></View>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.fbTitle} numberOfLines={1} onPress={bar.scrollToTop}>{playlist.name}</Text>
            {playingFromHere && currentTrack ? (
              <Pressable onPress={jumpToNowPlaying} style={styles.fbLine}>{isPlaying && <Eq on />}<Text style={styles.fbSub} numberOfLines={1}>{currentTrack.title} · Jump to it</Text></Pressable>
            ) : <Text style={styles.fbSub} numberOfLines={1}>{barLine}</Text>}
          </View>
        </View>
        <Pressable onPress={handleShufflePlay} disabled={!playable.length} style={styles.fbIcon} accessibilityLabel={`Shuffle ${playlist.name}`}><Shuffle size={18} color="#fff" /></Pressable>
        {bar.docked && (
          <Pressable onPress={handleHeroPlay} disabled={!playingFromHere && !playable.length} style={[styles.fbDock, { backgroundColor: t.primary }]} accessibilityLabel={showHeroPause ? 'Pause' : `Play ${playlist.name}`}>
            {showHeroPause ? <Pause size={16} color="#fff" fill="#fff" /> : <Play size={16} color="#fff" fill="#fff" style={{ marginLeft: 2 }} />}
          </Pressable>
        )}
      </FollowBar>

      <Animated.ScrollView ref={bar.scrollRef} onScroll={bar.onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: lift + 120 }} keyboardShouldPersistTaps="handled">
        <LinearGradient colors={[deep, '#07090f']} locations={[0.35, 1]} style={[StyleSheet.absoluteFill, { height: posterH * 2 }]} pointerEvents="none" />
        {/* ── POSTER FRONT ── */}
        <View style={{ height: posterH }} onLayout={bar.titleLayout}>
          {coverUrl ? <Image source={{ uri: coverUrl }} style={StyleSheet.absoluteFill} onError={() => setCoverError(true)} />
            : mosaic.length >= 4 ? (
              <View style={[StyleSheet.absoluteFill, { flexDirection: 'row', flexWrap: 'wrap' }]}>
                {mosaic.map((src) => <Image key={src} source={{ uri: src }} style={{ width: width / 2, height: posterH / 2 }} />)}
              </View>
            ) : mosaic.length > 0 ? <Image source={{ uri: mosaic[0] }} style={StyleSheet.absoluteFill} />
              : <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: rgba(t.primary, 0.35) }]}><Music size={88} color="rgba(255,255,255,0.7)" strokeWidth={1.4} /></View>}
          <LinearGradient colors={['rgba(7,9,15,0.45)', 'transparent', rgba(deep, 0.7), deep]} locations={[0, 0.25, 0.7, 1]} style={StyleSheet.absoluteFill} />
          <Pressable onPress={goBack} style={[styles.glass, { position: 'absolute', top: 12, left: 12 }]} accessibilityLabel="Back"><ArrowLeft size={19} color="#fff" /></Pressable>
          {isOwner && (
            <Pressable onPress={pickCover} disabled={uploadingCover} style={styles.coverChange}>
              <ImagePlus size={16} color="#fff" /><Text style={styles.coverChangeText}>{uploadingCover ? 'Uploading…' : 'Choose photo'}</Text>
            </Pressable>
          )}
          <View style={styles.posterText}>
            <View style={styles.kicker}>
              <Text style={styles.kickerType}>{typeLabel}</Text>
              {isCommunity && !!playlist.jurisdictionName && <Text style={styles.kickerPlace}>· {playlist.jurisdictionName}</Text>}
              {isOwner && !isCommunity && (
                <View style={styles.visChip}><VisIcon size={12} color="#fff" /><Text style={styles.visText}>{playlist.visibility === 'public' ? 'Public' : playlist.visibility === 'unlisted' ? 'Unlisted' : 'Private'}</Text></View>
              )}
            </View>
            <Text style={[styles.title, playlist.name.length > 24 && { fontSize: 34, lineHeight: 38 }]} numberOfLines={3}>{playlist.name}</Text>
          </View>
        </View>

        <View style={{ paddingHorizontal: 16 }}>
          {!!playlist.description && <Text style={styles.description}>{playlist.description}</Text>}
          <View style={styles.meta}>
            {!!playlist.creatorName && (
              <Pressable onPress={() => playlist.creatorId && openScreen('Listener', { userId: playlist.creatorId })} style={styles.creator}>
                {playlist.creatorPhotoUrl ? <Image source={{ uri: buildUrl(playlist.creatorPhotoUrl) || undefined }} style={styles.creatorImg} />
                  : <View style={[styles.creatorImg, styles.center, { backgroundColor: t.primary }]}><Text style={styles.creatorInitial}>{playlist.creatorName.charAt(0).toUpperCase()}</Text></View>}
                <Text style={styles.creatorName}>{playlist.creatorName}</Text>
              </Pressable>
            )}
            {playlist.followerCount > 0 && <Text style={styles.metaItem}>{playlist.followerCount.toLocaleString()} save{playlist.followerCount !== 1 ? 's' : ''}</Text>}
            <Text style={styles.metaItem}>{songsWord}{totalLabel ? `, ${totalLabel}` : ''}</Text>
          </View>

          {/* ── ACTION ROW ── */}
          <View style={styles.actions} onLayout={bar.playLayout}>
            {canFollow && (
              <Pressable onPress={handleFollow} style={[styles.ring, isFollowing && { borderColor: accent }]} accessibilityState={{ selected: isFollowing }} accessibilityLabel={isFollowing ? 'Remove from your library' : 'Save to your library'}>
                <Heart size={19} color={isFollowing ? accent : '#fff'} fill={isFollowing ? accent : 'none'} />
              </Pressable>
            )}
            {isOwner && <Pressable onPress={openEdit} style={styles.ring} accessibilityLabel="Edit details"><Pencil size={17} color="#fff" /></Pressable>}
            <Pressable onPress={sharePlaylist} style={styles.ring} accessibilityLabel="Share"><Share2 size={17} color="#fff" /></Pressable>
            {isOwner && tracks.length > 1 && (
              <Pressable onPress={toggleMix} style={[styles.mixPill, mixOn && { backgroundColor: t.primary, borderColor: t.primary }]} accessibilityState={{ selected: mixOn }}>
                <MixIcon size={15} /><Text style={styles.pillText}>Mix</Text>{mixOn && <Check size={14} color="#fff" strokeWidth={2.8} />}
              </Pressable>
            )}
            {!isOwner && mixOn && <View style={[styles.mixPill, { backgroundColor: rgba(t.primary, 0.5) }]}><MixIcon size={15} /><Text style={styles.pillText}>Mixed</Text></View>}
            <Pressable onPress={() => setHeaderMenu(true)} style={styles.bare} accessibilityLabel="More options"><MoreHorizontal size={22} color="#fff" /></Pressable>
            <View style={{ flex: 1 }} />
            <Pressable onPress={handleShufflePlay} disabled={!playable.length} style={styles.bare} accessibilityLabel="Shuffle play"><Shuffle size={21} color="#fff" /></Pressable>
            <Pressable onPress={handleHeroPlay} disabled={!playingFromHere && !playable.length} style={[styles.play, { backgroundColor: t.primary, shadowColor: t.primary }]} accessibilityLabel={showHeroPause ? 'Pause' : 'Play'}>
              {showHeroPause ? <Pause size={24} color="#fff" fill="#fff" /> : <Play size={24} color="#fff" fill="#fff" style={{ marginLeft: 3 }} />}
            </Pressable>
          </View>
          {isOwner && mixOn && <Pressable onPress={() => openTransition(0)} style={{ alignSelf: 'flex-start', marginBottom: 8 }}><Text style={styles.link}>Edit mix</Text></Pressable>}

          {/* ── TABS · FIND · SORT ── */}
          {isCommunity && (
            <View style={styles.tabs}>
              {([['tracks', 'Songs', tracks.length], ['suggestions', 'Suggestions', pending.length], ['activity', 'Activity', null]] as const).map(([id, label, count]) => (
                <Pressable key={id} onPress={() => openSection(id)} style={[styles.tabPill, section === id && { backgroundColor: '#fff' }]} accessibilityRole="tab" accessibilityState={{ selected: section === id }}>
                  <Text style={[styles.tabText, section === id && { color: '#07090f' }]}>{label}{count != null ? ` ${count}` : ''}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {section === 'tracks' && tracks.length > 0 && (
            <View style={styles.findRow}>
              <View style={styles.find}>
                <Search size={15} color="rgba(255,255,255,0.6)" />
                <TextInput value={query} onChangeText={setQuery} placeholder="Find in playlist" placeholderTextColor="rgba(255,255,255,0.45)" style={styles.findInput} autoCorrect={false} returnKeyType="search" />
                {!!query && <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search"><X size={14} color="#fff" /></Pressable>}
              </View>
              <Pressable onPress={() => setSortMenu(true)} style={styles.sortBtn} accessibilityLabel={`Sort: ${sortLabel}`}>
                <ArrowUpDown size={14} color="#fff" /><ChevronDown size={14} color="#fff" />
              </Pressable>
            </View>
          )}
          {playingFromHere && currentTrack && (
            <Pressable onPress={jumpToNowPlaying} style={[styles.now, { backgroundColor: rgba(t.primary, 0.3) }]}>
              <Eq on={isPlaying} />
              <Text style={styles.nowText} numberOfLines={1}>Now playing · {currentTrack.title}</Text>
              <ArrowDown size={14} color="#fff" />
            </Pressable>
          )}
          {isOwner && section === 'tracks' && !canMove && tracks.length > 1 && (
            <Text style={styles.dragNote}>Switch to Custom order and clear the search to move songs around.</Text>
          )}
        </View>

        {/* ── SONGS ── */}
        {section === 'tracks' && (
          tracks.length === 0 ? (
            <View style={styles.empty}>
              <Music size={30} color="rgba(255,255,255,0.7)" />
              <Text style={styles.emptyTitle}>{isOwner ? 'Your playlist is empty' : 'No songs yet'}</Text>
              {isOwner && <Text style={styles.muted}>On any song, open its ⋯ menu and choose Save to playlist. While a song is playing, the playlist button in the player works too.</Text>}
            </View>
          ) : visibleTracks.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No songs match “{query.trim()}”</Text>
              <Pressable onPress={() => setQuery('')} style={styles.pill}><Text style={styles.pillText}>Clear search</Text></Pressable>
            </View>
          ) : (
            <View style={{ paddingHorizontal: 8 }} onLayout={(e) => { listY.current = e.nativeEvent.layout.y; }}>
              {visibleTracks.map(({ t: track, i: index }) => {
                const key = rowKey(track);
                const isCurrentRow = !!currentItemId && currentItemId === track.playlistItemId;
                const gap = showGaps && index < tracks.length - 1 ? gapFor(index) : null;
                const an: any = mixOn ? getAnalysis(track) : null;
                return (
                  <View key={key} onLayout={(e) => { rowY.current[String(track.playlistItemId || track.id)] = e.nativeEvent.layout.y; }}>
                    <Pressable onPress={() => handleRowPlay(index)} {...songMenuLongPress(track, openSongMenu)} style={[styles.row, isCurrentRow && { backgroundColor: rgba(t.primary, 0.18) }]} accessibilityLabel={`Play ${track.title} by ${track.artist}`}>
                      <View style={styles.idx}>{isCurrentRow && isPlaying ? <Eq on /> : <Text style={[styles.idxText, isCurrentRow && { color: accent }]}>{index + 1}</Text>}</View>
                      {track.artworkUrl ? <Image source={{ uri: track.artworkUrl }} style={styles.art} /> : <View style={[styles.art, styles.center, { backgroundColor: rgba(t.primary, 0.35) }]}><Music size={16} color="#fff" /></View>}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.rowTitle, isCurrentRow && { color: accent }]} numberOfLines={1}>{track.title}</Text>
                        <Text style={styles.rowArtist} numberOfLines={1} onPress={track.artistId ? () => openScreen('Artist', { artistId: track.artistId }) : undefined}>{track.artist}</Text>
                      </View>
                      {an?.bpm != null && <Text style={styles.bpm}>{Math.round(an.bpm)} BPM</Text>}
                      <Text style={styles.time}>{formatTrackTime(track.duration)}</Text>
                      <Pressable onPress={() => openSongMenu(track)} hitSlop={6} style={styles.rowMenu} accessibilityLabel={`More options for ${track.title}`}><MoreHorizontal size={18} color="rgba(255,255,255,0.75)" /></Pressable>
                    </Pressable>
                    {gap && (
                      <View style={styles.gap}>
                        <View style={styles.gapLine} />
                        <Pressable onPress={() => openTransition(index)} style={[styles.gapChip, gap.isOwn && { backgroundColor: rgba(t.primary, 0.5), borderColor: accent }, gap.label === 'None' && { opacity: 0.6 }]} accessibilityLabel={`${isOwner ? 'Edit transition' : 'Transition'}: ${gap.label}`}>
                          <MixIcon size={12} /><Text style={styles.gapText}>{gap.label}</Text>
                        </Pressable>
                        <Text style={styles.gapSub}>{gap.sub}</Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )
        )}

        {/* ── SUGGESTIONS (community) ── */}
        {section === 'suggestions' && isCommunity && (
          pending.length === 0 ? (
            <View style={styles.empty}>
              <ThumbsUp size={28} color="rgba(255,255,255,0.7)" />
              <Text style={styles.emptyTitle}>No suggestions waiting</Text>
              <Text style={styles.muted}>Songs suggested for this playlist get voted in here.</Text>
            </View>
          ) : (
            <View style={{ paddingHorizontal: 16, gap: 10 }}>
              {pending.map((track) => {
                const isMine = !!user && (track.addedById ? track.addedById === (user as any).userId : track.addedByUsername === (user as any).username);
                const votes = (track.upvotes || 0) + (track.downvotes || 0);
                const share = votes ? Math.round(((track.upvotes || 0) / votes) * 100) : 0;
                return (
                  <View key={track.playlistItemId} style={styles.suggestion}>
                    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                      {track.artworkUrl ? <Image source={{ uri: track.artworkUrl }} style={styles.art} /> : <View style={[styles.art, { backgroundColor: rgba(t.primary, 0.35) }]} />}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.rowTitle} numberOfLines={1}>{track.title}</Text>
                        <Text style={styles.rowArtist} numberOfLines={1}>{track.artist}{track.addedByUsername ? ` · from ${track.addedByUsername}` : ''}</Text>
                        <View style={styles.meter} accessibilityLabel={`${track.upvotes} for, ${track.downvotes} against`}><View style={{ height: '100%', width: `${share}%`, backgroundColor: t.primary, borderRadius: 2 }} /></View>
                      </View>
                    </View>
                    {isMine ? (
                      <View style={styles.votes}>
                        <Text style={styles.ownSuggestion}>Your suggestion</Text>
                        <Text style={styles.muted}>▲ {track.upvotes}   ▼ {track.downvotes}</Text>
                      </View>
                    ) : (
                      <View style={styles.votes}>
                        <Pressable onPress={() => handleVote(track, 'up')} style={[styles.vote, track.myVote === 'up' && { backgroundColor: t.primary, borderColor: t.primary }]} accessibilityState={{ selected: track.myVote === 'up' }} accessibilityLabel={track.myVote === 'up' ? 'You voted to add' : 'Vote to add'}>
                          <ThumbsUp size={14} color="#fff" /><Text style={styles.voteText}>Add · {track.upvotes}</Text>
                        </Pressable>
                        <Pressable onPress={() => handleVote(track, 'down')} style={[styles.vote, track.myVote === 'down' && { backgroundColor: 'rgba(255,107,107,0.35)', borderColor: '#ff6b6b' }]} accessibilityState={{ selected: track.myVote === 'down' }} accessibilityLabel={track.myVote === 'down' ? 'You voted against' : 'Vote against'}>
                          <ThumbsDown size={14} color="#fff" /><Text style={styles.voteText}>Skip · {track.downvotes}</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )
        )}

        {/* ── ACTIVITY (community) ── */}
        {section === 'activity' && isCommunity && (
          !activityLoaded ? <Text style={[styles.muted, { padding: 16 }]}>Loading activity…</Text>
            : activities.length === 0 ? <View style={styles.empty}><Text style={styles.emptyTitle}>No activity yet</Text></View>
              : (
                <View style={{ paddingHorizontal: 16, gap: 12 }}>
                  {activities.map((act) => (
                    <View key={act.activityId} style={styles.activity}>
                      {act.userPhotoUrl ? <Image source={{ uri: buildUrl(act.userPhotoUrl) || undefined }} style={styles.actAvatar} />
                        : <View style={[styles.actAvatar, styles.center, { backgroundColor: t.primary }]}><Text style={styles.creatorInitial}>{(act.username || '?').charAt(0).toUpperCase()}</Text></View>}
                      <Text style={styles.actText}><Text style={styles.b}>{act.username}</Text> {String(act.actionType || '').replace(/_/g, ' ')}{act.songTitle ? <Text style={{ fontStyle: 'italic' }}> “{act.songTitle}”</Text> : null}</Text>
                      <Text style={styles.actTime}>{formatTimeAgo(act.createdAt)}</Text>
                    </View>
                  ))}
                </View>
              )
        )}

        <View style={{ marginTop: 24, paddingHorizontal: 16 }}><AdSlot placement="playlist" /></View>
      </Animated.ScrollView>

      {/* Header ⋯ */}
      <Sheet visible={headerMenu} onClose={() => setHeaderMenu(false)} title={playlist.name}>
        <View style={{ gap: 4 }}>
          {[
            { k: 'queue', label: 'Add to queue', icon: <ListPlus size={18} color="#fff" />, on: handleQueuePlaylist },
            { k: 'share', label: 'Share', icon: <Share2 size={18} color="#fff" />, on: sharePlaylist },
            { k: 'copy', label: 'Copy link', icon: <Link2 size={18} color="#fff" />, on: copyLink },
            ...(isOwner ? [
              { k: 'edit', label: 'Edit details', icon: <Pencil size={18} color="#fff" />, on: openEdit },
              { k: 'cover', label: 'Change cover', icon: <ImagePlus size={18} color="#fff" />, on: pickCover },
              { k: 'delete', label: 'Delete playlist', icon: <Trash2 size={18} color="#ff6b6b" />, on: () => { setHeaderMenu(false); setDeleteOpen(true); }, danger: true },
            ] : []),
          ].map((it: any) => (
            <Pressable key={it.k} onPress={it.on} style={styles.menuRow}>{it.icon}<Text style={[styles.menuText, it.danger && { color: '#ff6b6b' }]}>{it.label}</Text></Pressable>
          ))}
        </View>
      </Sheet>

      {/* Sort */}
      <Sheet visible={sortMenu} onClose={() => setSortMenu(false)} title="Sort by">
        <View style={{ gap: 4 }}>
          {SORTS.map((o) => (
            <Pressable key={o.id} onPress={() => { setSort(o.id); setSortMenu(false); }} style={[styles.menuRow, sort === o.id && { backgroundColor: rgba(t.primary, 0.3) }]} accessibilityState={{ selected: sort === o.id }}>
              <Text style={styles.menuText}>{o.label}</Text>{sort === o.id && <Check size={16} color="#fff" />}
            </Pressable>
          ))}
        </View>
      </Sheet>

      {/* Remove confirm */}
      <Sheet visible={!!confirmRemove} onClose={() => setConfirmRemove(null)} title="Remove from playlist?">
        {confirmRemove && (
          <View style={{ gap: 12 }}>
            <Text style={styles.muted}>“{confirmRemove.title}” comes out of {playlist.name}. It stays in your queue if it’s there.</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable onPress={() => setConfirmRemove(null)} style={[styles.dialogBtn, { backgroundColor: 'rgba(255,255,255,0.1)' }]}><Text style={styles.pillText}>Cancel</Text></Pressable>
              <Pressable onPress={() => doRemove(confirmRemove)} style={[styles.dialogBtn, { backgroundColor: '#d94848' }]}><Text style={styles.pillText}>Remove</Text></Pressable>
            </View>
          </View>
        )}
      </Sheet>

      {/* Edit details */}
      <Sheet visible={editOpen} onClose={() => { if (!saving) setEditOpen(false); }} title="Edit details" dismissable={!saving}>
        <View style={{ gap: 14 }}>
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Name</Text>
            <TextInput value={editName} onChangeText={setEditName} maxLength={100} style={styles.input} autoFocus returnKeyType="done" onSubmitEditing={saveEdit} />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Description</Text>
            <TextInput value={editDescription} onChangeText={setEditDescription} maxLength={500} multiline placeholder="Add an optional description" placeholderTextColor="rgba(255,255,255,0.4)" style={[styles.input, { height: 90, paddingTop: 10, textAlignVertical: 'top' }]} />
          </View>
          {!isCommunity && (
            <View style={{ gap: 6 }}>
              <Text style={styles.label}>Who can see it</Text>
              <View style={styles.seg}>
                {([['private', 'Private', Lock], ['unlisted', 'Unlisted', EyeOff], ['public', 'Public', Globe]] as const).map(([v, label, Icon]) => (
                  <Pressable key={v} onPress={() => setEditVisibility(v)} style={[styles.segBtn, editVisibility === v && { backgroundColor: '#fff' }]} accessibilityState={{ selected: editVisibility === v }}>
                    <Icon size={13} color={editVisibility === v ? '#07090f' : '#fff'} /><Text style={[styles.segText, editVisibility === v && { color: '#07090f' }]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.hint}>
                {editVisibility === 'private' && 'Only you can open it.'}
                {editVisibility === 'unlisted' && 'Anyone with the link can open it. It won’t appear in search or on Discover.'}
                {editVisibility === 'public' && 'Anyone can open it, and it shows up in search and on Discover.'}
              </Text>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable onPress={() => setEditOpen(false)} disabled={saving} style={[styles.dialogBtn, { backgroundColor: 'rgba(255,255,255,0.1)' }]}><Text style={styles.pillText}>Cancel</Text></Pressable>
            <Pressable onPress={saveEdit} disabled={saving || !editName.trim()} style={[styles.dialogBtn, { backgroundColor: t.primary }, (saving || !editName.trim()) && { opacity: 0.5 }]}><Text style={styles.pillText}>{saving ? 'Saving…' : 'Save'}</Text></Pressable>
          </View>
        </View>
      </Sheet>

      {/* Delete */}
      <Sheet visible={deleteOpen} onClose={() => { if (!deleting) setDeleteOpen(false); }} title="Delete this playlist?" dismissable={!deleting}>
        <View style={{ gap: 12 }}>
          <Text style={styles.muted}>“{playlist.name}” will be removed from your library. This can’t be undone. Songs already in your queue will keep playing.</Text>
          {playlist.ownerPointsEarned > 0 && <Text style={[styles.muted, { color: '#ffb4b4' }]}>You’ll also lose the {playlist.ownerPointsEarned} points this playlist earned you.</Text>}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable onPress={() => setDeleteOpen(false)} disabled={deleting} style={[styles.dialogBtn, { backgroundColor: 'rgba(255,255,255,0.1)' }]}><Text style={styles.pillText}>Cancel</Text></Pressable>
            <Pressable onPress={handleDelete} disabled={deleting} style={[styles.dialogBtn, { backgroundColor: '#d94848' }]}><Text style={styles.pillText}>{deleting ? 'Deleting…' : 'Delete'}</Text></Pressable>
          </View>
        </View>
      </Sheet>

      {editPair != null && mix && (
        <MixEditor playlistId={pid} ownerName={playlist.creatorName} tracks={tracks} index={editPair} mix={mix} canEdit={!!mix.canEdit} onClose={() => setEditPair(null)} onNavigatePair={(i) => setEditPair(i)} onSaved={(m) => setMix(m)} />
      )}
      {songMenu && (
        <SongMenu key={songMenu.key} song={songMenu.song} onClose={() => setSongMenu(null)} onPlayNow={requestPlay} isGuest={!user} queueOrigin={songMenu.origin} showArtist extraActions={ownerActions} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  center: { alignItems: 'center', justifyContent: 'center' },
  b: { color: '#fff', fontWeight: '800' },
  sk: { borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)' },
  muted: { color: 'rgba(255,255,255,0.68)', fontSize: 14, lineHeight: 20 },
  unavTitle: { color: '#fff', fontSize: 20, fontWeight: '800', marginTop: 12, marginBottom: 4, textAlign: 'center' },
  glass: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(7,9,15,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  coverChange: { position: 'absolute', top: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: 'rgba(7,9,15,0.55)' },
  coverChangeText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  posterText: { position: 'absolute', left: 16, right: 16, bottom: 14 },
  kicker: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
  kickerType: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
  kickerPlace: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, fontWeight: '700' },
  visChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(7,9,15,0.5)' },
  visText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  title: { color: '#fff', fontSize: 44, lineHeight: 48, fontFamily: SERIF, fontStyle: 'italic' },
  description: { color: 'rgba(255,255,255,0.8)', fontSize: 14.5, lineHeight: 21, marginTop: 6 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 10 },
  creator: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  creatorImg: { width: 24, height: 24, borderRadius: 12 },
  creatorInitial: { color: '#fff', fontSize: 11, fontWeight: '800' },
  creatorName: { color: '#fff', fontSize: 13.5, fontWeight: '800' },
  metaItem: { color: 'rgba(255,255,255,0.7)', fontSize: 13 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, marginBottom: 10 },
  ring: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  bare: { width: 40, height: 42, alignItems: 'center', justifyContent: 'center' },
  mixPill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  play: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 42, paddingHorizontal: 16, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.1)' },
  pillText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  link: { color: '#fff', fontSize: 13.5, fontWeight: '700', textDecorationLine: 'underline' },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  tabPill: { paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  tabText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  findRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  find: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 12, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.08)' },
  findInput: { flex: 1, color: '#fff', fontSize: 14.5 },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 40, paddingHorizontal: 12, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.08)' },
  now: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingHorizontal: 12, borderRadius: 18, alignSelf: 'flex-start', marginBottom: 10, maxWidth: '100%' },
  nowText: { color: '#fff', fontSize: 13, fontWeight: '700', flexShrink: 1 },
  dragNote: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginBottom: 8 },
  empty: { alignItems: 'center', gap: 10, padding: 30 },
  emptyTitle: { color: '#fff', fontSize: 17, fontWeight: '800', textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 12 },
  idx: { width: 24, alignItems: 'center' },
  idxText: { color: 'rgba(255,255,255,0.55)', fontSize: 14, fontWeight: '700' },
  art: { width: 46, height: 46, borderRadius: 6 },
  rowTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  rowArtist: { color: 'rgba(255,255,255,0.62)', fontSize: 13, marginTop: 1 },
  bpm: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '700' },
  time: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, minWidth: 34, textAlign: 'right' },
  rowMenu: { width: 30, height: 40, alignItems: 'center', justifyContent: 'center' },
  gap: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 42, paddingVertical: 2 },
  gapLine: { position: 'absolute', left: 30, top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.15)' },
  gapChip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 26, paddingHorizontal: 10, borderRadius: 13, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(255,255,255,0.06)' },
  gapText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  gapSub: { color: 'rgba(255,255,255,0.5)', fontSize: 11.5 },
  suggestion: { padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', gap: 10 },
  meter: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.1)', marginTop: 6 },
  votes: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'space-between' },
  ownSuggestion: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, fontWeight: '700' },
  vote: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 38, borderRadius: 19, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  voteText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  actAvatar: { width: 32, height: 32, borderRadius: 16 },
  actText: { flex: 1, color: 'rgba(255,255,255,0.8)', fontSize: 13.5, lineHeight: 19 },
  actTime: { color: 'rgba(255,255,255,0.5)', fontSize: 12 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 50, paddingHorizontal: 12, borderRadius: 12 },
  menuText: { flex: 1, color: '#fff', fontSize: 15.5, fontWeight: '700' },
  dialogBtn: { flex: 1, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  label: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  input: { height: 46, borderRadius: 12, paddingHorizontal: 12, color: '#fff', fontSize: 15.5, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  seg: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  segBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 34, borderRadius: 999 },
  segText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  hint: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, lineHeight: 17 },
  fbWho: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  fbCover: { width: 36, height: 36, borderRadius: 6 },
  fbTitle: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  fbLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fbSub: { color: 'rgba(255,255,255,0.75)', fontSize: 12, flexShrink: 1 },
  fbIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  fbDock: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
