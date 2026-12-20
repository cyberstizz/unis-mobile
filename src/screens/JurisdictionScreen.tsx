// ============================================================================
// JurisdictionScreen.tsx — mobile port of web jurisdictionPage.jsx (v6,
// Nov 2026, with the Dec 2026 paint fight and paint chart).
//
// The identity page for one place:
//   1. Hero        — this week's #1 artist is the cover of the place (the
//                    place photo only when nobody is charting), the name in
//                    big type, Up-to-parent and Share on the photo, chips and
//                    one stats line, then the crown row (#1 this week).
//   2. Right now   — Play the top 10 / Vote / Charts, then The race (#1 vs #2
//                    as a paint fight, the gap in words) and the Number one
//                    song.
//   3. Neighborhoods inside this place, or the places next door: place
//                    cards, each with its own #1 artist this week.
//   4. Chart       — "Who [place] is backing": Songs | Artists paint charts.
//   5. Hall of fame (WinnersTimeline, embedded).
//   Plus the bar that follows you (FollowBar) with the race line.
//
// Rankings come from /v1/awards/standings (utils/standings) — this week, all
// genres. Place context (breadcrumb, neighborhoods) comes from
// /v1/jurisdictions/{id}/breadcrumb and /children/detailed, loads after the
// page and never blocks it.
//
// Play tracking is deliberately absent: the Player counts plays after real
// listening. Every play goes through requestPlay / requestPlayCollection.
// ============================================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Image, Pressable, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation, useRoute } from '@react-navigation/native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { useFeedback } from '../context/FeedbackContext';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { fetchStandings, describeBoard } from '../utils/standings';
import { WEB_ORIGIN } from '../config/links';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import UnisLoader from '../components/UnisLoader';
import AdSlot from '../components/AdSlot';
import RankMove from '../components/RankMove';
import PaintFight from '../components/PaintFight';
import PaintChart, { type PaintEntry } from '../components/PaintChart';
import WinnersTimeline from '../components/WinnersTimeline';
import SongMenu from '../components/SongMenu';
import FollowBar, { useFollowBar } from '../components/FollowBar';
import { Eq } from '../components/feed/FeedSections';
import { SERIF } from '../components/ui/kit';

const HERO_HARLEM = require('../../assets/heroHarlem.jpg');
const HERO_DEFAULT = require('../../assets/heroDefault.jpg');
const HERO_IMAGES: Record<string, any> = { harlem: HERO_HARLEM, 'uptown harlem': HERO_HARLEM, 'downtown harlem': HERO_HARLEM };
const heroImageFor = (name: string) => HERO_IMAGES[String(name || '').trim().toLowerCase()] || HERO_DEFAULT;

const shortClose = (iso?: string | null) => {
  if (!iso) return '';
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return '';
  return when.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
};
const fmt = (n: any) => (Number(n) || 0).toLocaleString('en-US');
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const MAX_PLACES = 8;

const statLine = (a: any) => {
  const parts: string[] = [];
  if (a.votes) parts.push(`${fmt(a.votes)} ${plural(a.votes, 'vote', 'votes')}`);
  if (a.plays) parts.push(`${fmt(a.plays)} ${plural(a.plays, 'play', 'plays')}`);
  if (a.likes) parts.push(`${fmt(a.likes)} ${plural(a.likes, 'like', 'likes')}`);
  return parts.slice(0, 2).join(' · ') || 'Local artist';
};
const artistSub = (a: any, pageName: string) => (a.home && a.home.trim().toLowerCase() !== String(pageName || '').trim().toLowerCase() ? a.home : statLine(a));
const toPlace = (row: any) => ({ id: row.jurisdictionId, name: row.name, open: row.isActive !== false, isDistrict: !!row.hasChildren });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const placeTitle = (raw: any) => {
  const name = String(raw || '').trim();
  if (!/^[a-z0-9-]+$/.test(name) || UUID_RE.test(name)) return name;
  return name.split('-').filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
};

const PlayFill: React.FC<{ size?: number }> = ({ size = 14 }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M8 5.5v13l10.5-6.5z" fill="#fff" /></Svg>;
const PauseFill: React.FC<{ size?: number }> = ({ size = 14 }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="#fff" /></Svg>;
const VoteGlyph: React.FC<{ size?: number }> = ({ size = 17 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinejoin="round"><Rect x={3} y={11} width={18} height={10} rx={2} /><Path d="M8 11V4h8v7M10 7.5l1.5 1.5L14 6.5" /></Svg>
);
const ShareGlyph: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><Path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></Svg>
);
const Chevron: React.FC<{ size?: number; left?: boolean }> = ({ size = 16, left }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.3} strokeLinecap="round"><Path d={left ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} /></Svg>
);
const CrownGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 12, color = '#fff' }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill={color} /></Svg>;
const HomeGlyph = () => <Svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinejoin="round"><Path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></Svg>;
const PinGlyph = () => <Svg width={18} height={18} viewBox="0 0 24 24"><Path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="#fff" /></Svg>;
const NoteGlyph = () => (
  <Svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><Path d="M9 18V5l12-2v13" /><Circle cx={6} cy={18} r={3} /><Circle cx={18} cy={16} r={3} /></Svg>
);

export default function JurisdictionScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const t = useUnisTheme();
  const { width } = useWindowDimensions();
  const lift = useBottomBarLift();
  const jurName = placeTitle(route.params?.jurisdictionName || route.params?.jurisdiction || 'Harlem');
  const { requestPlay, requestPlayCollection, currentMedia, isPlaying, togglePlayPause } = usePlayer();
  const { user, isGuest } = useAuth();
  const feedback = useFeedback();

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [place, setPlace] = useState<any>(null);
  const [chartStarted, setChartStarted] = useState(false);
  const [boardTab, setBoardTab] = useState<'song' | 'artist'>('song');
  const [placeLeaders, setPlaceLeaders] = useState<Record<string, any>>({});
  const [songMenu, setSongMenu] = useState<{ song: any; key: number } | null>(null);
  const bar = useFollowBar();
  const showToast = useCallback((m: string) => feedback.info(m), [feedback]);

  useEffect(() => {
    (async () => {
      if (!jurName) { setError('No jurisdiction specified.'); setLoading(false); return; }
      try {
        setLoading(true);
        setError(null);
        setChartStarted(false);
        const jurResponse = await axiosInstance.get(`/v1/jurisdictions/byName/${encodeURIComponent(jurName)}`);
        const body = jurResponse.data;
        const jurDetails = Array.isArray(body) ? body[0] : body;
        const jurId = jurDetails?.jurisdictionId;
        if (!jurId) throw new Error('Jurisdiction not found');
        const [artistBoard, songBoard] = await Promise.all([
          fetchStandings({ type: 'artist', jurisdictionId: jurId, genre: 'all', period: 'weekly', limit: 25 }),
          fetchStandings({ type: 'song', jurisdictionId: jurId, genre: 'all', period: 'weekly', limit: 10 }),
        ]);
        const scoredArtists = artistBoard.entries.filter((e) => e.points > 0);
        const scoredSongs = songBoard.entries.filter((e) => e.points > 0);
        const topArtist = scoredArtists[0];
        const topSong = scoredSongs[0];
        const symbol = buildUrl(jurDetails.symbolUrl);
        setData({
          bio: (jurDetails.bio || '').trim(),
          jurisdictionId: jurId,
          heroImage: topArtist?.artwork ? { uri: topArtist.artwork } : symbol ? { uri: symbol } : heroImageFor(jurName),
          heroUri: topArtist?.artwork || symbol || null,
          heroIsArtist: !!topArtist?.artwork,
          state: artistBoard.state || 'LIVE',
          status: describeBoard(artistBoard),
          finished: artistBoard.state !== 'LIVE',
          closesAt: artistBoard.closesAt,
          race: scoredArtists.slice(0, 3).map((a) => ({ id: a.id, name: a.name, points: a.points, photo: a.artwork || null })),
          songOfWeek: topSong ? {
            id: topSong.id, title: topSong.name, artist: topSong.artistName || 'Unknown', artistId: topSong.artistId,
            image: topSong.artwork || null, fileUrl: topSong.fileUrl, points: topSong.points, movement: topSong.movement, isNew: topSong.isNew,
          } : null,
          artistsCharting: scoredArtists.length,
          artistsChartingMore: scoredArtists.length === 25 && artistBoard.total > 25,
          pointsThisWeek: scoredArtists.reduce((s, a) => s + a.points, 0),
          topArtists: scoredArtists.slice(0, 10).map((a) => ({
            id: a.id, rank: a.rank, name: a.name, home: a.homeJurisdictionName || '', votes: a.votes, plays: a.plays, likes: a.likes,
            score: a.points, movement: a.movement, isNew: a.isNew, thumbnail: a.artwork || null,
          })),
          topSongs: scoredSongs.map((s) => ({
            id: s.id, rank: s.rank, title: s.name, artist: s.artistName || 'Unknown', artistId: s.artistId, score: s.points,
            movement: s.movement, isNew: s.isNew, thumbnail: s.artwork || null, fileUrl: s.fileUrl,
          })),
        });
      } catch (err: any) {
        console.error('[jurisdiction] fetch error:', err?.message || err);
        setError(`Couldn't load ${jurName}. Check your connection and try again.`);
        setData(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [jurName]);

  // Place context: breadcrumb up, neighborhoods across.
  const jurId = data?.jurisdictionId || null;
  useEffect(() => {
    setPlace(null);
    if (!jurId) return undefined;
    let active = true;
    (async () => {
      const [chainRes, kidsRes] = await Promise.allSettled([
        axiosInstance.get(`/v1/jurisdictions/${jurId}/breadcrumb`),
        axiosInstance.get(`/v1/jurisdictions/${jurId}/children/detailed`),
      ]);
      if (!active) return;
      let chain: any[] = chainRes.status === 'fulfilled' && Array.isArray(chainRes.value?.data) ? chainRes.value.data : [];
      if (chain.length > 1 && chain[0]?.jurisdictionId === jurId) chain = [...chain].reverse();
      const ancestors = chain
        .filter((c) => c?.jurisdictionId && c.jurisdictionId !== jurId)
        .filter((c, i) => !(i === 0 && !c.parentJurisdictionId))
        .map((c) => ({ id: c.jurisdictionId, name: c.name }));
      const kidsOk = kidsRes.status === 'fulfilled' && Array.isArray(kidsRes.value?.data);
      const children = kidsOk ? (kidsRes as any).value.data.map(toPlace) : [];
      const parent = ancestors[ancestors.length - 1] || null;
      let siblings: any[] = [];
      if (kidsOk && children.length === 0 && parent) {
        try {
          const res = await axiosInstance.get(`/v1/jurisdictions/${parent.id}/children/detailed`);
          siblings = (Array.isArray(res.data) ? res.data : []).map(toPlace).filter((p: any) => p.id !== jurId);
        } catch (err: any) {
          console.error('[jurisdiction] next-door lookup failed (strip shows the parent only):', err?.message || err);
        }
      }
      if (!active) return;
      setPlace({ ancestors, parent, children, siblings, tier: kidsOk ? (children.length > 0 ? 'district' : 'neighborhood') : null });
    })();
    return () => { active = false; };
  }, [jurId]);

  // Each place card's own #1 artist this week.
  useEffect(() => {
    setPlaceLeaders({});
    if (!place) return undefined;
    let active = true;
    const targets = (place.children?.length ? place.children : [place.parent ? { id: place.parent.id, open: true } : null, ...(place.siblings || [])])
      .filter((p: any) => p && p.open).slice(0, MAX_PLACES);
    if (!targets.length) return undefined;
    Promise.allSettled(targets.map((p: any) => fetchStandings({ type: 'artist', jurisdictionId: p.id, genre: 'all', period: 'weekly', limit: 1 }))).then((results) => {
      if (!active) return;
      const leaders: Record<string, any> = {};
      results.forEach((r, i) => {
        if (r.status !== 'fulfilled') return;
        const lead = (r.value?.entries || []).find((e: any) => e.points > 0);
        leaders[targets[i].id] = lead ? { name: lead.name, photo: lead.artwork, points: lead.points, finished: r.value.state !== 'LIVE' } : { none: true };
      });
      setPlaceLeaders(leaders);
    });
    return () => { active = false; };
  }, [place]);

  const playSong = useCallback((song: any) => {
    if (!song.fileUrl) { showToast("This track isn't available right now."); return; }
    requestPlay({
      type: 'song', id: song.id, songId: song.id, url: song.fileUrl, fileUrl: song.fileUrl, title: song.title, artist: song.artist,
      artistId: song.artistId, artwork: song.thumbnail || song.image, artworkUrl: song.thumbnail || song.image, source: 'jurisdiction',
    } as any);
  }, [requestPlay, showToast]);

  const playArtist = useCallback(async (artist: any) => {
    try {
      const response = await axiosInstance.get(`/v1/users/${artist.id}/default-song`);
      const d = response.data;
      if (!d?.fileUrl) { showToast(`${artist.name} hasn't set a default song yet.`); return; }
      const url = buildUrl(d.fileUrl);
      const art = buildUrl(d.artworkUrl) || artist.thumbnail;
      requestPlay({ type: 'song', id: d.songId, songId: d.songId, url, fileUrl: url, title: d.title, artist: artist.name, artistId: artist.id, artwork: art, artworkUrl: art, source: 'jurisdiction' } as any);
    } catch (err: any) {
      console.error('[jurisdiction] default song fetch failed:', err?.message || err);
      showToast(`Couldn't load ${artist.name}'s song. Try again in a moment.`);
    }
  }, [requestPlay, showToast]);

  const chartTracks = useMemo(() => (data?.topSongs || []).filter((s: any) => s.fileUrl).map((s: any) => ({
    type: 'song', id: s.id, songId: s.id, url: s.fileUrl, fileUrl: s.fileUrl, title: s.title, artist: s.artist, artistId: s.artistId,
    artwork: s.thumbnail, artworkUrl: s.thumbnail, source: 'jurisdiction',
  })), [data]);

  const currentId = (currentMedia as any)?.songId || currentMedia?.id || null;
  const onChart = chartStarted && !!currentId && chartTracks.some((x: any) => x.id === currentId);
  const playingChart = onChart && isPlaying;
  const playChart = () => {
    if (onChart) { togglePlayPause?.(); return; }
    if (!chartTracks.length) { showToast(`Nothing to play in ${jurName} yet.`); return; }
    setChartStarted(true);
    requestPlayCollection({ tracks: chartTracks as any, title: `${jurName} · top ${chartTracks.length}` });
  };
  // Places have no share card yet (web copies the page's address), so the link goes out as text.
  const share = () => {
    const link = `${WEB_ORIGIN}/jurisdiction/${encodeURIComponent(jurName)}`;
    Share.share({ message: `${jurName} on Unis: ${link}`, url: link }).catch(() => feedback.info(`Copy this link: ${link}`));
  };
  const playChartSong = (song: any) => {
    if (currentId && currentId === song.id) { togglePlayPause?.(); return; }
    playSong(song);
  };
  const viewArtist = (id: string) => openScreen('Artist', { artistId: id });
  const viewSong = (id: string) => openScreen('Song', { songId: id });
  const openPlace = (name: string) => nav.push ? nav.push('Jurisdiction', { jurisdictionName: name }) : openScreen('Jurisdiction', { jurisdictionName: name });

  if (loading) return <View style={[styles.root, styles.center]}><UnisLoader label={`Loading ${jurName}...`} /></View>;
  if (!data) {
    return (
      <View style={[styles.root, styles.center, { padding: 24 }]}>
        <Text style={styles.errorText}>{error || `No data available for ${jurName}`}</Text>
        <Pressable onPress={() => (nav.canGoBack() ? nav.goBack() : openScreen('HomeMain'))} style={[styles.pill, { marginTop: 16 }]}><Text style={styles.pillText}>Go back</Text></Pressable>
      </View>
    );
  }

  const placeKey = jurName.trim().toLowerCase().replace(/\s+/g, '-');
  const chartPlace = ['harlem', 'uptown-harlem', 'downtown-harlem'].includes(placeKey) ? placeKey : 'harlem';
  const openChart = (type: string) => openScreen('Charts', { type, period: 'weekly', genre: 'all', place: chartPlace });
  const openVote = () => openScreen('Vote', { place: chartPlace });

  const { state, finished, race, songOfWeek } = data;
  const [first, second, third] = race;
  const closes = shortClose(data.closesAt);
  const charting = `${data.artistsCharting}${data.artistsChartingMore ? '+' : ''}`;
  const isHome = !!(user as any)?.jurisdiction?.jurisdictionId && (user as any).jurisdiction.jurisdictionId === data.jurisdictionId;
  const crownKicker = state === 'PREVIOUS_FINAL' ? 'Last week’s #1' : state === 'PREVIOUS_CLOSING' ? '#1 right now' : `#1 in ${jurName} this week`;
  const gap = first && second ? first.points - second.points : 0;
  const tied = !!(first && second) && gap === 0;
  const neckAndNeck = !!(first && second) && !tied && !finished && gap <= Math.max(1, first.points * 0.05);
  const barLine = playingChart ? `Playing ${jurName}’s top ${chartTracks.length}`
    : !first ? 'Nobody on the board yet'
      : state === 'PREVIOUS_FINAL' ? `Last week · ${first.name} won`
        : !second ? `${first.name} leads · only one on the board`
          : tied ? `${first.name} and ${second.name} are tied`
            : `${first.name} leads by ${fmt(gap)}${state === 'LIVE' ? ' · live' : ''}`;
  const playLabel = playingChart ? `Pause ${jurName}’s top ${chartTracks.length}` : `Play ${jurName}’s top ${chartTracks.length || 10}${finished ? ' from last week' : ' this week'}`;

  let hoods: { label: string; items: any[]; more: number } | null = null;
  if (place?.children?.length) {
    const sorted = [...place.children].sort((a: any, b: any) => Number(b.open) - Number(a.open));
    hoods = { label: `Inside ${jurName}`, items: sorted.slice(0, MAX_PLACES), more: Math.max(0, sorted.length - MAX_PLACES) };
  } else if (place?.parent) {
    const items = [{ id: place.parent.id, name: place.parent.name, open: true, isDistrict: true }, ...[...place.siblings].sort((a: any, b: any) => Number(b.open) - Number(a.open))];
    hoods = { label: place.siblings.length ? `Part of ${place.parent.name} · next door` : `Part of ${place.parent.name}`, items: items.slice(0, MAX_PLACES), more: Math.max(0, items.length - MAX_PLACES) };
  }
  const tierChip = place?.tier === 'district'
    ? `District · ${place.children.length} ${place.children.every((c: any) => !c.isDistrict) ? plural(place.children.length, 'neighborhood', 'neighborhoods') : plural(place.children.length, 'area', 'areas')}`
    : place?.tier === 'neighborhood' ? 'Neighborhood' : null;

  const artistEntries: PaintEntry[] = data.topArtists.map((a: any) => ({ id: a.id, rank: a.rank, name: a.name, sub: artistSub(a, jurName), points: a.score, movement: a.movement, isNew: a.isNew, artwork: a.thumbnail, raw: a }));
  const songEntries: PaintEntry[] = data.topSongs.map((s: any) => ({
    id: s.id, rank: s.rank, name: s.title, sub: s.artist, points: s.score, movement: s.movement, isNew: s.isNew, artwork: s.thumbnail, raw: s,
    menuSong: { id: s.id, type: 'song', title: s.title, artist: s.artist, artistId: s.artistId, artwork: s.thumbnail, artworkUrl: s.thumbnail, url: s.fileUrl, fileUrl: s.fileUrl },
  }));
  const chartQuiet = artistEntries.length === 0 && songEntries.length === 0;
  const heroH = Math.round(width * 1.1);
  const accent = mix(t.primary, '#ffffff', 0.5);
  const firstShare = first && second ? first.points / (first.points + second.points) : 1;

  return (
    <View style={styles.root}>
      <FollowBar bar={bar} backdrop={data.heroUri}>
        <Pressable onPress={bar.scrollToTop} style={styles.fbWho} accessibilityLabel={`Back to the top of ${jurName}`}>
          <View style={[styles.fbPin, { backgroundColor: rgba(t.primary, 0.6) }]}><PinGlyph /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.fbTitle} numberOfLines={1}>{jurName}</Text>
            <View style={styles.fbLine}>{playingChart && <Eq on />}<Text style={styles.fbSub} numberOfLines={1}>{barLine}</Text></View>
          </View>
        </Pressable>
        <Pressable onPress={openVote} style={styles.fbPill}><VoteGlyph size={15} /><Text style={styles.fbPillText}>Vote</Text></Pressable>
        {bar.docked && chartTracks.length > 0 && (
          <Pressable onPress={playChart} style={[styles.fbDock, { backgroundColor: t.primary }]} accessibilityLabel={playLabel}>
            {playingChart ? <PauseFill size={16} /> : <PlayFill size={17} />}
          </Pressable>
        )}
      </FollowBar>

      <Animated.ScrollView ref={bar.scrollRef} onScroll={bar.onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: lift + 120 }}>
        {/* 1 · HERO */}
        <View style={{ height: heroH }} onLayout={bar.titleLayout}>
          <Image source={data.heroImage} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel={data.heroIsArtist && first ? `${first.name}, ${finished ? 'last week’s' : 'this week’s'} number one in ${jurName}` : undefined} />
          {!data.heroIsArtist && <LinearGradient colors={[rgba(t.primary, 0.55), rgba(t.primary, 0.15)]} style={StyleSheet.absoluteFill} />}
          <LinearGradient colors={['rgba(7,9,15,0.5)', 'transparent', 'rgba(7,9,15,0.35)', '#07090f']} locations={[0, 0.25, 0.62, 1]} style={StyleSheet.absoluteFill} />
          <View style={styles.heroTop}>
            {place?.parent ? (
              <Pressable onPress={() => openPlace(place.parent.name)} style={styles.glass} accessibilityLabel={`Up to ${place.parent.name}`}>
                <Chevron left /><Text style={styles.glassText}>{place.parent.name}</Text>
              </Pressable>
            ) : (
              <Pressable onPress={() => (nav.canGoBack() ? nav.goBack() : openScreen('HomeMain'))} style={styles.glassC} accessibilityLabel="Back"><Chevron left size={18} /></Pressable>
            )}
            <Pressable onPress={share} style={styles.glassC} accessibilityLabel={`Share ${jurName}`}><ShareGlyph /></Pressable>
          </View>
          <View style={styles.heroContent}>
            <View style={styles.chips}>
              <View style={[styles.chip, state === 'LIVE' && { backgroundColor: rgba(t.primary, 0.55), borderColor: accent }]}>
                {state === 'LIVE' && <Eq on />}
                <Text style={styles.chipText}>{data.status?.title || 'Live this week'}</Text>
              </View>
              {!!tierChip && <View style={styles.chip}><Text style={styles.chipText}>{tierChip}</Text></View>}
              {isHome && <View style={styles.chip}><HomeGlyph /><Text style={styles.chipText}>Your home</Text></View>}
            </View>
            <Text style={[styles.heroName, jurName.length > 12 && { fontSize: 46, lineHeight: 50 }]} numberOfLines={2}>{jurName}</Text>
            <Text style={styles.statline}>
              {!first ? 'Nobody on the board yet. The first play, like or vote starts it.'
                : state === 'PREVIOUS_FINAL' ? <><Text style={styles.b}>{charting}</Text> {plural(data.artistsCharting, 'artist', 'artists')} charted · <Text style={styles.b}>{fmt(data.pointsThisWeek)}</Text> points last week</>
                  : state === 'PREVIOUS_CLOSING' ? <><Text style={styles.b}>{charting}</Text> charting{closes ? <> · final at <Text style={styles.b}>{closes}</Text></> : null}</>
                    : <><Text style={styles.b}>{charting}</Text> charting · <Text style={styles.b}>{fmt(data.pointsThisWeek)}</Text> pts{closes ? <> · final <Text style={styles.b}>{closes}</Text></> : null}</>}
            </Text>
          </View>
        </View>

        <View style={styles.body}>
          {first && (
            <Pressable onPress={() => viewArtist(first.id)} style={styles.crown} accessibilityLabel={`${crownKicker}: ${first.name}`}>
              {first.photo ? <Image source={{ uri: first.photo }} style={styles.crownImg} /> : <View style={[styles.crownImg, { backgroundColor: t.primary }]} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.crownK}><CrownGlyph color="#f5c451" /><Text style={styles.crownKText}>{crownKicker}</Text></View>
                <Text style={styles.crownN} numberOfLines={1}>{first.name}</Text>
              </View>
              <Chevron />
            </Pressable>
          )}

          {/* 2 · ACTIONS */}
          <View style={styles.actions} onLayout={bar.playLayout}>
            <Pressable onPress={playChart} disabled={!chartTracks.length} style={[styles.play, { backgroundColor: t.primary, shadowColor: t.primary }, !chartTracks.length && { opacity: 0.4 }]} accessibilityLabel={playLabel}>
              {playingChart ? <PauseFill size={24} /> : <View style={{ marginLeft: 3 }}><PlayFill size={24} /></View>}
            </Pressable>
            <Pressable onPress={openVote} style={[styles.pill, { backgroundColor: rgba(t.primary, 0.35), borderColor: t.border }]}><VoteGlyph /><Text style={styles.pillText} numberOfLines={1}>Vote in {jurName}</Text></Pressable>
            <Pressable onPress={() => openChart('song')} style={styles.pill} accessibilityLabel={`Charts for ${jurName}`}><Text style={styles.pillText}>Charts</Text></Pressable>
          </View>
          {chartTracks.length > 0 && <Text style={styles.cap}>Play button: {finished ? 'last' : 'this'} week’s top {chartTracks.length} in {jurName}, in chart order.</Text>}
          {!!data.bio && <Text style={styles.bio}>{data.bio}</Text>}

          {/* 3 · RIGHT NOW */}
          <View style={styles.card}>
            <View style={styles.secHead}>
              <Text style={styles.h2}>{state === 'PREVIOUS_FINAL' ? 'Last week’s ' : 'The '}<Text style={styles.em}>race</Text></Text>
              {neckAndNeck ? <Text style={[styles.tight, { color: accent }]}>Neck and neck</Text> : (
                <View style={styles.status}>
                  <View style={[styles.dot, (!first || finished) && { backgroundColor: 'rgba(255,255,255,0.35)' }]} />
                  <Text style={styles.statusText}>{!first ? 'Not started' : state === 'PREVIOUS_FINAL' ? 'Final' : closes ? `Final ${state === 'PREVIOUS_CLOSING' ? 'at ' : ''}${closes}` : 'Live'}</Text>
                </View>
              )}
            </View>
            {!first ? (
              <View style={{ gap: 12 }}>
                <Text style={styles.muted}>Nobody has scored in {jurName} {finished ? 'yet' : 'this week'}. The first play, like or vote starts the race.</Text>
                <Pressable onPress={() => openScreen('Find')} style={[styles.pill, { alignSelf: 'flex-start' }]}><Text style={styles.pillText}>Find music from {jurName}</Text></Pressable>
              </View>
            ) : (
              <>
                <PaintFight first={first} second={second} dry={state === 'PREVIOUS_FINAL'} formatPoints={fmt} onOpenFirst={() => viewArtist(first.id)} onOpenSecond={() => second && viewArtist(second.id)} />
                <View style={styles.meter} accessibilityLabel={second ? `${first.name} has ${Math.round(firstShare * 100)} percent of the top two's points` : `${first.name} is the only artist with points`}>
                  <View style={[styles.meterFill, { width: `${firstShare * 100}%`, backgroundColor: t.primary }]} />
                </View>
                <Text style={styles.raceLine}>
                  {!second ? <><Text style={styles.b}>{first.name}</Text> is the only artist on the board in {jurName} {finished ? 'last week' : 'this week'}.</>
                    : tied ? <><Text style={styles.b}>{first.name}</Text> and <Text style={styles.b}>{second.name}</Text> are tied on {fmt(first.points)} points. Vote points, then plays, then likes break the tie.</>
                      : state === 'PREVIOUS_FINAL' ? <><Text style={styles.b}>{first.name}</Text> won last week by <Text style={styles.b}>{fmt(gap)} {plural(gap, 'point', 'points')}</Text>.</>
                        : <><Text style={styles.b}>{first.name}</Text> leads by {neckAndNeck ? 'just ' : ''}<Text style={styles.b}>{fmt(gap)} {plural(gap, 'point', 'points')}</Text>.{third && second.points > third.points ? ` ${third.name} is third, ${fmt(second.points - third.points)} behind ${second.name}.` : ''}</>}
                </Text>
                <Text style={styles.raceFoot}>
                  Points are weighted votes + plays + 5 × likes.{' '}
                  <Text style={styles.link} onPress={() => openScreen('Help', { section: 'awards-winner' })}>How the race works</Text>
                </Text>
              </>
            )}
          </View>

          {songOfWeek ? (
            <View style={[styles.card, styles.song1]}>
              {!!songOfWeek.image && <Image source={{ uri: songOfWeek.image }} blurRadius={30} style={[StyleSheet.absoluteFill, { opacity: 0.45 }]} />}
              <Pressable onPress={() => viewSong(songOfWeek.id)}>
                {songOfWeek.image ? <Image source={{ uri: songOfWeek.image }} style={styles.song1Art} /> : <View style={[styles.song1Art, { backgroundColor: t.primary }]} />}
              </Pressable>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={styles.kicker}>{finished ? 'Last week’s number one song' : 'Number one song · this week'}</Text>
                <Text style={styles.song1Title} numberOfLines={2} onPress={() => viewSong(songOfWeek.id)}>{songOfWeek.title}</Text>
                <Text style={styles.song1Artist} numberOfLines={1} onPress={songOfWeek.artistId ? () => viewArtist(songOfWeek.artistId) : undefined}>{songOfWeek.artist}</Text>
                <View style={styles.song1Meta}><RankMove movement={songOfWeek.movement} isNew={songOfWeek.isNew} /><Text style={styles.muted}>{fmt(songOfWeek.points)} pts</Text></View>
                <Pressable onPress={() => playSong(songOfWeek)} style={[styles.listen, { backgroundColor: t.primary }]} accessibilityLabel={`Listen to the number one song, ${songOfWeek.title}`}>
                  <PlayFill /><Text style={styles.pillText}>Listen</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={[styles.card, styles.song1]}>
              <View style={[styles.song1Art, styles.song1Ph]}><NoteGlyph /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.kicker}>Number one song</Text>
                <Text style={styles.muted}>No song has scored here {finished ? 'yet' : 'this week yet'}.</Text>
              </View>
            </View>
          )}

          {/* NEIGHBORHOODS */}
          {hoods && hoods.items.length > 0 && (
            <View style={{ marginTop: 26 }}>
              <Text style={styles.hoodsLabel}>{hoods.label}</Text>
              <View style={{ gap: 8 }}>
                {hoods.items.map((p) => {
                  if (!p.open) {
                    return (
                      <View key={p.id} style={[styles.place, { opacity: 0.55 }]}>
                        <View style={{ flex: 1 }}><Text style={styles.placeSmall}>Opening soon</Text><Text style={styles.placeName}>{p.name}</Text></View>
                      </View>
                    );
                  }
                  const lead = placeLeaders[p.id];
                  const leader = lead && !lead.none ? lead : null;
                  return (
                    <Pressable key={p.id} onPress={() => openPlace(p.name)} style={styles.place} accessibilityLabel={`${p.name}${leader ? `. ${leader.finished ? 'Last week’s' : 'This week’s'} number one: ${leader.name}` : ''}`}>
                      {leader?.photo && <Image source={{ uri: leader.photo }} style={[StyleSheet.absoluteFill, { opacity: 0.35 }]} />}
                      {leader?.photo && <LinearGradient colors={['#07090f', 'rgba(7,9,15,0.4)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.placeSmall}>{p.isDistrict ? 'District' : 'Neighborhood'}</Text>
                        <Text style={styles.placeName}>{p.name}</Text>
                        <Text style={styles.placeLead} numberOfLines={1}>
                          {leader ? <>{leader.finished ? 'Last week’s #1' : '#1 this week'} · <Text style={styles.b}>{leader.name}</Text> · {fmt(leader.points)} pts</> : lead ? 'Nobody charting yet' : ' '}
                        </Text>
                      </View>
                      <Chevron />
                    </Pressable>
                  );
                })}
                {hoods.more > 0 && <Text style={styles.muted}>+{hoods.more} more</Text>}
              </View>
            </View>
          )}

          {/* 4 · CHART */}
          <View style={{ marginTop: 30 }}>
            <Text style={styles.eyebrow}>{data.status?.title || 'This week’s chart'}</Text>
            <Text style={styles.chartTitle}>Who {jurName} is <Text style={styles.em}>backing</Text></Text>
            {!chartQuiet && <Text style={styles.chartKey}>Each stroke is that entry’s points against #1, painted with its own cover.</Text>}
            {chartQuiet ? (
              <View style={{ gap: 12, marginTop: 10 }}>
                <Text style={styles.muted}>Nobody has scored in {jurName} this week yet. Every play, like and vote counts toward the chart.</Text>
                <Pressable onPress={() => openChart('song')} style={styles.fullBtn}><Text style={styles.pillText}>See the full charts</Text></Pressable>
              </View>
            ) : (
              <>
                <View style={styles.seg}>
                  {(['song', 'artist'] as const).map((k) => (
                    <Pressable key={k} onPress={() => setBoardTab(k)} style={[styles.segBtn, boardTab === k && styles.segOn]} accessibilityState={{ selected: boardTab === k }}>
                      <Text style={[styles.segText, boardTab === k && { color: '#07090f' }]}>{k === 'song' ? 'Songs' : 'Artists'}</Text>
                    </Pressable>
                  ))}
                </View>
                {boardTab === 'artist' ? (
                  <PaintChart
                    kind="artist"
                    title={<>Top <Text style={styles.em}>artists</Text></>}
                    label={`Top artists in ${jurName} this week`}
                    entries={artistEntries}
                    emptyText={`No artist has scored in ${jurName} this week yet.`}
                    onOpen={(e) => viewArtist(e.id)}
                    onPlay={(e) => playArtist(e.raw)}
                    moreLabel="See the full artist chart"
                    onMore={() => openChart('artist')}
                  />
                ) : (
                  <PaintChart
                    kind="song"
                    title={<>Top <Text style={styles.em}>tracks</Text></>}
                    label={`Top tracks in ${jurName} this week`}
                    entries={songEntries}
                    emptyText={`No song has scored in ${jurName} this week yet.`}
                    nowId={currentId}
                    isPlaying={isPlaying}
                    onOpen={(e) => viewSong(e.id)}
                    onPlay={(e) => playChartSong(e.raw)}
                    onMenu={(song) => setSongMenu({ song, key: Date.now() })}
                    moreLabel="See the full song chart"
                    onMore={() => openChart('song')}
                  />
                )}
              </>
            )}
          </View>

          {/* 5 · HALL OF FAME */}
          <View style={{ marginTop: 30 }}>
            <WinnersTimeline jurisdiction={jurName} jurisdictionId={data.jurisdictionId} variant="embedded" initialInterval="week" initialCategory="song" initialCount={5} />
          </View>

          <View style={{ marginTop: 24 }}><AdSlot placement="jurisdiction" /></View>
        </View>
      </Animated.ScrollView>

      {songMenu && (
        <SongMenu key={songMenu.key} song={songMenu.song} onClose={() => setSongMenu(null)} onPlayNow={(song: any) => playSong({ ...song, thumbnail: song.artwork })} isGuest={isGuest} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  center: { alignItems: 'center', justifyContent: 'center' },
  errorText: { color: 'rgba(255,255,255,0.8)', fontSize: 15, textAlign: 'center' },
  b: { color: '#fff', fontWeight: '800' },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  heroTop: { position: 'absolute', top: 12, left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  glass: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 38, paddingLeft: 8, paddingRight: 14, borderRadius: 19, backgroundColor: 'rgba(7,9,15,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  glassText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  glassC: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(7,9,15,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  heroContent: { position: 'absolute', left: 18, right: 18, bottom: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(7,9,15,0.55)' },
  chipText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  heroName: { color: '#fff', fontSize: 58, lineHeight: 62, fontFamily: SERIF, fontStyle: 'italic', letterSpacing: -1 },
  statline: { color: 'rgba(255,255,255,0.78)', fontSize: 14, marginTop: 6 },
  body: { paddingHorizontal: 16 },
  crown: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', marginTop: 6 },
  crownImg: { width: 48, height: 48, borderRadius: 24 },
  crownK: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  crownKText: { color: 'rgba(255,255,255,0.75)', fontSize: 12, fontWeight: '800' },
  crownN: { color: '#fff', fontSize: 17, fontWeight: '800', marginTop: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16 },
  play: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  pill: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 7, height: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.06)' },
  pillText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  cap: { color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 8 },
  bio: { color: 'rgba(255,255,255,0.8)', fontSize: 15, lineHeight: 22, marginTop: 14 },
  card: { marginTop: 18, padding: 16, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', gap: 12, overflow: 'hidden' },
  secHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  h2: { color: '#fff', fontSize: 22, fontWeight: '800' },
  tight: { fontSize: 13, fontWeight: '800' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#3ddc84' },
  statusText: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, fontWeight: '700' },
  muted: { color: 'rgba(255,255,255,0.65)', fontSize: 14, lineHeight: 20 },
  meter: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  meterFill: { height: '100%', borderRadius: 3 },
  raceLine: { color: 'rgba(255,255,255,0.8)', fontSize: 14.5, lineHeight: 21 },
  raceFoot: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, lineHeight: 18 },
  link: { color: '#fff', fontWeight: '700', textDecorationLine: 'underline' },
  song1: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  song1Art: { width: 110, height: 110, borderRadius: 12 },
  song1Ph: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  kicker: { color: 'rgba(255,255,255,0.7)', fontSize: 11.5, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  song1Title: { color: '#fff', fontSize: 19, fontWeight: '800' },
  song1Artist: { color: 'rgba(255,255,255,0.8)', fontSize: 14 },
  song1Meta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  listen: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', height: 36, paddingHorizontal: 14, borderRadius: 18, marginTop: 4 },
  hoodsLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 10 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' },
  placeSmall: { color: 'rgba(255,255,255,0.55)', fontSize: 11.5, fontWeight: '700' },
  placeName: { color: '#fff', fontSize: 17, fontWeight: '800', marginTop: 1 },
  placeLead: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, marginTop: 3 },
  eyebrow: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  chartTitle: { color: '#fff', fontSize: 28, fontWeight: '800', marginTop: 4 },
  chartKey: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, marginTop: 6 },
  fullBtn: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  seg: { flexDirection: 'row', alignSelf: 'flex-start', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', marginTop: 14, marginBottom: 14 },
  segBtn: { paddingHorizontal: 18, height: 32, borderRadius: 999, justifyContent: 'center' },
  segOn: { backgroundColor: '#fff' },
  segText: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, fontWeight: '700' },
  fbWho: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  fbPin: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  fbTitle: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  fbLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fbSub: { color: 'rgba(255,255,255,0.75)', fontSize: 12, flexShrink: 1 },
  fbPill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)' },
  fbPillText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  fbDock: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
