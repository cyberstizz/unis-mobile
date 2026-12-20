// src/screens/LibraryLists.tsx — mobile port of web src/LibraryLists.jsx.
//
//   LikedSongsScreen     (route 'Liked')  search, sort, and genre chips that
//                        change what Play and Shuffle play (only the songs
//                        shown go into the queue).
//   RecentlyPlayedScreen (route 'Recent') the same list on every device,
//                        grouped by day. "Remove from recently played" only
//                        hides a song here; its plays still count.
//   JumpBackIn           the Feed's row: Liked Songs + what you played last.
// Tap a row to play it; ⋯ or a long-press opens the song menu.
import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowUpDown, ChevronLeft, ChevronRight, Ellipsis, Heart, History, Play, Search, Shuffle, X } from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import axiosInstance from '../services/axiosInstance';
import { songToTrack } from '../utils/songTrack';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import SongMenu, { songMenuLongPress } from '../components/SongMenu';
import { Art, Wash } from '../components/ui/kit';

const totalTime = (songs: any[]) => {
  const ms = songs.reduce((n, s) => n + (s.duration || 0), 0);
  const min = Math.round(ms / 60000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} hr ${min % 60} min`;
};
const fmtLen = (ms: number) => { const s = Math.round((ms || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const SORTS = [
  { id: 'recent', label: 'Recently liked' },
  { id: 'title', label: 'Title' },
  { id: 'artist', label: 'Artist' },
];

const trackOf = (song: any, source: string) => {
  const t: any = songToTrack(song, source);
  return t ? { ...t, duration: song.duration || 0, genre: song.genre?.name || null } : null;
};

const BackBar: React.FC<{ title?: string }> = ({ title }) => {
  const nav = useNavigation<any>();
  return (
    <View style={styles.back}>
      <Pressable onPress={() => (nav.canGoBack() ? nav.goBack() : openScreen('Playlists'))} hitSlop={10} style={styles.backBtn} accessibilityLabel="Back">
        <ChevronLeft size={24} color="#fff" />
      </Pressable>
      {!!title && <Text style={styles.backTitle}>{title}</Text>}
    </View>
  );
};

const LibRow: React.FC<{ t: any; onPlay: (t: any) => void; onMenu: (t: any) => void; right: React.ReactNode; sub: string }> = ({ t, onPlay, onMenu, right, sub }) => (
  <View style={styles.row}>
    <Pressable onPress={() => onPlay(t)} {...songMenuLongPress(t, onMenu)} style={({ pressed }) => [styles.rowMain, pressed && { opacity: 0.75 }]}>
      <Art uri={t.artworkUrl} style={styles.rowArt} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>{t.title}</Text>
        <Text style={styles.rowSub} numberOfLines={1}>{sub}</Text>
      </View>
      {right}
    </Pressable>
    <Pressable onPress={() => onMenu(t)} hitSlop={8} style={styles.more} accessibilityLabel={`More options for ${t.title}`}>
      <Ellipsis size={18} color="rgba(255,255,255,0.7)" />
    </Pressable>
  </View>
);

const Ghosts: React.FC<{ n?: number }> = ({ n = 6 }) => (
  <View>{Array.from({ length: n }, (_, i) => <View key={i} style={styles.ghost} />)}</View>
);

const Empty: React.FC<{ icon: React.ReactNode; title: string; text: string }> = ({ icon, title, text }) => (
  <View style={styles.empty}>
    <View style={styles.emptyIcon}>{icon}</View>
    <Text style={styles.emptyTitle}>{title}</Text>
    <Text style={styles.emptyText}>{text}</Text>
    <Pressable onPress={() => openScreen('Discover')} style={styles.btn}><Text style={styles.btnText}>Find songs near you</Text></Pressable>
  </View>
);

// ============================================================================
// LIKED SONGS
// ============================================================================
export function LikedSongsScreen() {
  const t = useUnisTheme();
  const lift = useBottomBarLift();
  const { requestPlayCollection, requestPlay } = usePlayer();
  const feedback = useFeedback();
  const [rows, setRows] = useState<{ at: string; t: any }[] | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('recent');
  const [genre, setGenre] = useState('all');
  const [sortOpen, setSortOpen] = useState(false);
  const [menu, setMenu] = useState<{ song: any; key: number } | null>(null);

  useEffect(() => {
    let off = false;
    axiosInstance.get('/v1/me/liked-songs')
      .then((res) => { if (!off) setRows((Array.isArray(res.data) ? res.data : []).map((r: any) => ({ at: r.likedAt, t: trackOf(r.song, 'liked') })).filter((r: any) => r.t)); })
      .catch((err) => { if (!off) { setRows([]); feedback.error(errorMessage(err, 'Couldn’t load your liked songs.')); } });
    return () => { off = true; };
  }, [feedback]);

  const genres = useMemo(() => {
    const counts = new Map<string, number>();
    (rows || []).forEach((r) => { if (r.t.genre) counts.set(r.t.genre, (counts.get(r.t.genre) || 0) + 1); });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([g, n]) => ({ g, n }));
  }, [rows]);

  const shown = useMemo(() => {
    let list = (rows || []).slice();
    if (genre !== 'all') list = list.filter((r) => r.t.genre === genre);
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((r) => `${r.t.title} ${r.t.artist}`.toLowerCase().includes(q));
    if (sort === 'title') list.sort((a, b) => a.t.title.localeCompare(b.t.title));
    if (sort === 'artist') list.sort((a, b) => a.t.artist.localeCompare(b.t.artist));
    return list;
  }, [rows, genre, query, sort]);

  const filtered = genre !== 'all' || !!query.trim();
  const play = (shuffle: boolean) => {
    const tracks = shown.map((r) => r.t);
    if (!tracks.length) return;
    requestPlayCollection({ tracks, playlist: { playlistId: 'liked-songs', name: 'Liked Songs' }, shuffle });
  };

  const header = (
    <View>
      <BackBar />
      <View style={styles.hero}>
        <LinearGradient colors={[t.primary, mix(t.primary, '#07090f', 0.55)]} style={styles.cover}>
          <Heart size={46} color="#fff" fill="#fff" />
        </LinearGradient>
        <View style={{ flex: 1 }}>
          <Text style={styles.kicker}>Playlist</Text>
          <Text style={styles.h1}>Liked Songs</Text>
          <Text style={styles.heroSub}>{rows ? `${rows.length} ${rows.length === 1 ? 'song' : 'songs'}${rows.length ? ` · ${totalTime(rows.map((r) => r.t))}` : ''}` : 'Loading…'}</Text>
        </View>
      </View>
      {rows && rows.length > 0 && (
        <>
          <View style={styles.actions}>
            <Pressable onPress={() => play(false)} disabled={!shown.length} style={[styles.play, { backgroundColor: t.primary }, !shown.length && styles.off]}>
              <Play size={18} color="#fff" fill="#fff" /><Text style={styles.playText}>Play</Text>
            </Pressable>
            <Pressable onPress={() => play(true)} disabled={!shown.length} style={[styles.btn, styles.btnRow, !shown.length && styles.off]}>
              <Shuffle size={17} color="#fff" /><Text style={styles.btnText}>Shuffle</Text>
            </Pressable>
          </View>
          <View style={styles.tools}>
            <View style={styles.find}>
              <Search size={15} color="rgba(255,255,255,0.6)" />
              <TextInput value={query} onChangeText={setQuery} placeholder="Search liked songs" placeholderTextColor="rgba(255,255,255,0.45)" style={styles.findInput} accessibilityLabel="Search liked songs" />
              {!!query && <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search"><X size={14} color="#fff" /></Pressable>}
            </View>
            <Pressable onPress={() => setSortOpen((v) => !v)} style={styles.chip} accessibilityState={{ expanded: sortOpen }}>
              <ArrowUpDown size={14} color="#fff" /><Text style={styles.chipText}>{SORTS.find((x) => x.id === sort)?.label}</Text>
            </Pressable>
          </View>
          {sortOpen && (
            <View style={styles.sortMenu}>
              {SORTS.map((o) => (
                <Pressable key={o.id} onPress={() => { setSort(o.id); setSortOpen(false); }} style={styles.sortItem} accessibilityRole="radio" accessibilityState={{ checked: sort === o.id }}>
                  <Text style={[styles.sortText, sort === o.id && { color: t.textAccent }]}>{o.label}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {genres.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              <Pressable onPress={() => setGenre('all')} style={[styles.chip, genre === 'all' && styles.chipOn]}><Text style={[styles.chipText, genre === 'all' && styles.chipTextOn]}>All</Text></Pressable>
              {genres.map(({ g, n }) => (
                <Pressable key={g} onPress={() => setGenre(g)} style={[styles.chip, genre === g && styles.chipOn]}>
                  <Text style={[styles.chipText, genre === g && styles.chipTextOn]}>{g} <Text style={{ opacity: 0.6 }}>{n}</Text></Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {filtered && shown.length > 0 && (
            <Text style={styles.note}>{genre !== 'all' ? `${genre} filter on` : 'Search on'}: Play and Shuffle only use these {shown.length} {shown.length === 1 ? 'song' : 'songs'}.</Text>
          )}
        </>
      )}
      {!rows && <Ghosts />}
    </View>
  );

  return (
    <View style={styles.root}>
      <FlatList
        data={rows ? shown : []}
        keyExtractor={(r, i) => `${r.t.id}-${i}`}
        ListHeaderComponent={header}
        renderItem={({ item: r }) => (
          <LibRow t={r.t} onPlay={(x) => requestPlay(x)} onMenu={(x) => setMenu({ song: x, key: Date.now() })}
            sub={`${r.t.artist}${r.t.genre ? ` · ${r.t.genre}` : ''}`}
            right={<View style={styles.rowRight}><Text style={styles.rowTime}>{fmtLen(r.t.duration)}</Text><Heart size={16} color={t.textAccent} fill={t.textAccent} /></View>} />
        )}
        ListEmptyComponent={rows && rows.length === 0
          ? <Empty icon={<Heart size={26} color="#fff" />} title="Songs you like live here" text="Tap the heart on any song and it lands here." />
          : rows && shown.length === 0 ? <Text style={styles.note}>No liked songs match.</Text> : null}
        contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: lift + 120 }}
        keyboardShouldPersistTaps="handled"
      />
      {menu && <SongMenu key={menu.key} song={menu.song} onClose={() => setMenu(null)} onPlayNow={(s) => requestPlay(s)} showArtist />}
    </View>
  );
}

// ============================================================================
// RECENTLY PLAYED
// ============================================================================
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - that.getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: diff < 7 ? 'long' : undefined, month: 'short', day: 'numeric' });
};
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export function RecentlyPlayedScreen() {
  const lift = useBottomBarLift();
  const { requestPlay } = usePlayer();
  const feedback = useFeedback();
  const [rows, setRows] = useState<{ at: string; t: any }[] | null>(null);
  const [menu, setMenu] = useState<{ song: any; key: number } | null>(null);

  useEffect(() => {
    let off = false;
    axiosInstance.get('/v1/me/recently-played?limit=100')
      .then((res) => { if (!off) setRows((Array.isArray(res.data) ? res.data : []).map((r: any) => ({ at: r.playedAt, t: trackOf(r.song, 'recent') })).filter((r: any) => r.t)); })
      .catch((err) => { if (!off) { setRows([]); feedback.error(errorMessage(err, 'Couldn’t load what you played.')); } });
    return () => { off = true; };
  }, [feedback]);

  const hide = async (t: any) => {
    const before = rows;
    setRows((list) => (list || []).filter((r) => r.t.id !== t.id));
    try {
      await axiosInstance.post(`/v1/me/recently-played/${t.id}/hide`);
      feedback.success('Removed from Recently played · your plays still count');
    } catch (err) {
      setRows(before);
      feedback.error(errorMessage(err, 'Couldn’t remove it. Try again.'));
    }
  };

  const groups = useMemo(() => {
    const out: { day: string; items: { at: string; t: any }[] }[] = [];
    (rows || []).forEach((r) => {
      const d = dayLabel(r.at);
      if (!out.length || out[out.length - 1].day !== d) out.push({ day: d, items: [] });
      out[out.length - 1].items.push(r);
    });
    return out;
  }, [rows]);

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: lift + 120 }}>
        <BackBar />
        <View style={styles.hero}>
          <View style={[styles.cover, { backgroundColor: '#1a2133' }]}><History size={40} color="#fff" /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.kicker}>Library</Text>
            <Text style={styles.h1}>Recently played</Text>
            <Text style={styles.heroSub}>Same list on every device you sign in on.</Text>
          </View>
        </View>
        {rows && rows.length === 0 && <Empty icon={<History size={26} color="#fff" />} title="Nothing played yet" text="Songs show up here after you listen to them for a bit." />}
        {!rows && <Ghosts />}
        {groups.map((g) => (
          <View key={g.day}>
            <Text style={styles.day}>{g.day}</Text>
            {g.items.map((r) => (
              <LibRow key={`${r.t.id}-${r.at}`} t={r.t} onPlay={(x) => requestPlay(x)} onMenu={(x) => setMenu({ song: x, key: Date.now() })}
                sub={r.t.artist} right={<Text style={styles.rowTime}>{timeLabel(r.at)}</Text>} />
            ))}
          </View>
        ))}
        {rows && rows.length > 0 && <Text style={styles.note}>Removing only hides a song here. Your plays still count for the artist.</Text>}
      </ScrollView>
      {menu && (
        <SongMenu
          key={menu.key}
          song={menu.song}
          onClose={() => setMenu(null)}
          onPlayNow={(s) => requestPlay(s)}
          showArtist
          extraActions={[{ key: 'hide', label: 'Remove from recently played', icon: <X size={20} color="#fff" />, onSelect: hide }]}
        />
      )}
    </View>
  );
}

// ============================================================================
// FEED: Jump back in
// ============================================================================
export function JumpBackIn() {
  const { user } = useAuth();
  const t = useUnisTheme();
  const { requestPlay } = usePlayer();
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => {
    if (!user) return undefined;
    let off = false;
    axiosInstance.get('/v1/me/recently-played?limit=12')
      .then((res) => { if (!off) setItems((Array.isArray(res.data) ? res.data : []).map((r: any) => trackOf(r.song, 'jump_back_in')).filter(Boolean)); })
      .catch(() => { if (!off) setItems([]); });
    return () => { off = true; };
  }, [user]);
  if (!user || items.length === 0) return null;
  return (
    <View style={{ marginBottom: 18 }}>
      <View style={styles.jbiHead}>
        <Text style={styles.jbiTitle} accessibilityRole="header">Jump back in</Text>
        <Pressable onPress={() => openScreen('Recent')} style={styles.jbiAll} hitSlop={8}>
          <Text style={styles.jbiAllText}>See all</Text><ChevronRight size={15} color="rgba(255,255,255,0.7)" />
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 12 }}>
        <Pressable onPress={() => openScreen('Liked')} style={styles.jbiCard}>
          <LinearGradient colors={[mix(t.primary, '#07090f', 0.2), '#0c1018']} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={[t.primary, mix(t.primary, '#07090f', 0.55)]} style={styles.jbiArt}><Heart size={34} color="#fff" fill="#fff" /></LinearGradient>
          <Text style={styles.jbiName} numberOfLines={1}>Liked Songs</Text>
          <Text style={styles.jbiSub}>Playlist</Text>
        </Pressable>
        {items.map((x) => (
          <Pressable key={x.id} onPress={() => requestPlay(x)} style={styles.jbiCard}>
            <Wash uri={x.artworkUrl} opacity={0.7} veil={0.45} radius={12} />
            <Art uri={x.artworkUrl} style={styles.jbiArt} />
            <Text style={styles.jbiName} numberOfLines={1}>{x.title}</Text>
            <Text style={styles.jbiSub} numberOfLines={1}>{x.artist}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  back: { flexDirection: 'row', alignItems: 'center', height: 48, gap: 6 },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginLeft: -8 },
  backTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 16 },
  cover: { width: 112, height: 112, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  kicker: { color: 'rgba(255,255,255,0.65)', fontSize: 11.5, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  h1: { color: '#fff', fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginTop: 2 },
  heroSub: { color: 'rgba(255,255,255,0.65)', fontSize: 13.5, marginTop: 4 },
  actions: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  play: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 22, borderRadius: 22 },
  playText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  btn: { height: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  btnRow: { flexDirection: 'row', gap: 8 },
  btnText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  off: { opacity: 0.4 },
  tools: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 10 },
  find: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)' },
  findInput: { flex: 1, color: '#fff', fontSize: 14, paddingVertical: 0 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.08)' },
  chipOn: { backgroundColor: '#fff' },
  chipText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: '#07090f' },
  chips: { gap: 8, paddingBottom: 10 },
  sortMenu: { alignSelf: 'flex-end', borderRadius: 12, backgroundColor: '#141a28', paddingVertical: 4, marginBottom: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  sortItem: { paddingHorizontal: 16, paddingVertical: 10 },
  sortText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  note: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, lineHeight: 18, marginVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  rowArt: { width: 48, height: 48, borderRadius: 6 },
  rowTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  rowSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 2 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTime: { color: 'rgba(255,255,255,0.5)', fontSize: 12.5, fontVariant: ['tabular-nums'] },
  more: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  ghost: { height: 56, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.05)', marginBottom: 8 },
  day: { color: '#fff', fontSize: 17, fontWeight: '800', marginTop: 18, marginBottom: 6 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', marginBottom: 6 },
  emptyTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  emptyText: { color: 'rgba(255,255,255,0.65)', fontSize: 14, textAlign: 'center', marginBottom: 10 },
  jbiHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  jbiTitle: { color: '#fff', fontSize: 20, fontWeight: '800' },
  jbiAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  jbiAllText: { color: 'rgba(255,255,255,0.7)', fontSize: 13.5, fontWeight: '700' },
  jbiCard: { width: 132, padding: 10, borderRadius: 12, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.05)' },
  jbiArt: { width: 112, height: 112, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  jbiName: { color: '#fff', fontSize: 13.5, fontWeight: '700', marginTop: 8 },
  jbiSub: { color: 'rgba(255,255,255,0.65)', fontSize: 12, marginTop: 1 },
});
