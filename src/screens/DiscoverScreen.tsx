// src/screens/DiscoverScreen.tsx — mobile port of web src/DiscoverPage.jsx
// (Scout, Sketch, Ship, Dec 2026).
//
// Browse (no search):
//   "Discover in <place>" with the place as a picker, one search box that
//   searches that place, chips (All · People · Playlists · Songs), then on All:
//     • Browse by sound — big tiles, biggest sound first, real song counts
//     • Rising this week — the place's song standings (falls back to its songs)
//     • Playlists from <place> — community playlists set to the place +
//       public playlists made by people who live there
//     • Artists to know — the place's artist standings (falls back to people)
//   A shelf with nothing in it is left out.
//
// Search (the box is focused, or has text):
//   • Empty box → recent searches (this device only).
//   • Text → one Top result (an exact song title beats an artist or playlist),
//     then Songs, People, Playlists and lyric matches.
//
// Route params: { q?, type? ('user' | 'playlist' | 'song'), jid? }.
// Discover never counts plays: requestPlay hands songs to the Player.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Keyboard, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { JURISDICTION_IDS } from '../utils/IdMappings';
import { useTaxonomy, GENRE_ORDER } from '../utils/taxonomy';
import { fetchStandings, playEntry } from '../utils/standings';
import deviceStore from '../utils/deviceStore';
import { openScreen } from '../navigation/navigationRef';
import useScrollToTop from '../hooks/useScrollToTop';
import { useUnisTheme, rgba } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import AdSlot from '../components/AdSlot';
import { LyricMatchesSection } from '../components/LyricMatches';
import { SERIF } from '../components/ui/kit';

const CHIPS = [{ key: 'all', label: 'All' }, { key: 'user', label: 'People' }, { key: 'playlist', label: 'Playlists' }, { key: 'song', label: 'Songs' }];
const SHELF_LIMIT = 10;
const GRID_LIMIT = 12;
const RESULT_LIMIT = 6;
const RECENT_KEY = 'unis:discover:recent';
const RECENT_MAX = 8;
const SCOPE_OPTIONS = [
  { id: JURISDICTION_IDS.harlem, name: 'Harlem' },
  { id: JURISDICTION_IDS['uptown-harlem'], name: 'Uptown Harlem' },
  { id: JURISDICTION_IDS['downtown-harlem'], name: 'Downtown Harlem' },
];
const DEFAULT_SCOPE = SCOPE_OPTIONS[0];
const scopeById = (id?: string | null) => (id ? SCOPE_OPTIONS.find((o) => o.id === id) || null : null);
const MIN_SONGS_FOR_TILE = 3;
const TILE_PAINTS = [['#b3261e', '#3d0a10'], ['#c46b0a', '#4a2205'], ['#2457c9', '#0b1d4d'], ['#8a1f6b', '#2e0a26'], ['#17646e', '#062628'], ['#7a5a10', '#2a1f05'], ['#4a1a8c', '#1a0a33'], ['#1f7a4a', '#082a19']];
const COVER_PAINTS = [['#c08cf7', '#5a2bb8'], ['#6fd0ff', '#2457c9'], ['#ffd36e', '#c46b0a'], ['#f58bd0', '#8a1f6b'], ['#7ee0d6', '#17646e'], ['#8fa2ff', '#2d2f8f'], ['#9be38a', '#1f7a4a'], ['#f6a36b', '#d9365d']];

const msToSecs = (ms: any) => { const v = Number(ms); return Number.isFinite(v) && v > 0 ? Math.round(v / 1000) : null; };
const fmtCount = (n: any) => { const v = Number(n) || 0; return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}K` : `${v}`; };
const plural = (n: number, one: string, many: string) => `${fmtCount(n)} ${n === 1 ? one : many}`;
const norm = (s: any) => String(s || '').trim().toLowerCase();
const capital = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const placeSlug = (name: string) => String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const normalizeSearchResult = (r: any) => (!r || r.extra?.duration == null ? r : { ...r, extra: { ...r.extra, duration: msToSecs(r.extra.duration) } });
const fetchSearch = async ({ q, type, jurisdictionId, limit, offset = 0 }: { q: string; type: string; jurisdictionId: string | null; limit: number; offset?: number }) => {
  const p = [`q=${encodeURIComponent(q || '')}`, `type=${type || 'all'}`, `limit=${limit}`, `offset=${offset}`];
  if (jurisdictionId) p.push(`jurisdictionId=${jurisdictionId}`);
  const res = await axiosInstance.get(`/v1/search?${p.join('&')}`);
  return (res.data?.results || []).map(normalizeSearchResult);
};
const normalizePlaylist = (p: any) => ({
  id: p.playlistId, name: p.name, subtitle: p.creatorName || '', type: 'playlist', artworkUrl: p.coverImageUrl || null,
  mosaic: (p.firstFourArtworks || []).map(buildUrl).filter(Boolean), extra: { songCount: p.songCount ?? null, followers: p.followerCount ?? 0 },
});
const fetchPlacePlaylists = async ({ jurisdictionId, limit, offset = 0 }: { jurisdictionId: string; limit: number; offset?: number }) => {
  const res = await axiosInstance.get(`/v1/playlists/place/${jurisdictionId}?limit=${limit}&offset=${offset}`);
  return (Array.isArray(res.data) ? res.data : []).map(normalizePlaylist);
};
const fetchGrid = (o: any) => (o.type === 'playlist' ? fetchPlacePlaylists(o) : fetchSearch(o));
const readRecents = (): any[] => {
  try { const v = JSON.parse(deviceStore.getItem(RECENT_KEY) || '[]'); return Array.isArray(v) ? v.filter((r) => r && typeof r.text === 'string').slice(0, RECENT_MAX) : []; } catch { return []; }
};
const writeRecents = (list: any[]) => deviceStore.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
const roleOf = (item: any) => (item.extra?.role === 'listener' || item.type === 'listener' ? 'listener' : 'artist');
const personLine = (item: any) => `${roleOf(item) === 'artist' ? 'Artist' : 'Listener'}${item.extra?.level ? ` · ${capital(String(item.extra.level).toLowerCase())}` : ''}`;

const SearchGlyph: React.FC<{ size?: number }> = ({ size = 18 }) => <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round"><Path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" /></Svg>;
const PlayGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 14, color = '#07090f' }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M8 5.5v13l11-6.5z" fill={color} /></Svg>;
const CloseGlyph = () => <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round"><Path d="M6 6l12 12M18 6L6 18" /></Svg>;

const Art: React.FC<{ src?: string | null; label: string; size: number; round?: boolean; fallback?: number; radius?: number }> = ({ src, label, size, round, fallback = 0, radius = 10 }) => {
  const [broken, setBroken] = useState(false);
  const shape = { width: size, height: size, borderRadius: round ? size / 2 : radius, overflow: 'hidden' as const };
  if (!src || broken) {
    const pair = COVER_PAINTS[fallback % COVER_PAINTS.length];
    return (
      <View style={[shape, styles.center]}>
        <LinearGradient colors={pair as any} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <Text style={[styles.initial, { fontSize: size * 0.36 }]}>{(label || '?').trim().charAt(0).toUpperCase()}</Text>
      </View>
    );
  }
  return <Image source={{ uri: src }} style={shape} onError={() => setBroken(true)} />;
};
const PlaylistCover: React.FC<{ item: any; index: number; size: number }> = ({ item, index, size }) => {
  const cover = buildUrl(item.artworkUrl);
  if (cover) return <Art src={cover} label={item.name} size={size} fallback={index} />;
  const tiles: string[] = item.mosaic || [];
  return (
    <View style={{ width: size, height: size, borderRadius: 10, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap' }}>
      {[0, 1, 2, 3].map((i) => (tiles[i]
        ? <Image key={i} source={{ uri: tiles[i] }} style={{ width: size / 2, height: size / 2 }} />
        : <LinearGradient key={i} colors={COVER_PAINTS[(index + i * 2) % COVER_PAINTS.length] as any} style={{ width: size / 2, height: size / 2 }} />))}
    </View>
  );
};

export default function DiscoverScreen() {
  const route = useRoute<any>();
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const lift = useBottomBarLift();
  const { width } = useWindowDimensions();
  const { requestPlay } = usePlayer();
  const { user, authLoaded } = useAuth() as any;
  const feedback = useFeedback();
  const scrollRef = useScrollToTop('Discover');

  const [chip, setChip] = useState(CHIPS.some((c) => c.key === route.params?.type) ? route.params.type : 'all');
  const [inputValue, setInputValue] = useState<string>(route.params?.q || '');
  const [query, setQuery] = useState<string>(route.params?.q || '');
  const [searchOpen, setSearchOpen] = useState(Boolean(route.params?.q));
  const [scope, setScope] = useState<{ id: string; name: string } | null>(() => scopeById(route.params?.jid));
  const [scopeResolved, setScopeResolved] = useState(() => Boolean(scopeById(route.params?.jid)));
  const [recents, setRecents] = useState(readRecents);
  const [placeMenu, setPlaceMenu] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const inputRef = useRef<TextInput>(null);
  const scopeId = scope?.id || null;
  const scopeName = scope?.name || DEFAULT_SCOPE.name;

  // New route params (Home "See all", a sound tile's place) take over.
  useEffect(() => {
    const p = route.params || {};
    if (p.type && CHIPS.some((c) => c.key === p.type)) setChip(p.type);
    if (p.jid && scopeById(p.jid)) { setScope(scopeById(p.jid)); setScopeResolved(true); }
    if (p.q) { setInputValue(p.q); setQuery(p.q); setSearchOpen(true); }
  }, [route.params]);

  useEffect(() => {
    if (scopeResolved || authLoaded === false) return;
    const jid = user?.jurisdiction?.jurisdictionId;
    const known = scopeById(jid);
    if (known) setScope(known);
    else if (jid) setScope({ id: jid, name: user.jurisdiction.name || 'your area' });
    else setScope(DEFAULT_SCOPE);
    setScopeResolved(true);
  }, [authLoaded, user, scopeResolved]);

  useEffect(() => { const id = setTimeout(() => setQuery(inputValue.trim()), 300); return () => clearTimeout(id); }, [inputValue]);
  const searching = searchOpen || Boolean(query);

  // Browse by sound
  const { taxonomy } = useTaxonomy();
  const [subgenreCounts, setSubgenreCounts] = useState<any[]>([]);
  useEffect(() => {
    if (!scopeResolved || !scopeId) { setSubgenreCounts([]); return undefined; }
    let active = true;
    axiosInstance.get(`/v1/taxonomy/counts?jurisdictionId=${scopeId}&min=${MIN_SONGS_FOR_TILE}`)
      .then((res) => { if (active) setSubgenreCounts(Array.isArray(res.data) ? res.data : []); })
      .catch((err) => { console.error('[Discover] sound counts failed:', err); if (active) setSubgenreCounts([]); });
    return () => { active = false; };
  }, [scopeId, scopeResolved, reloadKey]);
  const sounds = useMemo(() => {
    if (!taxonomy) return [];
    const counts = new Map(subgenreCounts.map((c) => [c.subgenreId, c.songs]));
    return taxonomy.subgenres
      .filter((sg) => (counts.get(sg.subgenreId) || 0) >= MIN_SONGS_FOR_TILE)
      .map((sg) => ({ ...sg, songs: counts.get(sg.subgenreId) as number }))
      .sort((a: any, b: any) => b.songs - a.songs || GENRE_ORDER.indexOf(a.genreId) - GENRE_ORDER.indexOf(b.genreId) || (a.sortOrder || 0) - (b.sortOrder || 0));
  }, [taxonomy, subgenreCounts]);

  // The All shelves
  const [shelves, setShelves] = useState<any>({ loading: true, rising: [], risingRanked: true, playlists: [], artists: [], artistsRanked: true });
  useEffect(() => {
    if (!scopeResolved || !scopeId || searching || chip !== 'all') return undefined;
    let active = true;
    setShelves((s: any) => ({ ...s, loading: true }));
    const safe = <T,>(p: Promise<T>) => p.catch((err) => { console.error('[Discover] shelf failed:', err); return null; });
    Promise.all([
      safe(fetchStandings({ type: 'song', jurisdictionId: scopeId, period: 'weekly', limit: SHELF_LIMIT })),
      safe(fetchPlacePlaylists({ jurisdictionId: scopeId, limit: SHELF_LIMIT })),
      safe(fetchStandings({ type: 'artist', jurisdictionId: scopeId, period: 'weekly', limit: SHELF_LIMIT })),
    ]).then(async ([songBoard, playlists, artistBoard]: any[]) => {
      let rising = (songBoard?.entries || []).filter((e: any) => e.points > 0);
      let artists = (artistBoard?.entries || []).filter((e: any) => e.points > 0);
      const risingRanked = rising.length > 0;
      const artistsRanked = artists.length > 0;
      const [songsFallback, peopleFallback] = await Promise.all([
        risingRanked ? null : safe(fetchSearch({ q: '', type: 'song', jurisdictionId: scopeId, limit: SHELF_LIMIT })),
        artistsRanked ? null : safe(fetchSearch({ q: '', type: 'user', jurisdictionId: scopeId, limit: SHELF_LIMIT })),
      ]);
      if (!risingRanked) rising = songsFallback || [];
      if (!artistsRanked) artists = peopleFallback || [];
      if (active) setShelves({ loading: false, rising, risingRanked, playlists: playlists || [], artists, artistsRanked });
    });
    return () => { active = false; };
  }, [scopeId, scopeResolved, searching, chip, reloadKey]);

  // Chip grids
  const [grid, setGrid] = useState<{ loading: boolean; items: any[]; more: boolean; error: string | null }>({ loading: false, items: [], more: false, error: null });
  const [gridRetry, setGridRetry] = useState(0);
  const gridReq = useRef(0);
  useEffect(() => {
    if (!scopeResolved || !scopeId || searching || chip === 'all') return;
    const id = ++gridReq.current;
    setGrid({ loading: true, items: [], more: false, error: null });
    fetchGrid({ q: '', type: chip, jurisdictionId: scopeId, limit: GRID_LIMIT, offset: 0 })
      .then((items: any[]) => { if (id === gridReq.current) setGrid({ loading: false, items, more: items.length === GRID_LIMIT, error: null }); })
      .catch((err: any) => { console.error(`[Discover] ${chip} grid failed:`, err); if (id === gridReq.current) setGrid({ loading: false, items: [], more: false, error: "This list didn't load." }); });
  }, [chip, scopeId, scopeResolved, searching, gridRetry, reloadKey]);
  const [gridLoadingMore, setGridLoadingMore] = useState(false);
  const loadMoreGrid = useCallback(() => {
    const id = gridReq.current;
    setGridLoadingMore(true);
    fetchGrid({ q: '', type: chip, jurisdictionId: scopeId, limit: GRID_LIMIT, offset: grid.items.length })
      .then((items: any[]) => { if (id === gridReq.current) setGrid((g) => ({ ...g, items: [...g.items, ...items], more: items.length === GRID_LIMIT })); })
      .catch((err: any) => { console.error('[Discover] load more failed:', err); if (id === gridReq.current) setGrid((g) => ({ ...g, more: false })); })
      .finally(() => setGridLoadingMore(false));
  }, [chip, scopeId, grid.items.length]);

  // Search results
  const [results, setResults] = useState<{ loading: boolean; songs: any[]; people: any[]; playlists: any[]; error: string | null }>({ loading: false, songs: [], people: [], playlists: [], error: null });
  const [lyricCount, setLyricCount] = useState(0);
  const resultReq = useRef(0);
  useEffect(() => {
    if (!query || !scopeResolved) { setResults({ loading: false, songs: [], people: [], playlists: [], error: null }); return; }
    const id = ++resultReq.current;
    setResults((r) => ({ ...r, loading: true, error: null }));
    const typed = (type: string) => fetchSearch({ q: query, type, jurisdictionId: scopeId, limit: RESULT_LIMIT }).catch((err) => { console.error(`[Discover] search ${type} failed:`, err); return null; });
    Promise.all([typed('song'), typed('user'), typed('playlist')]).then(([songs, people, playlists]) => {
      if (id !== resultReq.current) return;
      const failed = songs === null && people === null && playlists === null;
      setResults({ loading: false, songs: songs || [], people: people || [], playlists: playlists || [], error: failed ? "Search didn't load. Check your connection and try again." : null });
    });
  }, [query, scopeId, scopeResolved]);
  const topResult = useMemo(() => {
    const q = norm(query);
    if (!q) return null;
    const all = [...results.songs, ...results.people, ...results.playlists];
    return results.songs.find((s) => norm(s.name) === q) || all.find((x) => norm(x.name) === q)
      || results.songs.find((s) => norm(s.name).startsWith(q)) || all.find((x) => norm(x.name).startsWith(q))
      || results.songs[0] || results.people[0] || results.playlists[0] || null;
  }, [query, results]);
  const songRows = results.songs.filter((s) => s !== topResult).slice(0, 4);
  const peopleRow = results.people.filter((p) => p !== topResult);
  const playlistRow = results.playlists.filter((p) => p !== topResult);
  const nothingFound = !!query && !results.loading && !results.error && !topResult && lyricCount === 0;

  // Recents
  const remember = useCallback((entry: any) => setRecents((list) => {
    const next = [entry, ...list.filter((r) => !(r.text === entry.text && r.kind === entry.kind))].slice(0, RECENT_MAX);
    writeRecents(next);
    return next;
  }), []);
  const forget = (entry: any) => setRecents((list) => { const next = list.filter((r) => r !== entry); writeRecents(next); return next; });
  const clearRecents = () => { setRecents([]); writeRecents([]); };
  const rememberItem = useCallback((item: any) => {
    const kind = item.type === 'song' ? 'song' : item.type === 'playlist' ? 'playlist' : roleOf(item);
    const sub = kind === 'song' ? `Song · ${item.subtitle || ''}` : kind === 'playlist' ? `Playlist${item.subtitle ? ` · ${item.subtitle}` : ''}` : capital(kind);
    remember({ kind, text: item.name, sub, art: item.artworkUrl || null });
  }, [remember]);

  const openItem = useCallback((item: any) => {
    switch (item.type) {
      case 'artist': openScreen('Artist', { artistId: item.id }); break;
      case 'listener': openScreen('Listener', { userId: item.id }); break;
      case 'song': openScreen('Song', { songId: item.id }); break;
      case 'playlist': openScreen('Playlist', { playlistId: item.id }); break;
      case 'video': openScreen('Video', { videoId: item.id }); break;
      default: console.warn(`[Discover] no route for type "${item.type}"`);
    }
  }, []);
  const playSong = useCallback(async (item: any) => {
    try {
      const res = await axiosInstance.get(`/v1/media/song/${item.id}`);
      const s = res.data || {};
      const full = buildUrl(s.fileUrl);
      if (!full) throw new Error('no file');
      const art = buildUrl(s.artworkUrl) || buildUrl(item.artworkUrl);
      requestPlay({ type: 'song', id: item.id, songId: item.id, url: full, fileUrl: full, title: s.title || item.name, artist: s.artist || item.subtitle, artistId: s.artistId || item.extra?.artistId, artwork: art, artworkUrl: art, source: 'discover' } as any);
    } catch (err) {
      console.error(`[Discover] could not play song ${item.id}:`, err);
      feedback.error(`${item.name} has nothing to play right now.`);
    }
  }, [requestPlay, feedback]);
  const playRanked = useCallback(async (entry: any) => {
    const ok = await playEntry(entry, requestPlay as any, 'discover');
    if (!ok) feedback.error(`${entry.name} has nothing to play right now.`);
  }, [requestPlay, feedback]);
  const fromResults = (fn: (i: any) => void) => (item: any) => { rememberItem(item); fn(item); };

  const cancelSearch = () => { setInputValue(''); setQuery(''); setSearchOpen(false); inputRef.current?.blur(); Keyboard.dismiss(); };
  const runRecent = (entry: any) => { setInputValue(entry.text); setQuery(entry.text); setSearchOpen(true); remember(entry); };
  const submit = () => {
    const v = inputValue.trim();
    if (!v) return;
    setQuery(v);
    remember({ kind: 'search', text: v, sub: 'Search', art: null });
  };
  const scopeChoices = scope && !scopeById(scope.id) ? [...SCOPE_OPTIONS, scope] : SCOPE_OPTIONS;
  const searchAllHarlem = scopeId !== DEFAULT_SCOPE.id;
  const onRefresh = async () => { setRefreshing(true); setReloadKey((k) => k + 1); setTimeout(() => setRefreshing(false), 800); };

  const card = 140;
  const gridCard = (width - 32 - 12) / 2;
  const tileW = (width - 32 - 12) / 2;

  const shelf = (key: string, title: React.ReactNode, onSeeAll: (() => void) | null, children: React.ReactNode) => (
    <View key={key} style={{ marginTop: 26 }}>
      <View style={styles.shelfHead}>
        <Text style={styles.h2}>{title}</Text>
        {onSeeAll && <Pressable onPress={onSeeAll} hitSlop={8}><Text style={styles.seeAll}>See all</Text></Pressable>}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>{children}</ScrollView>
    </View>
  );

  return (
    <View style={styles.root}>
      <ScrollView ref={scrollRef as any} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: lift + 120 }} refreshControl={!searching ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#fff" /> : undefined}>
        {!searching && (
          <View style={styles.head}>
            <Text style={styles.title}>Discover</Text>
            <Pressable onPress={() => setPlaceMenu(true)} accessibilityRole="button" accessibilityLabel={`Neighborhood: ${scopeName}. Change`}>
              <Text style={styles.place}>in {scopeName} ▾</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.searchbar}>
          <View style={[styles.search, searching && { borderColor: rgba(t.primary, 0.8) }]}>
            <SearchGlyph />
            <TextInput
              ref={inputRef}
              value={inputValue}
              onChangeText={setInputValue}
              onFocus={() => setSearchOpen(true)}
              onSubmitEditing={submit}
              placeholder={`Search ${scopeName}`}
              placeholderTextColor="rgba(255,255,255,0.45)"
              style={styles.searchInput}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              accessibilityLabel={`Search ${scopeName}`}
            />
            {!!inputValue && <Pressable onPress={() => { setInputValue(''); setQuery(''); }} hitSlop={8} accessibilityLabel="Clear search"><CloseGlyph /></Pressable>}
          </View>
          {searching && <Pressable onPress={cancelSearch} style={styles.cancel}><Text style={styles.cancelText}>Cancel</Text></Pressable>}
        </View>

        {/* ═════ BROWSE ═════ */}
        {!searching && (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {CHIPS.map((c) => (
                <Pressable key={c.key} onPress={() => setChip(c.key)} style={[styles.chip, chip === c.key && { backgroundColor: '#fff', borderColor: '#fff' }]} accessibilityState={{ selected: chip === c.key }}>
                  <Text style={[styles.chipText, chip === c.key && { color: '#07090f' }]}>{c.label}</Text>
                </Pressable>
              ))}
            </ScrollView>

            {chip === 'all' && (
              <View>
                {sounds.length > 0 && (
                  <View style={{ marginTop: 18, paddingHorizontal: 16 }}>
                    <Text style={[styles.h2, { marginBottom: 12 }]}>Browse by sound</Text>
                    <View style={styles.tiles}>
                      {sounds.map((sg: any, i) => (
                        <Pressable key={sg.subgenreId} onPress={() => openScreen('BrowseTag', { kind: 'subgenre', slug: sg.slug, jid: scopeId })} style={[styles.tile, { width: tileW }]} accessibilityLabel={`${sg.name}, ${plural(sg.songs, 'song', 'songs')}`}>
                          <LinearGradient colors={TILE_PAINTS[i % TILE_PAINTS.length] as any} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                          <LinearGradient colors={COVER_PAINTS[i % COVER_PAINTS.length] as any} style={[styles.fan, { right: -6, transform: [{ rotate: '18deg' }] }]} />
                          <LinearGradient colors={COVER_PAINTS[(i + 3) % COVER_PAINTS.length] as any} style={[styles.fan, { right: 14, transform: [{ rotate: '6deg' }] }]} />
                          <Text style={styles.tileName} numberOfLines={2}>{sg.name}</Text>
                          <Text style={styles.tileCount}>{plural(sg.songs, 'song', 'songs')}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}

                {shelves.loading ? (
                  <View style={{ padding: 16, gap: 20 }} accessibilityLabel="Loading Discover">
                    {[0, 1].map((r) => (
                      <View key={r} style={{ gap: 10 }}>
                        <View style={[styles.sk, { width: 160, height: 18 }]} />
                        <View style={{ flexDirection: 'row', gap: 12 }}>{[0, 1, 2].map((i) => <View key={i} style={[styles.sk, { width: card, height: card }]} />)}</View>
                      </View>
                    ))}
                  </View>
                ) : (
                  <>
                    {shelves.rising.length > 0 && shelf('rising', shelves.risingRanked ? 'Rising this week' : <>Songs from <Text style={styles.em}>{scopeName}</Text></>,
                      () => (shelves.risingRanked ? openScreen('Charts', { type: 'song', place: placeSlug(scopeName) }) : setChip('song')),
                      shelves.rising.map((s: any, i: number) => (
                        <View key={s.id} style={{ width: card }}>
                          <Pressable onPress={() => openItem({ ...s, type: 'song' })} accessibilityLabel={`Open ${s.name}`}>
                            <Art src={shelves.risingRanked ? s.artwork : buildUrl(s.artworkUrl)} label={s.name} size={card} fallback={i} />
                          </Pressable>
                          <Pressable onPress={() => (shelves.risingRanked ? playRanked(s) : playSong(s))} style={styles.play} accessibilityLabel={`Play ${s.name}`}><PlayGlyph /></Pressable>
                          <Text style={styles.cardTitle} numberOfLines={1}>{s.name}</Text>
                          <Text style={styles.cardSub} numberOfLines={1}>
                            {shelves.risingRanked ? s.artistName : s.subtitle}
                            {shelves.risingRanked && s.movement > 0 ? <Text style={{ color: '#3ddc84' }}> · ▲ {s.movement}</Text> : null}
                            {shelves.risingRanked && s.isNew ? <Text style={{ color: '#f5c451' }}> · New</Text> : null}
                          </Text>
                        </View>
                      )))}

                    {shelves.playlists.length > 0 && shelf('playlists', <>Playlists from <Text style={styles.em}>{scopeName}</Text></>, () => setChip('playlist'),
                      shelves.playlists.map((p: any, i: number) => (
                        <Pressable key={p.id} onPress={() => openItem(p)} style={{ width: card }}>
                          <PlaylistCover item={p} index={i} size={card} />
                          <Text style={styles.cardTitle} numberOfLines={1}>{p.name}</Text>
                          <Text style={styles.cardSub} numberOfLines={1}>{[p.subtitle, p.extra.songCount != null ? plural(p.extra.songCount, 'song', 'songs') : null].filter(Boolean).join(' · ')}</Text>
                        </Pressable>
                      )))}

                    {shelves.artists.length > 0 && shelf('artists', shelves.artistsRanked ? 'Artists to know' : <>People in <Text style={styles.em}>{scopeName}</Text></>, () => setChip('user'),
                      shelves.artists.map((a: any, i: number) => (
                        <Pressable key={a.id} onPress={() => (shelves.artistsRanked ? openScreen('Artist', { artistId: a.id }) : openItem(a))} style={{ width: 120, alignItems: 'center' }}>
                          <Art src={shelves.artistsRanked ? a.artwork : buildUrl(a.artworkUrl)} label={a.name} size={110} round fallback={i + 1} />
                          <Text style={[styles.cardTitle, { textAlign: 'center' }]} numberOfLines={1}>{a.name}</Text>
                          <Text style={[styles.cardSub, { textAlign: 'center' }]} numberOfLines={1}>{shelves.artistsRanked ? (a.rank === 1 ? '#1 this week' : `${fmtCount(a.points)} pts`) : personLine(a)}</Text>
                        </Pressable>
                      )))}

                    {!sounds.length && !shelves.rising.length && !shelves.playlists.length && !shelves.artists.length && (
                      <View style={styles.empty}>
                        <Text style={styles.emptyTitle}>Nothing in {scopeName} yet</Text>
                        <Text style={styles.emptyText}>As people here post songs and make playlists, they show up on this page.</Text>
                      </View>
                    )}
                  </>
                )}
              </View>
            )}

            {chip !== 'all' && (
              <View style={{ paddingHorizontal: 16, marginTop: 16 }}>
                {grid.loading ? (
                  <View style={styles.grid}>{Array.from({ length: 6 }).map((_, i) => <View key={i} style={[styles.sk, { width: gridCard, height: gridCard }]} />)}</View>
                ) : grid.error ? (
                  <View style={styles.empty}>
                    <Text style={styles.emptyTitle}>{grid.error}</Text>
                    <Pressable onPress={() => setGridRetry((n) => n + 1)} style={styles.btn}><Text style={styles.btnText}>Try again</Text></Pressable>
                  </View>
                ) : grid.items.length === 0 ? (
                  chip === 'playlist' ? (
                    <View style={styles.empty}>
                      <Text style={styles.emptyTitle}>No public playlists from {scopeName} yet</Text>
                      <Text style={styles.emptyText}>Make one of yours public and it shows here for everyone nearby.</Text>
                      <Pressable onPress={() => openScreen('Playlists')} style={[styles.btn, { backgroundColor: t.primary }]}><Text style={styles.btnText}>Make a playlist</Text></Pressable>
                    </View>
                  ) : (
                    <View style={styles.empty}><Text style={styles.emptyTitle}>{chip === 'user' ? `No one in ${scopeName} yet` : `No songs from ${scopeName} yet`}</Text></View>
                  )
                ) : (
                  <>
                    <View style={styles.grid}>
                      {grid.items.map((item, i) => (
                        chip === 'playlist' ? (
                          <Pressable key={`${item.id}-${i}`} onPress={() => openItem(item)} style={{ width: gridCard }}>
                            <PlaylistCover item={item} index={i} size={gridCard} />
                            <Text style={styles.cardTitle} numberOfLines={1}>{item.name}</Text>
                            <Text style={styles.cardSub} numberOfLines={1}>{[item.subtitle, item.extra.songCount != null ? plural(item.extra.songCount, 'song', 'songs') : null].filter(Boolean).join(' · ')}</Text>
                          </Pressable>
                        ) : chip === 'user' ? (
                          <Pressable key={`${item.id}-${i}`} onPress={() => openItem(item)} style={{ width: gridCard, alignItems: 'center' }}>
                            <Art src={buildUrl(item.artworkUrl)} label={item.name} size={gridCard - 20} round fallback={i} />
                            <Text style={[styles.cardTitle, { textAlign: 'center' }]} numberOfLines={1}>{item.name}</Text>
                            <Text style={[styles.cardSub, { textAlign: 'center' }]} numberOfLines={1}>{personLine(item)}</Text>
                          </Pressable>
                        ) : (
                          <View key={`${item.id}-${i}`} style={{ width: gridCard }}>
                            <Pressable onPress={() => openItem(item)} accessibilityLabel={`Open ${item.name}`}><Art src={buildUrl(item.artworkUrl)} label={item.name} size={gridCard} fallback={i} /></Pressable>
                            {item.type === 'song' && <Pressable onPress={() => playSong(item)} style={[styles.play, { top: gridCard - 46 }]} accessibilityLabel={`Play ${item.name}`}><PlayGlyph /></Pressable>}
                            <Text style={styles.cardTitle} numberOfLines={1}>{item.name}</Text>
                            <Text style={styles.cardSub} numberOfLines={1}>{item.subtitle}</Text>
                          </View>
                        )
                      ))}
                    </View>
                    {grid.more && (
                      <Pressable onPress={loadMoreGrid} disabled={gridLoadingMore} style={[styles.btn, { marginTop: 16 }]}><Text style={styles.btnText}>{gridLoadingMore ? 'Loading…' : 'Show more'}</Text></Pressable>
                    )}
                  </>
                )}
              </View>
            )}
            <View style={{ marginTop: 24, paddingHorizontal: 16 }}><AdSlot placement="discover" /></View>
          </>
        )}

        {/* ═════ SEARCH ═════ */}
        {searching && !query && (
          <View style={{ paddingHorizontal: 16, marginTop: 14 }}>
            {recents.length > 0 ? (
              <>
                <View style={[styles.shelfHead, { paddingHorizontal: 0 }]}>
                  <Text style={styles.h2}>Recent searches</Text>
                  <Pressable onPress={clearRecents} hitSlop={8}><Text style={styles.seeAll}>Clear</Text></Pressable>
                </View>
                {recents.map((r, i) => (
                  <View key={`${r.kind}-${r.text}-${i}`} style={styles.recentRow}>
                    <Pressable onPress={() => runRecent(r)} style={styles.recentRun}>
                      {r.kind === 'search'
                        ? <View style={[styles.recentIcon]}><SearchGlyph size={18} /></View>
                        : <Art src={buildUrl(r.art)} label={r.text} size={44} round={r.kind === 'artist' || r.kind === 'listener'} fallback={i} radius={6} />}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.rowTitle} numberOfLines={1}>{r.text}</Text>
                        <Text style={styles.rowSub} numberOfLines={1}>{r.sub}</Text>
                      </View>
                    </Pressable>
                    <Pressable onPress={() => forget(r)} hitSlop={8} style={styles.recentX} accessibilityLabel={`Remove ${r.text}`}><CloseGlyph /></Pressable>
                  </View>
                ))}
              </>
            ) : <Text style={styles.emptyText}>Search songs, artists, listeners, playlists and lyrics in {scopeName}.</Text>}
          </View>
        )}

        {searching && !!query && (
          <View style={{ paddingHorizontal: 16, marginTop: 14 }}>
            {results.loading && !topResult && (
              <View style={{ gap: 10 }}>
                <View style={[styles.sk, { height: 96 }]} />
                <View style={[styles.sk, { height: 56 }]} />
                <View style={[styles.sk, { height: 56 }]} />
              </View>
            )}
            {!!results.error && <View style={styles.empty}><Text style={styles.emptyTitle}>{results.error}</Text></View>}
            {topResult && (
              <>
                <Text style={[styles.h2, { marginBottom: 10 }]}>Top result</Text>
                <View style={styles.top}>
                  <Pressable onPress={() => fromResults(openItem)(topResult)} style={styles.topOpen}>
                    {topResult.type === 'playlist' ? <PlaylistCover item={topResult} index={0} size={84} />
                      : <Art src={buildUrl(topResult.artworkUrl)} label={topResult.name} size={84} round={topResult.type === 'artist' || topResult.type === 'listener'} />}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.topName} numberOfLines={2}>{topResult.name}</Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {topResult.type === 'song' ? `Song · ${topResult.subtitle || ''}` : topResult.type === 'playlist' ? `Playlist${topResult.subtitle ? ` · ${topResult.subtitle}` : ''}` : personLine(topResult)}
                      </Text>
                    </View>
                  </Pressable>
                  {topResult.type === 'song' && (
                    <Pressable onPress={() => fromResults(playSong)(topResult)} style={[styles.topPlay, { backgroundColor: t.primary }]} accessibilityLabel={`Play ${topResult.name}`}><PlayGlyph size={18} color="#fff" /></Pressable>
                  )}
                </View>
              </>
            )}
            {songRows.length > 0 && (
              <>
                <Text style={[styles.h2, styles.gap]}>Songs</Text>
                {songRows.map((s, i) => (
                  <Pressable key={s.id} onPress={() => fromResults(playSong)(s)} style={styles.row} accessibilityLabel={`Play ${s.name} by ${s.subtitle || 'unknown artist'}`}>
                    <Art src={buildUrl(s.artworkUrl)} label={s.name} size={48} fallback={i + 4} radius={6} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowTitle} numberOfLines={1}>{s.name}</Text>
                      <Text style={styles.rowSub} numberOfLines={1}>{s.subtitle}</Text>
                    </View>
                    {s.score > 0 && <Text style={styles.rowMeta}>{plural(s.score, 'play', 'plays')}</Text>}
                  </Pressable>
                ))}
              </>
            )}
            {peopleRow.length > 0 && (
              <>
                <Text style={[styles.h2, styles.gap]}>People</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
                  {peopleRow.map((p, i) => (
                    <Pressable key={p.id} onPress={() => fromResults(openItem)(p)} style={{ width: 92, alignItems: 'center' }}>
                      <Art src={buildUrl(p.artworkUrl)} label={p.name} size={84} round fallback={i + 2} />
                      <Text style={[styles.cardTitle, { textAlign: 'center' }]} numberOfLines={1}>{p.name}</Text>
                      <Text style={[styles.cardSub, { textAlign: 'center' }]}>{roleOf(p) === 'artist' ? 'Artist' : 'Listener'}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </>
            )}
            {playlistRow.length > 0 && (
              <>
                <Text style={[styles.h2, styles.gap]}>Playlists</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                  {playlistRow.map((p, i) => (
                    <Pressable key={p.id} onPress={() => fromResults(openItem)(p)} style={{ width: card }}>
                      <PlaylistCover item={p} index={i} size={card} />
                      <Text style={styles.cardTitle} numberOfLines={1}>{p.name}</Text>
                      <Text style={styles.cardSub} numberOfLines={1}>{p.subtitle}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </>
            )}
            <LyricMatchesSection query={query} jurisdictionId={scopeId} placeName={scopeName} onCount={setLyricCount} />
            {nothingFound && (
              <View style={styles.empty}>
                <Text style={styles.emptyTitle}>Nothing in {scopeName} for “{query}”</Text>
                <Text style={styles.emptyText}>Check the spelling{searchAllHarlem ? ', or look across all of Harlem' : ''}.</Text>
                {searchAllHarlem && <Pressable onPress={() => setScope(DEFAULT_SCOPE)} style={styles.btn}><Text style={styles.btnText}>Search all of Harlem</Text></Pressable>}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <Modal visible={placeMenu} transparent animationType="fade" onRequestClose={() => setPlaceMenu(false)}>
        <Pressable style={styles.menuOverlay} onPress={() => setPlaceMenu(false)}>
          <View style={[styles.menu, { marginTop: insets.top + 60 }]}>
            {scopeChoices.map((o) => (
              <Pressable key={o.id} onPress={() => { setScope(o); setPlaceMenu(false); }} style={[styles.menuItem, o.id === scopeId && { backgroundColor: rgba(t.primary, 0.3) }]} accessibilityState={{ selected: o.id === scopeId }}>
                <Text style={styles.menuText}>{o.name}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  center: { alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#fff', fontWeight: '800' },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  head: { paddingHorizontal: 16 },
  title: { color: '#fff', fontSize: 34, fontWeight: '800', letterSpacing: -0.8 },
  place: { color: 'rgba(255,255,255,0.85)', fontSize: 19, fontFamily: SERIF, fontStyle: 'italic', textDecorationLine: 'underline' },
  searchbar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, marginTop: 14 },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, height: 46, paddingHorizontal: 14, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'transparent' },
  searchInput: { flex: 1, color: '#fff', fontSize: 15.5 },
  cancel: { paddingVertical: 8 },
  cancelText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  chips: { gap: 8, paddingHorizontal: 16, marginTop: 14 },
  chip: { paddingHorizontal: 16, height: 34, borderRadius: 17, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  chipText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  h2: { color: '#fff', fontSize: 20, fontWeight: '800' },
  gap: { marginTop: 22, marginBottom: 10 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { height: 100, borderRadius: 14, overflow: 'hidden', padding: 12, justifyContent: 'flex-end' },
  fan: { position: 'absolute', top: 14, width: 54, height: 54, borderRadius: 6 },
  tileName: { color: '#fff', fontSize: 16, fontWeight: '800', maxWidth: '70%' },
  tileCount: { color: 'rgba(255,255,255,0.8)', fontSize: 12, marginTop: 2 },
  shelfHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, marginBottom: 12 },
  seeAll: { color: 'rgba(255,255,255,0.75)', fontSize: 13.5, fontWeight: '700' },
  cardTitle: { color: '#fff', fontSize: 14, fontWeight: '800', marginTop: 8 },
  cardSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 2 },
  play: { position: 'absolute', top: 94, right: 8, width: 38, height: 38, borderRadius: 19, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingLeft: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, rowGap: 18 },
  sk: { borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 30, paddingHorizontal: 16 },
  emptyTitle: { color: '#fff', fontSize: 17, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: 'rgba(255,255,255,0.65)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  btn: { height: 46, paddingHorizontal: 18, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  btnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  recentRun: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  recentIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  recentX: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  rowSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 2 },
  rowMeta: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.06)' },
  topOpen: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  topName: { color: '#fff', fontSize: 22, fontWeight: '800' },
  topPlay: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', paddingLeft: 2 },
  menuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 16 },
  menu: { borderRadius: 16, backgroundColor: '#141826', padding: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  menuItem: { paddingHorizontal: 14, height: 50, borderRadius: 12, justifyContent: 'center' },
  menuText: { color: '#fff', fontSize: 15.5, fontWeight: '700' },
});
