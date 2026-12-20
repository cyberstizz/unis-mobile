// src/screens/ReleaseScreen.tsx — mobile port of web src/releasePage.jsx.
// An album, EP, mixtape or single. Route 'Release' { releaseId }.
//
// Same art-led poster front, follow bar and track rows as the playlist screen,
// so a release feels like the rest of Unis. Play adds the release to the queue
// through requestPlayCollection (it never wipes the queue); "Add to queue"
// (the whole release, at the end) sits in the action row. Each song still
// races on its own; the screen says so under the list.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowLeft, Disc3, ListPlus, MoreHorizontal, Music, Pause, Play, Share2, Shuffle } from 'lucide-react-native';
import axiosInstance from '../services/axiosInstance';
import { usePlayer } from '../context/PlayerContext';
import { useFeedback } from '../context/FeedbackContext';
import { useAuth } from '../context/AuthContext';
import { openShareSheet } from '../utils/shareCode';
import { buildUrl } from '../utils/buildUrl';
import { RELEASE_TYPE_LABEL, formatReleaseLength, toSeconds } from '../utils/releases';
import { nameOf } from '../utils/displayName';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import useArtworkPalette from '../hooks/useArtworkPalette';
import SongMenu, { songMenuLongPress } from '../components/SongMenu';
import FollowBar, { useFollowBar } from '../components/FollowBar';
import UnisLoader from '../components/UnisLoader';
import { Eq } from '../components/feed/FeedSections';
import { SERIF } from '../components/ui/kit';

const formatTrackTime = (d: any) => {
  const sec = toSeconds(d);
  return sec ? `${Math.floor(sec / 60)}:${Math.floor(sec % 60).toString().padStart(2, '0')}` : '';
};
const formatDate = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
};

export default function ReleaseScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const releaseId: string = route.params?.releaseId;
  const t = useUnisTheme();
  const { width } = useWindowDimensions();
  const lift = useBottomBarLift();
  const feedback = useFeedback();
  const { user } = useAuth();
  const myId = (user as any)?.userId;
  const { requestPlayCollection, queueCollection, requestPlay, queue, currentMedia, isPlaying, togglePlayPause, playQueueIndex } = usePlayer();

  const [release, setRelease] = useState<any>(null);
  const [tracks, setTracks] = useState<any[]>([]);
  const [more, setMore] = useState<any[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [songMenu, setSongMenu] = useState<any>(null);
  const bar = useFollowBar();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setStatus('loading');
      setSongMenu(null);
      try {
        const res = await axiosInstance.get(`/v1/releases/${releaseId}`);
        if (cancelled) return;
        const rel = res.data?.release;
        if (!rel) { setStatus('missing'); return; }
        setRelease(rel);
        setTracks((res.data.tracks || []).map((s: any) => {
          const id = s.songId || s.id;
          return {
            ...s, id, songId: id, playlistItemId: id, title: s.title || 'Untitled',
            artist: nameOf(s.artist) || rel.artistName, artistName: nameOf(s.artist) || rel.artistName, artistId: s.artist?.userId || rel.artistId,
            artworkUrl: buildUrl(s.artworkUrl) || buildUrl(rel.coverUrl), artwork: buildUrl(s.artworkUrl) || buildUrl(rel.coverUrl),
            url: buildUrl(s.fileUrl), fileUrl: buildUrl(s.fileUrl), duration: s.duration || 0, explicit: !!s.explicit,
          };
        }));
        setStatus('ready');
        axiosInstance.get(`/v1/releases/artist/${rel.artistId}`)
          .then((r) => { if (!cancelled) setMore((r.data || []).filter((x: any) => x.releaseId !== rel.releaseId)); })
          .catch((err) => console.error('More releases failed to load:', err));
      } catch (err) {
        if (cancelled) return;
        console.error('Release failed to load:', err);
        setStatus('missing');
      }
    })();
    return () => { cancelled = true; };
  }, [releaseId]);

  const cover = buildUrl(release?.coverUrl) || tracks[0]?.artworkUrl || null;
  const palette = useArtworkPalette(cover);
  const deep = cover && palette.ready ? palette.deep : mix(t.primary, '#07090f', 0.72);
  const playable = useMemo(() => tracks.filter((x) => x.url), [tracks]);
  const origin = useMemo(() => ({ playlistId: release?.releaseId || releaseId, name: release?.title || 'Release', coverUrl: cover }), [release?.releaseId, release?.title, releaseId, cover]);
  const mo: any = (currentMedia as any)?.origin;
  const playingFromHere = !!(mo?.type === 'playlist' && mo.playlistId === origin.playlistId);
  const currentSongId = playingFromHere ? ((currentMedia as any).playlistItemId || currentMedia?.id) : null;
  const showPause = playingFromHere && isPlaying;

  const handlePlay = () => {
    if (playingFromHere) { togglePlayPause(); return; }
    if (playable.length) requestPlayCollection({ tracks: playable, playlist: origin } as any);
  };
  const handleShuffle = () => { if (playable.length) requestPlayCollection({ tracks: playable, playlist: origin, shuffle: true } as any); };
  const handleRow = (track: any) => {
    if (playingFromHere && currentSongId === track.songId) { togglePlayPause(); return; }
    if (playingFromHere) {
      const qi = (queue as any[]).findIndex((q) => q.origin?.batchId === mo.batchId && (q.playlistItemId || q.id) === track.songId);
      if (qi >= 0) { playQueueIndex(qi); return; }
    }
    const start = playable.indexOf(track);
    if (start < 0) { feedback.info('This song is unavailable right now'); return; }
    requestPlayCollection({ tracks: playable, playlist: origin, startIndex: start } as any);
  };
  const openSongMenu = (track: any) => setSongMenu({
    song: track, key: Date.now(),
    origin: { type: 'playlist', playlistId: origin.playlistId, name: origin.name, coverUrl: origin.coverUrl, batchId: `single-${track.songId}-${Date.now()}` },
  });
  const queueRelease = () => {
    if (!playable.length) { feedback.info('No playable songs on this release'); return; }
    queueCollection({ tracks: playable, playlist: origin } as any);
  };
  const share = useCallback(() => {
    if (!release) return;
    openShareSheet({ kind: 'release', id: releaseId, title: release.title, subtitle: release.artistName || '', artUrl: cover, canPoster: !!myId && String(myId) === String(release.artistId) } as any);
  }, [release, releaseId, cover, myId]);
  const goBack = () => (nav.canGoBack() ? nav.goBack() : openScreen('HomeMain'));

  if (status === 'loading') return <View style={[styles.root, styles.center]}><UnisLoader label="Loading…" /></View>;
  if (status === 'missing' || !release) {
    return (
      <View style={[styles.root, styles.center, { padding: 24, gap: 8 }]}>
        <Disc3 size={34} color="rgba(255,255,255,0.7)" />
        <Text style={styles.unavTitle}>This release isn’t available</Text>
        <Text style={styles.muted}>It may have been taken down by the artist.</Text>
        <Pressable onPress={goBack} style={styles.pill}><Text style={styles.pillText}>Go back</Text></Pressable>
      </View>
    );
  }

  const typeLabel = (RELEASE_TYPE_LABEL as any)[release.type] || 'Release';
  const year = release.releasedAt ? new Date(release.releasedAt).getFullYear() : null;
  const songsWord = `${tracks.length} song${tracks.length === 1 ? '' : 's'}`;
  const lengthLabel = formatReleaseLength(release.durationMs);
  const accent = mix(cover && palette.ready ? palette.glow : t.primary, '#ffffff', 0.45);

  return (
    <View style={styles.root}>
      <FollowBar bar={bar} backdrop={cover}>
        <View style={styles.fbWho}>
          {cover ? <Image source={{ uri: cover }} style={styles.fbCover} /> : <View style={[styles.fbCover, styles.center, { backgroundColor: rgba(t.primary, 0.5) }]}><Music size={16} color="#fff" /></View>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.fbTitle} numberOfLines={1} onPress={bar.scrollToTop}>{release.title}</Text>
            <Text style={styles.fbSub} numberOfLines={1}>{typeLabel} · {release.artistName}</Text>
          </View>
        </View>
        <Pressable onPress={handleShuffle} disabled={!playable.length} style={styles.fbIcon} accessibilityLabel={`Shuffle ${release.title}`}><Shuffle size={18} color="#fff" /></Pressable>
        {bar.docked && (
          <Pressable onPress={handlePlay} style={[styles.fbDock, { backgroundColor: t.primary }]} accessibilityLabel={showPause ? 'Pause' : `Play ${release.title}`}>
            {showPause ? <Pause size={16} color="#fff" fill="#fff" /> : <Play size={16} color="#fff" fill="#fff" style={{ marginLeft: 2 }} />}
          </Pressable>
        )}
      </FollowBar>

      <Animated.ScrollView ref={bar.scrollRef} onScroll={bar.onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: lift + 120 }}>
        <LinearGradient colors={[deep, '#07090f']} locations={[0.35, 1]} style={[StyleSheet.absoluteFill, { height: width * 2 }]} pointerEvents="none" />
        <View style={{ height: width }} onLayout={bar.titleLayout}>
          {cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} /> : <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: rgba(t.primary, 0.35) }]}><Disc3 size={88} color="rgba(255,255,255,0.7)" strokeWidth={1.4} /></View>}
          <LinearGradient colors={['rgba(7,9,15,0.45)', 'transparent', rgba(deep, 0.7), deep]} locations={[0, 0.25, 0.7, 1]} style={StyleSheet.absoluteFill} />
          <Pressable onPress={goBack} style={styles.back} accessibilityLabel="Back"><ArrowLeft size={19} color="#fff" /></Pressable>
          <View style={styles.posterText}>
            <Text style={styles.kicker}>{typeLabel}{year ? ` · ${year}` : ''}</Text>
            <Text style={[styles.title, release.title.length > 24 && { fontSize: 34, lineHeight: 38 }]} numberOfLines={3}>{release.title}</Text>
          </View>
        </View>

        <View style={{ paddingHorizontal: 16 }}>
          {!!release.description && <Text style={styles.description}>{release.description}</Text>}
          <View style={styles.meta}>
            <Pressable onPress={() => openScreen('Artist', { artistId: release.artistId })} style={styles.creator}>
              {release.artistPhotoUrl ? <Image source={{ uri: buildUrl(release.artistPhotoUrl) || undefined }} style={styles.creatorImg} />
                : <View style={[styles.creatorImg, styles.center, { backgroundColor: t.primary }]}><Text style={styles.creatorInitial}>{(release.artistName || '?').charAt(0).toUpperCase()}</Text></View>}
              <Text style={styles.creatorName}>{release.artistName}</Text>
            </Pressable>
            <Text style={styles.metaItem}>{songsWord}{lengthLabel ? `, ${lengthLabel}` : ''}</Text>
          </View>

          <View style={styles.actions} onLayout={bar.playLayout}>
            <Pressable onPress={share} style={styles.ring} accessibilityLabel="Share"><Share2 size={18} color="#fff" /></Pressable>
            <Pressable onPress={queueRelease} disabled={!playable.length} style={styles.ring} accessibilityLabel="Add to queue"><ListPlus size={19} color="#fff" /></Pressable>
            <View style={{ flex: 1 }} />
            <Pressable onPress={handleShuffle} disabled={!playable.length} style={styles.bare} accessibilityLabel="Shuffle play"><Shuffle size={21} color="#fff" /></Pressable>
            <Pressable onPress={handlePlay} disabled={!playingFromHere && !playable.length} style={[styles.play, { backgroundColor: t.primary, shadowColor: t.primary }]} accessibilityLabel={showPause ? 'Pause' : 'Play'}>
              {showPause ? <Pause size={24} color="#fff" fill="#fff" /> : <Play size={24} color="#fff" fill="#fff" style={{ marginLeft: 3 }} />}
            </Pressable>
          </View>
        </View>

        <View style={{ paddingHorizontal: 8 }}>
          {tracks.map((track, i) => {
            const isCurrent = currentSongId === track.songId;
            return (
              <Pressable key={track.songId} onPress={() => handleRow(track)} {...songMenuLongPress(track, openSongMenu)} style={[styles.row, isCurrent && { backgroundColor: rgba(t.primary, 0.18) }]} accessibilityLabel={`Play ${track.title}`}>
                <View style={styles.idx}>{isCurrent && isPlaying ? <Eq on /> : <Text style={[styles.idxText, isCurrent && { color: accent }]}>{i + 1}</Text>}</View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.rowTitle, isCurrent && { color: accent }]} numberOfLines={1}>{track.title}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {track.explicit && <View style={styles.ex}><Text style={styles.exText}>E</Text></View>}
                    <Text style={styles.rowArtist} numberOfLines={1}>{track.artist}</Text>
                  </View>
                </View>
                <Text style={styles.time}>{formatTrackTime(track.duration)}</Text>
                <Pressable onPress={() => openSongMenu(track)} hitSlop={6} style={styles.rowMenu} accessibilityLabel={`More options for ${track.title}`}><MoreHorizontal size={18} color="rgba(255,255,255,0.75)" /></Pressable>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.foot}>Released {formatDate(release.releasedAt)}{'\n'}Each song races on its own in the daily, weekly and monthly charts.</Text>

        {more.length > 0 && (
          <View style={{ marginTop: 24 }}>
            <Text style={[styles.h2, { paddingHorizontal: 16 }]}>More by {release.artistName}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
              {more.map((r) => (
                <Pressable key={r.releaseId} onPress={() => nav.push ? nav.push('Release', { releaseId: r.releaseId }) : openScreen('Release', { releaseId: r.releaseId })} style={{ width: 140 }}>
                  {r.coverUrl ? <Image source={{ uri: buildUrl(r.coverUrl) || undefined }} style={styles.card} /> : <View style={[styles.card, styles.center, { backgroundColor: rgba(t.primary, 0.35) }]}><Disc3 size={30} color="#fff" /></View>}
                  <Text style={styles.cardTitle} numberOfLines={1}>{r.title}</Text>
                  <Text style={styles.cardSub} numberOfLines={1}>{(RELEASE_TYPE_LABEL as any)[r.type] || 'Release'}{r.releasedAt ? ` · ${new Date(r.releasedAt).getFullYear()}` : ''}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
      </Animated.ScrollView>

      {songMenu && <SongMenu key={songMenu.key} song={songMenu.song} onClose={() => setSongMenu(null)} onPlayNow={requestPlay} queueOrigin={songMenu.origin} showArtist />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  center: { alignItems: 'center', justifyContent: 'center' },
  muted: { color: 'rgba(255,255,255,0.68)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  unavTitle: { color: '#fff', fontSize: 20, fontWeight: '800', textAlign: 'center' },
  pill: { height: 42, paddingHorizontal: 16, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)', marginTop: 10 },
  pillText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  back: { position: 'absolute', top: 12, left: 12, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(7,9,15,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  posterText: { position: 'absolute', left: 16, right: 16, bottom: 14 },
  kicker: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 },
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
  play: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12 },
  idx: { width: 26, alignItems: 'center' },
  idxText: { color: 'rgba(255,255,255,0.55)', fontSize: 14, fontWeight: '700' },
  rowTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  rowArtist: { color: 'rgba(255,255,255,0.62)', fontSize: 13, flexShrink: 1 },
  ex: { paddingHorizontal: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)' },
  exText: { color: '#07090f', fontSize: 9.5, fontWeight: '900' },
  time: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5 },
  rowMenu: { width: 30, height: 40, alignItems: 'center', justifyContent: 'center' },
  foot: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, lineHeight: 19, paddingHorizontal: 16, marginTop: 14 },
  h2: { color: '#fff', fontSize: 20, fontWeight: '800', marginBottom: 12 },
  card: { width: 140, height: 140, borderRadius: 10 },
  cardTitle: { color: '#fff', fontSize: 14, fontWeight: '800', marginTop: 8 },
  cardSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 2 },
  fbWho: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  fbCover: { width: 36, height: 36, borderRadius: 6 },
  fbTitle: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  fbSub: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  fbIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  fbDock: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
