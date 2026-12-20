// src/screens/PlaylistsScreen.tsx — "Your library", mobile port of web
// src/libraryPage.jsx (Nov 2026).
//
//   • Chips filter (All · By you · Following), Sort sorts, and the list/grid
//     switch changes the view. All three are remembered on this device.
//   • The playlist that's playing shows moving bars.
//   • Search covers your library first, then public playlists on Unis.
//   • Pinned: Liked Songs, Recently played, Your stats.
//   • Below your library: playlists from around your area (with "Start one
//     for the block" at the end of the row), Official picks, Popular on Unis.
//   • New playlist (here, or route param { new: true }) creates it and opens
//     it right away, ready to fill.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { ArrowUpDown, BarChart3, ChevronDown, EyeOff, Globe, Heart, History, ImagePlus, LayoutGrid, List, Lock, MapPin, Music, Plus, Search, X } from 'lucide-react-native';
import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import deviceStore from '../utils/deviceStore';
import { openScreen } from '../navigation/navigationRef';
import useScrollToTop from '../hooks/useScrollToTop';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import { Eq } from '../components/feed/FeedSections';
import { SERIF } from '../components/ui/kit';
import Sheet from '../components/ui/Sheet';

const VIEW_KEY = 'unis-library-view';
const CHIPS = [{ id: 'all', label: 'All' }, { id: 'mine', label: 'By you' }, { id: 'following', label: 'Following' }];
const SORTS = [{ id: 'recents', label: 'Recents' }, { id: 'az', label: 'Alphabetical' }, { id: 'creator', label: 'Creator' }, { id: 'songs', label: 'Most songs' }];
const readView = () => {
  try {
    const v = JSON.parse(deviceStore.getItem(VIEW_KEY) || '{}');
    return { chip: CHIPS.some((c) => c.id === v.chip) ? v.chip : 'all', sort: SORTS.some((o) => o.id === v.sort) ? v.sort : 'recents', view: v.view === 'grid' ? 'grid' : 'list' };
  } catch { return { chip: 'all', sort: 'recents', view: 'list' }; }
};
const idOf = (pl: any) => pl?.playlistId || pl?.id;
const songsWord = (n: number) => `${n} song${n === 1 ? '' : 's'}`;

const Cover: React.FC<{ pl: any; size: number; radius?: number }> = ({ pl, size, radius = 10 }) => {
  const t = useUnisTheme();
  const [broken, setBroken] = useState(false);
  const cover = pl.coverImageUrl && !broken ? buildUrl(pl.coverImageUrl) : null;
  const art = (pl.firstFourArtworks || []).filter(Boolean).map((u: string) => buildUrl(u)).filter(Boolean) as string[];
  const box = { width: size, height: size, borderRadius: radius, overflow: 'hidden' as const, backgroundColor: mix(t.primary, '#07090f', 0.55) };
  if (cover) return <Image source={{ uri: cover }} style={box} onError={() => setBroken(true)} />;
  if (art.length >= 4) {
    return (
      <View style={[box, { flexDirection: 'row', flexWrap: 'wrap' }]}>
        {art.slice(0, 4).map((u, i) => <Image key={`${u}-${i}`} source={{ uri: u }} style={{ width: size / 2, height: size / 2 }} />)}
      </View>
    );
  }
  if (art.length > 0) return <Image source={{ uri: art[0] }} style={box} />;
  return <View style={[box, styles.coverEmpty]}><Music size={size * 0.3} color="rgba(255,255,255,0.75)" /></View>;
};

export default function PlaylistsScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const lift = useBottomBarLift();
  const { width } = useWindowDimensions();
  const { user, isGuest } = useAuth();
  const signedIn = !!user && !isGuest;
  const feedback = useFeedback();
  const { playlists = [], followedPlaylists = [], refreshPlaylists, loadFollowedPlaylists, currentMedia, isPlaying } = usePlayer();
  const scrollRef = useScrollToTop('Playlists');
  const home = (user as any)?.jurisdiction || null;
  const homeName = home?.name || 'your area';

  const [{ chip, sort, view }, setPrefs] = useState(readView);
  const setPref = (patch: Partial<ReturnType<typeof readView>>) => setPrefs((prev) => {
    const next = { ...prev, ...patch };
    deviceStore.setItem(VIEW_KEY, JSON.stringify(next));
    return next;
  });
  const [sortOpen, setSortOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [onUnis, setOnUnis] = useState<{ status: string; items: any[] }>({ status: 'idle', items: [] });
  const [refreshing, setRefreshing] = useState(false);
  const [createType, setCreateType] = useState<null | 'personal' | 'community'>(null);

  useEffect(() => {
    if (!signedIn) return;
    refreshPlaylists?.();
    loadFollowedPlaylists?.();
  }, [signedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Route param { new: true, type? } opens the new-playlist sheet.
  useEffect(() => {
    if (route.params?.new) {
      setCreateType(route.params?.type === 'community' ? 'community' : 'personal');
      nav.setParams?.({ new: undefined, type: undefined });
    }
  }, [route.params?.new]); // eslint-disable-line react-hooks/exhaustive-deps

  const [rails, setRails] = useState<{ local: any[] | null; official: any[] | null; popular: any[] | null }>({ local: null, official: null, popular: null });
  const loadRails = useCallback(async () => {
    const get = (url: string) => axiosInstance.get(url).then((r) => r.data || []).catch((err) => { console.error(`[Library] ${url} failed:`, err?.message); return []; });
    const [local, official, popular] = await Promise.all([
      home?.jurisdictionId ? get(`/v1/playlists/community/${home.jurisdictionId}`) : Promise.resolve([]),
      get('/v1/playlists/official'),
      get('/v1/playlists/discover'),
    ]);
    setRails({ local, official, popular });
  }, [home?.jurisdictionId]);
  useEffect(() => { loadRails(); }, [loadRails]);

  const library = useMemo(() => {
    const seen = new Set<string>();
    const out: any[] = [];
    playlists.forEach((pl: any) => { const id = idOf(pl); if (id && !seen.has(String(id))) { seen.add(String(id)); out.push({ ...pl, id, mine: true }); } });
    followedPlaylists.forEach((pl: any) => { const id = idOf(pl); if (id && !seen.has(String(id))) { seen.add(String(id)); out.push({ ...pl, id, mine: false }); } });
    return out;
  }, [playlists, followedPlaylists]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = library.filter((pl) => (chip === 'mine' ? pl.mine : chip === 'following' ? !pl.mine : true));
    if (q) list = list.filter((pl) => `${pl.name} ${pl.creatorName || ''}`.toLowerCase().includes(q));
    const by: Record<string, (a: any, b: any) => number> = {
      recents: (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0),
      az: (a, b) => (a.name || '').localeCompare(b.name || ''),
      creator: (a, b) => (a.mine ? 'You' : a.creatorName || '').localeCompare(b.mine ? 'You' : b.creatorName || '') || (a.name || '').localeCompare(b.name || ''),
      songs: (a, b) => (b.songCount || 0) - (a.songCount || 0),
    };
    return [...list].sort(by[sort]);
  }, [library, chip, sort, query]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setOnUnis({ status: 'idle', items: [] }); return undefined; }
    setOnUnis((prev) => ({ ...prev, status: 'loading' }));
    const id = setTimeout(() => {
      axiosInstance.get(`/v1/playlists/search?q=${encodeURIComponent(q)}`)
        .then((r) => setOnUnis({ status: 'ready', items: r.data || [] }))
        .catch((err) => { console.error('[Library] search failed:', err?.message); setOnUnis({ status: 'ready', items: [] }); });
    }, 300);
    return () => clearTimeout(id);
  }, [query]);

  const libraryIds = useMemo(() => new Set(library.map((pl) => String(pl.id))), [library]);
  const unisHits = onUnis.items.filter((pl) => !libraryIds.has(String(idOf(pl))));
  const origin: any = (currentMedia as any)?.origin;
  const playingId = isPlaying && origin?.type === 'playlist' ? String(origin.playlistId) : null;
  const open = (pl: any) => openScreen('Playlist', { playlistId: idOf(pl) });
  const subFor = (pl: any) => {
    if (pl.type === 'community') return `Community · ${pl.mine ? 'You' : pl.creatorName || 'Unis'}`;
    if (pl.type === 'official') return 'Official · Unis';
    if (pl.mine) return `Playlist · ${songsWord(pl.songCount || 0)}`;
    return `Playlist · ${pl.creatorName || 'Unis'}`;
  };
  const sortLabel = (SORTS.find((o) => o.id === sort) || SORTS[0]).label;
  const mineCount = library.filter((pl) => pl.mine).length;
  const savedCount = library.length - mineCount;
  const openCreate = (type: 'personal' | 'community' = 'personal') => {
    if (!signedIn) { feedback.info('Sign in to make playlists.'); return; }
    setCreateType(type);
  };
  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refreshPlaylists?.(), loadFollowedPlaylists?.(), loadRails()]);
    setRefreshing(false);
  };

  const gridW = (width - 32 - 12) / 2;
  const accent = mix(t.primary, '#ffffff', 0.45);

  const rail = (key: string, title: React.ReactNode, items: any[] | null, endCard: React.ReactNode = null) => {
    if (!items?.length && !endCard) return null;
    return (
      <View style={{ marginTop: 28 }} key={key}>
        <Text style={[styles.h2, { paddingHorizontal: 16 }]}>{title}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
          {(items || []).map((pl) => (
            <Pressable key={idOf(pl)} onPress={() => open(pl)} style={{ width: 140 }}>
              <Cover pl={pl} size={140} />
              <Text style={styles.cardName} numberOfLines={1}>{pl.name}</Text>
              <Text style={styles.cardSub} numberOfLines={1}>{songsWord(pl.songCount || 0)}{pl.followerCount ? ` · ${pl.followerCount.toLocaleString()} saves` : ''}</Text>
            </Pressable>
          ))}
          {endCard}
        </ScrollView>
      </View>
    );
  };

  const row = (pl: any, playing: boolean) => (
    <Pressable key={pl.id} onPress={() => open(pl)} style={[styles.row, playing && { backgroundColor: rgba(t.primary, 0.18) }]} accessibilityLabel={`${pl.name}${playing ? ', playing' : ''}`}>
      <Cover pl={pl} size={56} radius={8} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.rowName, playing && { color: accent }]} numberOfLines={1}>{pl.name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {pl.type !== 'community' && pl.type !== 'official' && pl.mine && pl.visibility === 'private' && <Lock size={11} color="rgba(255,255,255,0.6)" />}
          <Text style={styles.rowSub} numberOfLines={1}>{subFor(pl)}</Text>
        </View>
      </View>
      {playing && <Eq on />}
    </Pressable>
  );

  const libraryBody = () => {
    if (shown.length === 0) {
      if (query.trim()) return <Text style={styles.note}>Nothing in your library matches “{query.trim()}”.</Text>;
      if (library.length === 0) {
        return (
          <View style={styles.empty}>
            <View style={[styles.emptyIcon, { backgroundColor: rgba(t.primary, 0.35) }]}><Music size={26} color="#fff" /></View>
            <Text style={styles.emptyTitle}>Start your <Text style={styles.em}>first</Text> playlist</Text>
            <Text style={styles.emptySub}>Collect the songs you love from your block and beyond. Saved playlists show up here too.</Text>
            <Pressable onPress={() => openCreate()} style={[styles.btn, { backgroundColor: t.primary }]}><Plus size={16} color="#fff" /><Text style={styles.btnText}>New playlist</Text></Pressable>
          </View>
        );
      }
      return <Text style={styles.note}>{chip === 'mine' ? 'You haven’t made a playlist yet.' : 'You haven’t saved anyone else’s playlist yet.'}</Text>;
    }
    if (view === 'grid') {
      return (
        <View style={styles.grid}>
          {shown.map((pl) => {
            const playing = playingId === String(pl.id);
            return (
              <Pressable key={pl.id} onPress={() => open(pl)} style={{ width: gridW }} accessibilityLabel={`${pl.name}${playing ? ', playing' : ''}`}>
                <Cover pl={pl} size={gridW} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
                  {playing && <Eq on />}
                  <Text style={[styles.cardName, { marginTop: 0, flex: 1 }, playing && { color: accent }]} numberOfLines={1}>{pl.name}</Text>
                </View>
                <Text style={styles.cardSub} numberOfLines={1}>{subFor(pl)}</Text>
              </Pressable>
            );
          })}
        </View>
      );
    }
    return <View style={{ paddingHorizontal: 8 }}>{shown.map((pl) => row(pl, playingId === String(pl.id)))}</View>;
  };

  return (
    <View style={styles.root}>
      <ScrollView ref={scrollRef as any} contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: lift + 120 }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#fff" />}>
        <View style={styles.glowWrap} pointerEvents="none"><View style={[styles.glow, { backgroundColor: rgba(t.primary, 0.35) }]} /></View>
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Your <Text style={styles.em}>library</Text></Text>
            <Text style={styles.sub}>{signedIn ? (library.length ? `${mineCount} playlist${mineCount === 1 ? '' : 's'} · ${savedCount} saved` : 'Nothing saved yet') : 'Sign in to build yours'}</Text>
          </View>
          {signedIn && (
            <Pressable onPress={() => setSearchOpen((o) => !o)} style={styles.round} accessibilityLabel="Search your library" accessibilityState={{ expanded: searchOpen }}><Search size={18} color="#fff" /></Pressable>
          )}
          <Pressable onPress={() => openCreate()} style={[styles.round, { backgroundColor: t.primary, borderColor: t.primary }]} accessibilityLabel="New playlist"><Plus size={19} color="#fff" /></Pressable>
        </View>

        {!signedIn ? (
          <View style={styles.guest}>
            <Text style={styles.emptyTitle}>Make it <Text style={styles.em}>yours</Text></Text>
            <Text style={styles.emptySub}>Sign in to make playlists, save other people’s, and earn from every listener you bring.</Text>
          </View>
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityRole="tablist">
              {CHIPS.map((c) => (
                <Pressable key={c.id} onPress={() => setPref({ chip: c.id })} style={[styles.chip, chip === c.id && { backgroundColor: '#fff', borderColor: '#fff' }]} accessibilityRole="tab" accessibilityState={{ selected: chip === c.id }}>
                  <Text style={[styles.chipText, chip === c.id && { color: '#07090f' }]}>{c.label}</Text>
                </Pressable>
              ))}
            </ScrollView>

            {searchOpen && (
              <View style={styles.search}>
                <Search size={15} color="rgba(255,255,255,0.6)" />
                <TextInput value={query} onChangeText={setQuery} placeholder="Search your library" placeholderTextColor="rgba(255,255,255,0.45)" style={styles.searchInput} autoFocus autoCorrect={false} returnKeyType="search" />
                {!!query && <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search"><X size={15} color="#fff" /></Pressable>}
              </View>
            )}

            <View style={styles.tools}>
              <Pressable onPress={() => setSortOpen(true)} style={styles.tool} accessibilityLabel={`Sort: ${sortLabel}`}>
                <ArrowUpDown size={14} color="#fff" /><Text style={styles.toolText}>{sortLabel}</Text><ChevronDown size={14} color="#fff" />
              </Pressable>
              <Pressable onPress={() => setPref({ view: view === 'list' ? 'grid' : 'list' })} style={styles.toolIcon} accessibilityLabel={view === 'list' ? 'Show as grid' : 'Show as list'}>
                {view === 'list' ? <LayoutGrid size={17} color="#fff" /> : <List size={17} color="#fff" />}
              </Pressable>
            </View>

            {!query.trim() && (
              <View style={styles.pins}>
                <Pressable onPress={() => openScreen('Liked')} style={styles.pin}>
                  <View style={[styles.pinArt, { backgroundColor: t.primary }]}><Heart size={20} color="#fff" fill="#fff" /></View>
                  <View style={{ flex: 1 }}><Text style={styles.pinTitle}>Liked Songs</Text><Text style={styles.pinSub}>Playlist · pinned</Text></View>
                </Pressable>
                <Pressable onPress={() => openScreen('Recent')} style={styles.pin}>
                  <View style={[styles.pinArt, { backgroundColor: rgba(t.primary, 0.45) }]}><History size={20} color="#fff" /></View>
                  <View style={{ flex: 1 }}><Text style={styles.pinTitle}>Recently played</Text><Text style={styles.pinSub}>Library</Text></View>
                </Pressable>
                <Pressable onPress={() => openScreen('Stats')} style={[styles.pin, { width: '100%' }]}>
                  <View style={[styles.pinArt, { backgroundColor: rgba(t.primary, 0.45) }]}><BarChart3 size={20} color="#fff" /></View>
                  <View style={{ flex: 1 }}><Text style={styles.pinTitle}>Your stats</Text><Text style={styles.pinSub}>Library</Text></View>
                </Pressable>
              </View>
            )}

            {libraryBody()}

            {query.trim().length >= 2 && (
              <View style={{ marginTop: 24 }}>
                <Text style={[styles.h2, { paddingHorizontal: 16 }]}>On <Text style={styles.em}>Unis</Text></Text>
                {onUnis.status === 'loading' && <Text style={styles.note}>Searching…</Text>}
                {onUnis.status === 'ready' && unisHits.length === 0 && <Text style={styles.note}>No public playlists match “{query.trim()}”.</Text>}
                <View style={{ paddingHorizontal: 8 }}>{unisHits.map((pl) => row({ ...pl, id: idOf(pl) }, false))}</View>
              </View>
            )}
          </>
        )}

        {!query.trim() && (
          <>
            {rail('local', <>Around <Text style={styles.em}>{homeName}</Text></>, rails.local, signedIn && home?.jurisdictionId ? (
              <Pressable onPress={() => openCreate('community')} style={{ width: 140 }}>
                <View style={[styles.startCover, { borderColor: rgba(accent, 0.6) }]}><Plus size={30} color="#fff" /></View>
                <Text style={styles.cardName} numberOfLines={1}>Start one for the block</Text>
                <Text style={styles.cardSub} numberOfLines={2}>Neighbors suggest, votes decide</Text>
              </Pressable>
            ) : null)}
            {rail('official', 'Official picks', rails.official)}
            {rail('popular', <>Popular on <Text style={styles.em}>Unis</Text></>, rails.popular)}
          </>
        )}
      </ScrollView>

      <Sheet visible={sortOpen} onClose={() => setSortOpen(false)} title="Sort by">
        <View style={{ gap: 4 }}>
          {SORTS.map((o) => (
            <Pressable key={o.id} onPress={() => { setPref({ sort: o.id }); setSortOpen(false); }} style={[styles.sortRow, sort === o.id && { backgroundColor: rgba(t.primary, 0.3) }]} accessibilityState={{ selected: sort === o.id }}>
              <Text style={styles.sortText}>{o.label}</Text>
            </Pressable>
          ))}
        </View>
      </Sheet>

      {createType && signedIn && (
        <NewPlaylistSheet
          home={home}
          initialType={createType}
          onClose={() => setCreateType(null)}
          onCreated={(pl, name) => {
            refreshPlaylists?.();
            feedback.success(pl?.type === 'community' ? `“${name}” is live for ${homeName}` : `Playlist “${name}” created`);
            setCreateType(null);
            const id = idOf(pl);
            if (id) openScreen('Playlist', { playlistId: id });
          }}
          onError={(err) => feedback.error(errorMessage(err, "Couldn't create the playlist. Try again."))}
        />
      )}
    </View>
  );
}

function NewPlaylistSheet({ home, initialType, onClose, onCreated, onError }: { home: any; initialType: 'personal' | 'community'; onClose: () => void; onCreated: (pl: any, name: string) => void; onError: (err: any) => void }) {
  const t = useUnisTheme();
  const feedback = useFeedback();
  const [name, setName] = useState('');
  const [type, setType] = useState<'personal' | 'community'>(initialType === 'community' && home?.jurisdictionId ? 'community' : 'personal');
  const [visibility, setVisibility] = useState<'private' | 'unlisted' | 'public'>('private');
  const [description, setDescription] = useState('');
  const [cover, setCover] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const pickCover = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: true, aspect: [1, 1] });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    if (a.fileSize && a.fileSize > 5 * 1024 * 1024) { feedback.error('Cover images must be under 5 MB. Pick a smaller one.'); return; }
    const ext = (a.uri.split('.').pop() || 'jpg').toLowerCase();
    setCover({ uri: a.uri, name: a.fileName || `cover.${ext}`, type: a.mimeType || `image/${ext === 'png' ? 'png' : 'jpeg'}` });
  };

  const create = async () => {
    const clean = name.trim();
    if (!clean || saving) return;
    setSaving(true);
    try {
      let coverImageUrl: string | null = null;
      if (cover) {
        const fd = new FormData();
        fd.append('cover', cover as any);
        const up = await axiosInstance.post('/v1/playlists/cover', fd);
        coverImageUrl = up.data?.coverImageUrl || null;
      }
      const community = type === 'community';
      const res = await axiosInstance.post('/v1/playlists', {
        name: clean, type: community ? 'community' : 'personal', visibility: community ? 'public' : visibility,
        description: description.trim() || null, jurisdictionId: community ? home?.jurisdictionId : null, coverImageUrl,
      });
      onCreated(res.data, clean);
    } catch (err: any) {
      console.error('[Library] create failed:', err?.response?.status, err?.message);
      onError(err);
      setSaving(false);
    }
  };

  const segBtn = (on: boolean, onPress: () => void, children: React.ReactNode, key: string) => (
    <Pressable key={key} onPress={onPress} style={[styles.segBtn, on && { backgroundColor: '#fff' }]} accessibilityState={{ selected: on }}>{children}</Pressable>
  );

  return (
    <Sheet visible onClose={() => { if (!saving) onClose(); }} title="New playlist" dismissable={!saving}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ gap: 16 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-end' }}>
            <Pressable onPress={pickCover} style={[styles.sheetCover, { backgroundColor: rgba(t.primary, 0.3) }]} accessibilityLabel={cover ? 'Change cover' : 'Add a cover'}>
              {cover ? <Image source={{ uri: cover.uri }} style={StyleSheet.absoluteFill} /> : <ImagePlus size={24} color="#fff" />}
            </Pressable>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={styles.label}>Name</Text>
              <TextInput value={name} onChangeText={setName} maxLength={100} autoFocus placeholder={type === 'community' ? 'e.g. Harlem After Dark' : 'e.g. Late Night Vibes'} placeholderTextColor="rgba(255,255,255,0.4)" style={styles.input} returnKeyType="done" onSubmitEditing={create} />
            </View>
          </View>
          {!!home?.jurisdictionId && (
            <View style={{ gap: 6 }}>
              <Text style={styles.label}>Type</Text>
              <View style={styles.seg}>
                {segBtn(type === 'personal', () => setType('personal'), <Text style={[styles.segText, type === 'personal' && { color: '#07090f' }]}>Just mine</Text>, 'p')}
                {segBtn(type === 'community', () => setType('community'), <><MapPin size={13} color={type === 'community' ? '#07090f' : '#fff'} /><Text style={[styles.segText, type === 'community' && { color: '#07090f' }]}>For {home.name}</Text></>, 'c')}
              </View>
              {type === 'community' && <Text style={styles.hint}>Public to everyone. Neighbors suggest songs and the votes decide what stays.</Text>}
            </View>
          )}
          {type === 'community' ? (
            <View style={{ gap: 6 }}>
              <Text style={styles.label}>Description (optional)</Text>
              <TextInput value={description} onChangeText={setDescription} maxLength={500} placeholder="What's this playlist for?" placeholderTextColor="rgba(255,255,255,0.4)" style={styles.input} />
            </View>
          ) : (
            <View style={{ gap: 6 }}>
              <Text style={styles.label}>Who can see it</Text>
              <View style={styles.seg}>
                {([['private', 'Private', Lock], ['unlisted', 'Unlisted', EyeOff], ['public', 'Public', Globe]] as const).map(([v, label, Icon]) =>
                  segBtn(visibility === v, () => setVisibility(v), <><Icon size={13} color={visibility === v ? '#07090f' : '#fff'} /><Text style={[styles.segText, visibility === v && { color: '#07090f' }]}>{label}</Text></>, v))}
              </View>
              <Text style={styles.hint}>
                {visibility === 'private' && 'Only you can open it.'}
                {visibility === 'unlisted' && 'Anyone with the link can open it. It won’t appear in search.'}
                {visibility === 'public' && 'Anyone can open it, and it shows up in search.'}
              </Text>
            </View>
          )}
          <Pressable onPress={create} disabled={!name.trim() || saving} style={[styles.btn, { backgroundColor: t.primary, alignSelf: 'stretch' }, (!name.trim() || saving) && { opacity: 0.5 }]}>
            <Text style={styles.btnText}>{saving ? 'Creating…' : 'Create and open'}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  glowWrap: { position: 'absolute', top: -120, left: 0, right: 0, height: 300, alignItems: 'center' },
  glow: { width: 420, height: 300, borderRadius: 210, opacity: 0.6 },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  title: { color: '#fff', fontSize: 34, fontWeight: '800', letterSpacing: -0.8 },
  sub: { color: 'rgba(255,255,255,0.65)', fontSize: 14, marginTop: 2 },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.06)' },
  guest: { margin: 16, padding: 20, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.05)', gap: 8, alignItems: 'center' },
  chips: { gap: 8, paddingHorizontal: 16, marginTop: 16 },
  chip: { paddingHorizontal: 16, height: 34, borderRadius: 17, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  chipText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 12, paddingHorizontal: 12, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.08)' },
  searchInput: { flex: 1, color: '#fff', fontSize: 15 },
  tools: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, marginTop: 12, marginBottom: 6 },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34 },
  toolText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  toolIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  pins: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, marginBottom: 12 },
  pin: { width: '48.5%', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)' },
  pinArt: { width: 44, height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  pinTitle: { color: '#fff', fontSize: 14, fontWeight: '800' },
  pinSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8, borderRadius: 12 },
  rowName: { color: '#fff', fontSize: 15, fontWeight: '700' },
  rowSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16, rowGap: 18 },
  coverEmpty: { alignItems: 'center', justifyContent: 'center' },
  cardName: { color: '#fff', fontSize: 14, fontWeight: '800', marginTop: 8 },
  cardSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 2 },
  startCover: { width: 140, height: 140, borderRadius: 10, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  h2: { color: '#fff', fontSize: 21, fontWeight: '800', marginBottom: 12 },
  note: { color: 'rgba(255,255,255,0.65)', fontSize: 14, paddingHorizontal: 16, paddingVertical: 10 },
  empty: { alignItems: 'center', gap: 10, padding: 24 },
  emptyIcon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: '#fff', fontSize: 22, fontWeight: '800', textAlign: 'center' },
  emptySub: { color: 'rgba(255,255,255,0.7)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 48, paddingHorizontal: 20, borderRadius: 24 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  sortRow: { height: 50, borderRadius: 12, paddingHorizontal: 14, justifyContent: 'center' },
  sortText: { color: '#fff', fontSize: 15.5, fontWeight: '700' },
  sheetCover: { width: 84, height: 84, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  label: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  input: { height: 46, borderRadius: 12, paddingHorizontal: 12, color: '#fff', fontSize: 15.5, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  seg: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  segBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 34, borderRadius: 999 },
  segText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  hint: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, lineHeight: 17 },
});
