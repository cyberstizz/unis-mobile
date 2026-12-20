// src/screens/StatsScreen.tsx — "Your stats", mobile port of web src/StatsPage.jsx.
// A listener's own numbers, private to them. Route 'Stats'.
//
// Two periods: the last 4 weeks and this year. What only Unis shows: how
// local your listening is, your votes and how many picks won, your Day ones
// spots, and the artist you support. Only real plays count, and any song or
// artist can be hidden from your stats (kids' songs, sleep sounds) without
// touching anything else. Share makes a story-size picture
// (components/StatsShareCard).
//
// Data: GET /v1/stats/me?period=weeks|year. Listening time comes from the
// player's ListenMeter; until it has reported anything for the period, the
// first tile shows plays instead.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, BarChart3, MoreHorizontal, Play, Share2 } from 'lucide-react-native';
import axiosInstance from '../services/axiosInstance';
import { usePlayer } from '../context/PlayerContext';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { buildUrl } from '../utils/buildUrl';
import { songToTrack } from '../utils/songTrack';
import { rangeLabel, durationLabel, perDayLabel, count, plural, shortDate, MONTHS } from '../utils/statsFormat';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, rgba } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import Sheet from '../components/ui/Sheet';
import StatsShareCard, { type StatsCard, type StatsShareHandle } from '../components/StatsShareCard';
import { SERIF } from '../components/ui/kit';

const AVATAR_COLORS = ['#7a3df0', '#e2524b', '#1f8a70', '#c98a14', '#2f6fd6'];
const toTrack = (s: any) => songToTrack({ songId: s.id, fileUrl: s.fileUrl, artworkUrl: s.artworkUrl, title: s.title, artist: { username: s.artistName, userId: s.artistId } }, 'stats');

export default function StatsScreen() {
  const nav = useNavigation<any>();
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const lift = useBottomBarLift();
  const feedback = useFeedback();
  const { requestPlay, requestPlayCollection } = usePlayer();
  const [period, setPeriod] = useState<'weeks' | 'year'>('weeks');
  const [data, setData] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState<any[]>([]);
  const [rewinds, setRewinds] = useState<number[]>([]);
  const [sharing, setSharing] = useState(false);
  const [rowMenu, setRowMenu] = useState<{ type: 'artist' | 'song'; id: string; name: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const cardRef = useRef<StatsShareHandle>(null);

  const load = useCallback(async (p: string) => {
    setFailed(false);
    try {
      const res = await axiosInstance.get(`/v1/stats/me?period=${p}`);
      setData(res.data);
    } catch (err: any) {
      console.warn('[Stats] action=load status=fail', err?.message);
      setFailed(true);
    }
  }, []);
  const loadHidden = useCallback(async () => {
    try { const res = await axiosInstance.get('/v1/stats/hidden'); setHidden(Array.isArray(res.data) ? res.data : []); } catch { /* unchanged */ }
  }, []);
  useEffect(() => { setData(null); load(period); }, [period, load]);
  useEffect(() => {
    loadHidden();
    axiosInstance.get('/v1/stats/rewind/status').then((res) => setRewinds(res.data?.years || [])).catch(() => {});
  }, [loadHidden]);

  const setHiddenState = async (type: string, id: string, name: string, hide: boolean) => {
    try {
      if (hide) await axiosInstance.post('/v1/stats/hidden', { type, id });
      else await axiosInstance.delete(`/v1/stats/hidden/${type}/${id}`);
      await Promise.all([load(period), loadHidden()]);
      if (hide) feedback.info(`${name} is hidden from your stats`, { action: { label: 'Undo', onClick: () => setHiddenState(type, id, name, false) } } as any);
      else feedback.success(`${name} is back in your stats`);
    } catch (err) {
      feedback.error(errorMessage(err, 'That didn’t save. Try again.'));
    }
  };

  const year = period === 'year';
  const enough = data?.enough;
  const secs = data?.listenedSeconds;
  const card: StatsCard | null = data && enough ? {
    title: year ? `My ${(data.to ? new Date(`${data.to}T12:00:00`) : new Date()).getFullYear()} so far` : 'My last 4 weeks',
    dates: rangeLabel(data.from, data.to),
    artists: (data.topArtists || []).map((a: any) => a.name),
    song: data.topSongs?.[0]?.title || '',
    bigStat: secs ? { value: durationLabel(secs), label: 'listened' } : { value: count(data.plays), label: 'plays' },
    localStat: data.local ? { value: `${data.local.percent}%`, label: `${data.local.areaName} artists` } : null,
  } : null;

  const share = async () => {
    if (!card || sharing) return;
    setSharing(true);
    try { await cardRef.current?.share(year ? 'unis-my-year.png' : 'unis-my-4-weeks.png'); } catch (err) { feedback.error(errorMessage(err, 'The card didn’t make it. Try again.')); } finally { setSharing(false); }
  };

  const tiles = data && enough ? [
    secs ? { label: 'Listening time', value: durationLabel(secs), sub: perDayLabel(secs, data.days) } : { label: 'Plays', value: count(data.plays), sub: 'each one 30 seconds or more' },
    secs ? { label: 'Plays', value: count(data.plays), sub: 'each one 30 seconds or more' } : { label: 'Songs', value: count(data.songs), sub: 'different songs played' },
    { label: 'Artists', value: count(data.artists), sub: 'different artists played' },
    { label: 'New to you', value: count(data.newArtists), sub: 'artists you heard for the first time' },
  ] : [];
  const highlights: { title: string; sub: string }[] = [];
  if (data?.streak) highlights.push({ title: `${data.streak.days}-day streak`, sub: year ? `Your longest: ${data.streak.artistName}, from ${shortDate(data.streak.start)}` : `You played ${data.streak.artistName} ${data.streak.days} days in a row` });
  if (data?.topGenre) highlights.push({ title: `Top genre: ${data.topGenre.name}`, sub: `${data.topGenre.percent}% of your plays` });
  if (!year && data?.newFind) highlights.push({ title: `New find: ${data.newFind.artistName}`, sub: `First play ${shortDate(data.newFind.firstDate)} · now #${data.newFind.rank}` });
  if (year && data?.bestMonth) highlights.push({ title: `Biggest month: ${MONTHS[data.bestMonth.month - 1]}`, sub: plural(data.bestMonth.plays, 'play', 'plays') });
  const songs: any[] = data?.topSongs || [];
  const playAll = () => { const tracks = songs.map(toTrack).filter(Boolean); if (tracks.length) requestPlayCollection({ tracks: tracks as any, title: 'Your top songs' }); };

  const avatar = (photo: string | null | undefined, name: string, i: number, size = 44) => (
    photo ? <Image source={{ uri: buildUrl(photo) || undefined }} style={{ width: size, height: size, borderRadius: size / 2 }} />
      : <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: AVATAR_COLORS[i % AVATAR_COLORS.length], alignItems: 'center', justifyContent: 'center' }}><Text style={styles.avatarText}>{(name || '?').slice(0, 2).toUpperCase()}</Text></View>
  );

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: lift + 120 }} refreshControl={<RefreshControl refreshing={refreshing} tintColor="#fff" onRefresh={async () => { setRefreshing(true); await Promise.all([load(period), loadHidden()]); setRefreshing(false); }} />}>
        <View style={styles.headRow}>
          <Pressable onPress={() => (nav.canGoBack() ? nav.goBack() : openScreen('Playlists'))} style={styles.round} accessibilityLabel="Back"><ArrowLeft size={20} color="#fff" /></Pressable>
          {enough && (
            <Pressable onPress={share} disabled={sharing} style={[styles.shareBtn, { backgroundColor: t.primary }]} accessibilityLabel="Share your stats">
              <Share2 size={16} color="#fff" /><Text style={styles.btnText}>{sharing ? 'Making…' : 'Share'}</Text>
            </Pressable>
          )}
        </View>
        <Text style={styles.title}>Your <Text style={styles.em}>stats</Text></Text>
        <Text style={styles.range}>{data ? `${rangeLabel(data.from, data.to, year)} · ` : ''}Only you can see this.</Text>
        <View style={styles.tabs} accessibilityRole="tablist">
          {(['weeks', 'year'] as const).map((p) => (
            <Pressable key={p} onPress={() => setPeriod(p)} style={[styles.tab, period === p && { backgroundColor: '#fff' }]} accessibilityRole="tab" accessibilityState={{ selected: period === p }}>
              <Text style={[styles.tabText, period === p && { color: '#07090f' }]}>{p === 'weeks' ? 'Last 4 weeks' : 'This year'}</Text>
            </Pressable>
          ))}
        </View>

        {failed && (
          <View style={[styles.card, styles.empty]}>
            <Text style={styles.emptyTitle}>Your stats didn’t load.</Text>
            <Pressable onPress={() => load(period)} style={styles.btn}><Text style={styles.btnText}>Try again</Text></Pressable>
          </View>
        )}
        {!failed && !data && <View style={styles.grid}>{[0, 1, 2, 3].map((i) => <View key={i} style={[styles.card, styles.tile, { height: 110, opacity: 0.5 }]} />)}</View>}
        {data && !enough && (
          <View style={[styles.card, styles.empty]}>
            <BarChart3 size={26} color="#fff" />
            <Text style={styles.emptyTitle}>Your stats show up after {data.minPlays} plays.</Text>
            <Text style={styles.sub}>{plural(data.plays, 'play', 'plays')} so far {year ? 'this year' : 'in the last 4 weeks'}. Every song you play for 30 seconds counts.</Text>
            <View style={styles.bar}><View style={[styles.barFill, { backgroundColor: t.primary, width: `${Math.min(100, (data.plays / data.minPlays) * 100)}%` }]} /></View>
            <Pressable onPress={() => openScreen('Discover')} style={[styles.btn, { backgroundColor: t.primary }]}><Text style={styles.btnText}>Find something to play</Text></Pressable>
          </View>
        )}

        {data && enough && (
          <>
            <View style={styles.grid}>
              {tiles.map((x) => (
                <View key={x.label} style={[styles.card, styles.tile]}>
                  <Text style={styles.lab}>{x.label}</Text>
                  <Text style={styles.big}>{x.value}</Text>
                  {!!x.sub && <Text style={styles.sub}>{x.sub}</Text>}
                </View>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.h2}>Top artists</Text>
              {(data.topArtists || []).map((a: any, i: number) => (
                <View key={a.id} style={styles.row}>
                  <Text style={styles.rank}>{i + 1}</Text>
                  <Pressable onPress={() => openScreen('Artist', { artistId: a.id })} style={styles.rowMain}>
                    {avatar(a.photoUrl, a.name, i)}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowName} numberOfLines={1}>{a.name}</Text>
                      <Text style={styles.rowMeta}>{plural(a.plays, 'play', 'plays')}</Text>
                    </View>
                  </Pressable>
                  <Pressable onPress={() => setRowMenu({ type: 'artist', id: a.id, name: a.name })} hitSlop={6} style={styles.ic} accessibilityLabel={`Options for ${a.name}`}><MoreHorizontal size={17} color="rgba(255,255,255,0.7)" /></Pressable>
                </View>
              ))}
            </View>

            <View style={styles.card}>
              <View style={styles.h2row}>
                <Text style={styles.h2}>Top songs</Text>
                <Pressable onPress={playAll} style={styles.small}><Play size={14} color="#fff" fill="#fff" /><Text style={styles.smallText}>Play all</Text></Pressable>
              </View>
              {songs.map((s, i) => (
                <View key={s.id} style={styles.row}>
                  <Text style={styles.rank}>{i + 1}</Text>
                  <Pressable onPress={() => { const tr: any = toTrack(s); if (tr?.url) requestPlay(tr); }} style={styles.rowMain} accessibilityLabel={`Play ${s.title} by ${s.artistName}`}>
                    {s.artworkUrl ? <Image source={{ uri: buildUrl(s.artworkUrl) || undefined }} style={styles.art} /> : <View style={[styles.art, { backgroundColor: rgba(t.primary, 0.4) }]} />}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowName} numberOfLines={1}>{s.title}</Text>
                      <Text style={styles.rowMeta} numberOfLines={1}>{s.artistName} · {plural(s.plays, 'play', 'plays')}</Text>
                    </View>
                  </Pressable>
                  <Pressable onPress={() => setRowMenu({ type: 'song', id: s.id, name: s.title })} hitSlop={6} style={styles.ic} accessibilityLabel={`Options for ${s.title}`}><MoreHorizontal size={17} color="rgba(255,255,255,0.7)" /></Pressable>
                </View>
              ))}
            </View>

            <View style={styles.grid}>
              {data.local && (
                <View style={[styles.card, styles.tile]}>
                  <Text style={styles.lab}>Your {data.local.areaName}</Text>
                  <Text style={styles.big}>{data.local.percent}%</Text>
                  <Text style={styles.sub}>of your plays were artists from your area</Text>
                  <View style={styles.bar}><View style={[styles.barFill, { backgroundColor: t.primary, width: `${data.local.percent}%` }]} /></View>
                </View>
              )}
              {data.votes && (
                <View style={[styles.card, styles.tile]}>
                  <Text style={styles.lab}>Your votes</Text>
                  <Text style={styles.big}>{count(data.votes.cast)}</Text>
                  <Text style={styles.sub}>{data.votes.cast ? `votes cast · ${count(data.votes.won)} of your picks won their race` : 'Vote in today’s race to see your picks here'}</Text>
                </View>
              )}
              {data.dayOnes && (
                <View style={[styles.card, styles.tile]}>
                  <Text style={styles.lab}>Day ones</Text>
                  <Text style={styles.big}>{count(data.dayOnes.spots)}</Text>
                  <Text style={styles.sub}>{data.dayOnes.spots ? `First fans ${data.dayOnes.spots === 1 ? 'spot' : 'spots'}${data.dayOnes.calledIt ? ` · Called it on ${count(data.dayOnes.calledIt)}` : ''}` : 'Be one of the first ten to hear a new song'}</Text>
                </View>
              )}
              {data.supporting && (
                <Pressable onPress={() => openScreen('Artist', { artistId: data.supporting.id })} style={[styles.card, styles.tile]}>
                  <Text style={styles.lab}>You support</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 6 }}>
                    {avatar(data.supporting.photoUrl, data.supporting.name, 0, 36)}
                    <Text style={styles.rowName} numberOfLines={1}>{data.supporting.name}</Text>
                  </View>
                  <Text style={styles.sub}>{data.supporting.plus ? 'Half of your Unis Plus goes to them every month.' : 'The artist you support on Unis.'}</Text>
                </Pressable>
              )}
            </View>

            {highlights.length > 0 && (
              <View style={styles.card}>
                <Text style={[styles.h2, styles.em, { fontSize: 24 }]}>Highlights</Text>
                {highlights.map((h) => (
                  <View key={h.title} style={styles.hl}>
                    <Text style={styles.rowName}>{h.title}</Text>
                    <Text style={styles.sub}>{h.sub}</Text>
                  </View>
                ))}
              </View>
            )}
          </>
        )}

        {rewinds.length > 0 && (
          <View style={{ marginTop: 20 }}>
            <Text style={styles.h2}>Rewind</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {rewinds.map((y) => (
                <Pressable key={y} onPress={() => openScreen('Rewind', { year: y })} style={[styles.rewind, { backgroundColor: t.primary }]} accessibilityLabel={`Watch Rewind ${y}`}>
                  <Text style={styles.rewindText}>{y}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        {hidden.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.h2}>Hidden from your stats</Text>
            <Text style={styles.sub}>Hiding only changes your stats and Rewind. The plays still count for the artist and the race.</Text>
            {hidden.map((h) => (
              <View key={`${h.type}-${h.id}`} style={styles.hiddenRow}>
                <Text style={[styles.rowMeta, { flex: 1 }]} numberOfLines={1}>{h.name} · {h.type}</Text>
                <Pressable onPress={() => setHiddenState(h.type, h.id, h.name, false)} style={styles.small}><Text style={styles.smallText}>Show again</Text></Pressable>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <Sheet visible={!!rowMenu} onClose={() => setRowMenu(null)} title={rowMenu?.name}>
        {rowMenu && (
          <View style={{ gap: 4 }}>
            <Pressable onPress={() => { const m = rowMenu; setRowMenu(null); openScreen(m.type === 'artist' ? 'Artist' : 'Song', m.type === 'artist' ? { artistId: m.id } : { songId: m.id }); }} style={styles.menuRow}>
              <Text style={styles.menuText}>{rowMenu.type === 'artist' ? 'Go to artist' : 'Go to song'}</Text>
            </Pressable>
            <Pressable onPress={() => { const m = rowMenu; setRowMenu(null); setHiddenState(m.type, m.id, m.name, true); }} style={styles.menuRow}>
              <Text style={styles.menuText}>Hide from my stats</Text>
            </Pressable>
          </View>
        )}
      </Sheet>
      <StatsShareCard ref={cardRef} card={card} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  shareBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 14, borderRadius: 19 },
  title: { color: '#fff', fontSize: 34, fontWeight: '800', marginTop: 12 },
  range: { color: 'rgba(255,255,255,0.6)', fontSize: 13.5, marginTop: 4 },
  tabs: { flexDirection: 'row', alignSelf: 'flex-start', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', marginTop: 14, marginBottom: 6 },
  tab: { paddingHorizontal: 16, height: 34, borderRadius: 999, justifyContent: 'center' },
  tabText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  card: { padding: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', marginTop: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  tile: { width: '48.5%' },
  lab: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  big: { color: '#fff', fontSize: 26, fontWeight: '800', marginTop: 4 },
  sub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 24 },
  emptyTitle: { color: '#fff', fontSize: 16.5, fontWeight: '800', textAlign: 'center' },
  bar: { alignSelf: 'stretch', height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.1)', marginTop: 8, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  btn: { height: 44, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  btnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  h2: { color: '#fff', fontSize: 18, fontWeight: '800', marginBottom: 8 },
  h2row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  rank: { width: 18, color: 'rgba(255,255,255,0.55)', fontSize: 15, fontFamily: SERIF, fontStyle: 'italic', textAlign: 'center' },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  rowName: { color: '#fff', fontSize: 14.5, fontWeight: '800', flexShrink: 1 },
  rowMeta: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 1 },
  avatarText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  art: { width: 44, height: 44, borderRadius: 6 },
  ic: { width: 32, height: 36, alignItems: 'center', justifyContent: 'center' },
  small: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.1)' },
  smallText: { color: '#fff', fontSize: 12.5, fontWeight: '800' },
  hl: { paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
  rewind: { width: 110, height: 150, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  rewindText: { color: '#fff', fontSize: 30, fontFamily: SERIF, fontStyle: 'italic' },
  hiddenRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  menuRow: { height: 50, borderRadius: 12, paddingHorizontal: 12, justifyContent: 'center' },
  menuText: { color: '#fff', fontSize: 15.5, fontWeight: '700' },
});
