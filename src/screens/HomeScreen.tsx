// src/screens/HomeScreen.tsx — mobile port of web src/homePage.jsx (Dec 2026).
//
// Home is short and about you (the Feed keeps its own screen):
//   1. What's [your area] playing — today's song race, top 3, live, with Vote
//      right under it. The card takes the #1 song's artwork colours. With one
//      or two songs in the race, the open spots fill with the artist behind
//      the #1, then yesterday's winner or the newest song (random per visit),
//      then this week's top artist; "this spot is open" is the last resort.
//   2. Jump back in — your playlists and the ones you saved.
//   3. New from artists you follow (NEW on songs since your last look at
//      release alerts).
//   4. Top songs this week — 12 songs in pages of four.
//   5. New in [your area].
//   6. The playlist spotlight — the area's most followed community playlist
//      (else its most followed public one) with its first five songs.
//   7. Playlists from [area].
//   8. Charts — tiles that open Charts on a place and period.
//   9. Artists near you — this week's top artists.
//  10. One ad.
// Taps (same everywhere): a cover or title opens the song; ▶ plays; ⋮ or a
// long-press opens the song menu. Nothing plays by itself.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { useFeedback } from '../context/FeedbackContext';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { nameOf } from '../utils/displayName';
import { fetchStandings, formatCloseTime, describeBoard, playEntry, type Board, type BoardEntry } from '../utils/standings';
import { toLocalISO } from '../utils/periodBounds';
import { JURISDICTION_NAMES, INTERVAL_IDS } from '../utils/IdMappings';
import { ALERTS_CHANGED, fetchAlertSummary } from '../utils/releaseAlerts';
import { onAppEvent } from '../utils/appEvents';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import useScrollToTop from '../hooks/useScrollToTop';
import AdSlot from '../components/AdSlot';
import LastWonNotification from './LastWonNotification';
import RewindBanner from '../components/RewindBanner';
import SongMenu, { KebabIcon, hasSongMenu, songMenuLongPress } from '../components/SongMenu';
import {
  Art, CheckGlyph, ChevronGlyph, Em, NoteGlyph, PersonGlyph, PlayDot, PlayGlyph, SectionHead, Shelf,
  SparkGlyph, TrophyGlyph, VoteGlyph, Wash,
} from '../components/ui/kit';

const DEFAULT_JURISDICTION = { id: '1cf6ceb1-aae6-4113-98c0-d9fe8ad8b5e3', name: 'Harlem' };

interface HomeSong {
  id: string; songId: string; type: 'song'; title: string; artist: string; artistId: string | null;
  artwork: string | null; artworkUrl: string | null; url: string | null; fileUrl: string | null;
  createdAt?: string | null; isNew?: boolean; rank?: number; awardDate?: string;
}

const toSong = (item: any): HomeSong => ({
  id: item.songId || item.id,
  songId: item.songId || item.id,
  type: 'song',
  title: item.title || 'Untitled',
  artist: nameOf(item.artist) || item.artistName || 'Unknown artist',
  artistId: item.artist?.userId || item.artistId || null,
  artwork: buildUrl(item.artworkUrl) || null,
  artworkUrl: buildUrl(item.artworkUrl) || null,
  url: buildUrl(item.fileUrl) || null,
  fileUrl: buildUrl(item.fileUrl) || null,
  createdAt: item.createdAt || null,
});

const entryToSong = (e: BoardEntry): HomeSong => ({
  id: e.id, songId: e.id, type: 'song', title: e.name, artist: e.artistName || 'Unknown artist',
  artistId: e.artistId || null, artwork: e.artwork, artworkUrl: e.artwork, url: e.fileUrl, fileUrl: e.fileUrl,
});

const toTrack = (t: any) => ({
  ...t,
  id: t.songId || t.id,
  songId: t.songId || t.id,
  type: 'song',
  title: t.title || 'Untitled',
  artist: t.artistName || t.artist || 'Unknown artist',
  artistName: t.artistName || t.artist || 'Unknown artist',
  artwork: buildUrl(t.artworkUrl),
  artworkUrl: buildUrl(t.artworkUrl),
  url: buildUrl(t.fileUrl),
  fileUrl: buildUrl(t.fileUrl),
});

const toApiDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
// A day in New York time (awards are dated in Eastern time), as YYYY-MM-DD.
const estDay = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);
  } catch {
    return toApiDate(d);
  }
};
const shortDate = (iso?: string) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
// Awards are made per genre: keep the newest day, and that day's biggest winner.
const newestWinner = (awards: any[]) => awards.reduce((best: any, a: any) => {
  if (!a?.awardDate) return best;
  if (!best || a.awardDate > best.awardDate) return a;
  if (a.awardDate < best.awardDate) return best;
  const weight = (x: any) => (x?.totalPoints ?? x?.weightedPoints ?? x?.votesCount ?? 0);
  return weight(a) > weight(best) ? a : best;
}, null);
const firstLine = (bio?: string) => {
  const text = String(bio || '').trim();
  if (!text) return '';
  const line = text.split(/\n+/)[0];
  const sentence = line.match(/^.*?[.!?](\s|$)/);
  return (sentence ? sentence[0] : line).trim();
};
const clock = (secs: any) => {
  const v = Math.round(Number(secs) || 0);
  return v <= 0 ? '' : `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};
const followersLine = (n: any) => (n == null ? '' : `${Number(n).toLocaleString('en-US')} follower${Number(n) === 1 ? '' : 's'}`);
const playlistCover = (pl: any): string | null => buildUrl(pl.coverImageUrl) || buildUrl((pl.firstFourArtworks || []).find(Boolean)) || null;

const CHART_COLOURS = ['#B51C24', '#4A1A8C', '#0F7A3E', '#163387', '#C44B0A'];
const chartTiles = (area: { name: string }, placeKey: string) => {
  const tiles = [
    { place: area.name, placeKey, period: 'daily', label: 'today' },
    { place: area.name, placeKey, period: 'weekly', label: 'this week' },
    { place: area.name, placeKey, period: 'monthly', label: 'this month' },
  ];
  if (placeKey !== 'harlem') {
    tiles.push({ place: 'All of Harlem', placeKey: 'harlem', period: 'weekly', label: 'this week' });
    tiles.push({ place: 'All of Harlem', placeKey: 'harlem', period: 'annual', label: 'this year' });
  } else {
    tiles.push({ place: area.name, placeKey, period: 'annual', label: 'this year' });
  }
  return tiles.map((tile, i) => ({ ...tile, colour: CHART_COLOURS[i % CHART_COLOURS.length] }));
};

type Filler =
  | { kind: 'artist'; key: string; tag: string; artist: { id: string; name: string; photo: string | null; area: string; bio: string; followers: number | null } }
  | { kind: 'winner' | 'drop'; key: string; tag: string; song: HomeSong };

// ★ A song card. Cover or title → song; ▶ → plays; ⋮ / long-press → menu.
const HomeSongCard: React.FC<{ song: HomeSong; onOpen: (s: HomeSong) => void; onPlay: (s: HomeSong) => void; onArtist: (s: HomeSong) => void; onMenu: (s: HomeSong) => void }> = ({ song: s, onOpen, onPlay, onArtist, onMenu }) => (
  <View style={styles.card}>
    <View style={styles.cardArt}>
      <Pressable onPress={() => onOpen(s)} {...songMenuLongPress(s, onMenu)} accessibilityLabel={`Open ${s.title} by ${s.artist}`}>
        <Art uri={s.artwork} style={styles.cardImg} />
        {s.isNew && <View style={styles.newTag}><Text style={styles.newTagText}>New</Text></View>}
      </Pressable>
      <PlayDot onPress={() => onPlay(s)} size={36} label={`Play ${s.title} by ${s.artist}`} style={styles.cardPlay} />
    </View>
    <View style={styles.cardMeta}>
      <Text style={styles.cardTitle} numberOfLines={1} onPress={() => onOpen(s)}>{s.title}</Text>
      {hasSongMenu(s) && (
        <Pressable onPress={() => onMenu(s)} hitSlop={10} accessibilityLabel={`More options for ${s.title}`}>
          <KebabIcon color="rgba(255,255,255,0.7)" size={17} />
        </Pressable>
      )}
    </View>
    <Text style={styles.cardSub} numberOfLines={1} onPress={() => onArtist(s)}>{s.artist}</Text>
  </View>
);

export default function HomeScreen() {
  const t = useUnisTheme();
  const t2 = mix(t.primary, '#ffffff', 0.42);
  const { width } = useWindowDimensions();
  const lift = useBottomBarLift();
  const { user, isGuest } = useAuth();
  const { requestPlay, requestPlayCollection, playlists = [], followedPlaylists = [] } = usePlayer();
  const feedback = useFeedback();
  const scrollRef = useScrollToTop('HomeMain');

  const signedIn = !!user && !isGuest;
  const userId = user?.userId;
  const area = user?.jurisdiction?.jurisdictionId
    ? { id: user.jurisdiction.jurisdictionId, name: (user.jurisdiction as any).name || DEFAULT_JURISDICTION.name }
    : DEFAULT_JURISDICTION;
  const placeKey = JURISDICTION_NAMES[area.id] || 'harlem';

  const [nonce, setNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [race, setRace] = useState<Board | null>(null);
  const [raceFailed, setRaceFailed] = useState(false);
  const [artists, setArtists] = useState<BoardEntry[]>([]);
  const [fresh, setFresh] = useState<HomeSong[]>([]);
  const [following, setFollowing] = useState<HomeSong[]>([]);
  const [weekTop, setWeekTop] = useState<HomeSong[]>([]);
  const [placeLists, setPlaceLists] = useState<any[]>([]);
  const [spotlight, setSpotlight] = useState<{ playlist: any; tracks: any[] } | null>(null);
  const [alertSeen, setAlertSeen] = useState<{ on: boolean; seenAt: string | null }>({ on: false, seenAt: null });
  const [voteHistory, setVoteHistory] = useState<any[]>([]);
  const [leadArtist, setLeadArtist] = useState<{ forId: string | null; status: string; data: any }>({ forId: null, status: 'idle', data: null });
  const [lastWinner, setLastWinner] = useState<{ areaId: string | null; status: string; song: HomeSong | null }>({ areaId: null, status: 'idle', song: null });
  const [winnerFirst] = useState(() => Math.random() < 0.5);
  const [menuSong, setMenuSong] = useState<{ song: HomeSong; key: number } | null>(null);

  // ── Today's race (top 3) ──
  useEffect(() => {
    let alive = true;
    setRaceFailed(false);
    fetchStandings({ type: 'song', jurisdictionId: area.id, genre: 'all', period: 'daily', limit: 3 } as any)
      .then((board) => { if (alive) setRace(board); })
      .catch((err) => {
        console.error('[Home] race load failed:', err?.message || err);
        if (alive) setRaceFailed(true);
      })
      .finally(() => { if (alive) setRefreshing(false); });
    return () => { alive = false; };
  }, [area.id, nonce]);

  const entries = (race?.entries || []).filter((e) => e.points > 0).slice(0, 3);
  const short = !!race && entries.length < 3;
  const leadArtistId = short && entries.length > 0 ? entries[0].artistId || null : null;
  const leadArtistName = short && entries.length > 0 ? entries[0].artistName || '' : '';

  // ── The artist behind the #1 song ──
  useEffect(() => {
    if (!leadArtistId) return undefined;
    let alive = true;
    setLeadArtist({ forId: leadArtistId, status: 'loading', data: null });
    Promise.all([
      axiosInstance.get(`/v1/users/profile/${leadArtistId}`),
      axiosInstance.get(`/v1/users/${leadArtistId}/followers/count`).catch(() => ({ data: { count: null } })),
    ])
      .then(([profileRes, followersRes]: any[]) => {
        if (!alive) return;
        const a = profileRes?.data || {};
        setLeadArtist({
          forId: leadArtistId,
          status: 'ready',
          data: {
            id: leadArtistId,
            name: a.username || leadArtistName || 'Artist',
            photo: a.photoUrl ? buildUrl(a.photoUrl) : null,
            area: a.jurisdiction?.name || '',
            bio: firstLine(a.bio),
            followers: followersRes?.data?.count ?? null,
          },
        });
      })
      .catch((err) => {
        console.error('[Home] #1 artist load failed (card skipped):', err?.message || err);
        if (alive) setLeadArtist({ forId: leadArtistId, status: 'failed', data: null });
      });
    return () => { alive = false; };
  }, [leadArtistId, leadArtistName]);

  // ── The latest Song of the Day (usually yesterday's winner) ──
  useEffect(() => {
    if (!short) return undefined;
    let alive = true;
    setLastWinner({ areaId: area.id, status: 'loading', song: null });
    const from = new Date();
    from.setDate(from.getDate() - 7);
    axiosInstance
      .get(`/v1/awards/past?type=song&startDate=${toApiDate(from)}&endDate=${toApiDate(new Date())}&jurisdictionId=${area.id}&intervalId=${INTERVAL_IDS.daily}`)
      .then((res) => {
        if (!alive) return;
        const today = estDay(0);
        const award = newestWinner((Array.isArray(res.data) ? res.data : []).filter((a: any) => a?.song
          && !a.song.removed && !a.song.deletedAt && (!a.awardDate || a.awardDate <= today)));
        setLastWinner({
          areaId: area.id,
          status: 'ready',
          song: award ? { ...toSong({ ...award.song, songId: award.song.songId || award.targetId }), awardDate: award.awardDate } : null,
        });
      })
      .catch((err) => {
        console.error('[Home] last winner load failed (card skipped):', err?.message || err);
        if (alive) setLastWinner({ areaId: area.id, status: 'failed', song: null });
      });
    return () => { alive = false; };
  }, [short, area.id]);

  // ── Artists near you, top songs this week, playlists from the area, new in the area ──
  useEffect(() => {
    let alive = true;
    fetchStandings({ type: 'artist', jurisdictionId: area.id, genre: 'all', period: 'weekly', limit: 8 } as any)
      .then((board) => { if (alive) setArtists(board.entries); })
      .catch((err) => { console.error('[Home] top artists load failed (row hidden):', err?.message || err); if (alive) setArtists([]); });
    fetchStandings({ type: 'song', jurisdictionId: area.id, genre: 'all', period: 'weekly', limit: 12 } as any)
      .then((board) => { if (alive) setWeekTop(board.entries.filter((e) => e.points > 0).map((e) => ({ ...entryToSong(e), rank: e.rank }))); })
      .catch((err) => { console.error('[Home] top songs this week load failed (section hidden):', err?.message || err); if (alive) setWeekTop([]); });
    axiosInstance.get(`/v1/playlists/place/${area.id}?limit=12`)
      .then((res) => { if (alive) setPlaceLists((Array.isArray(res.data) ? res.data : []).filter((p: any) => p?.playlistId && p.songCount > 0)); })
      .catch((err) => { console.error('[Home] playlists from the area load failed (sections hidden):', err?.message || err); if (alive) setPlaceLists([]); });
    axiosInstance.get(`/v1/media/new?jurisdictionId=${area.id}&limit=8`)
      .then((res) => { if (alive) setFresh((Array.isArray(res.data) ? res.data : []).map(toSong)); })
      .catch((err) => { console.error('[Home] new releases load failed (row hidden):', err?.message || err); if (alive) setFresh([]); });
    return () => { alive = false; };
  }, [area.id, nonce]);

  // ── The playlist spotlight ──
  const spotlightPick = useMemo(() => placeLists.find((p) => p.type === 'community') || placeLists[0] || null, [placeLists]);
  useEffect(() => {
    if (!spotlightPick) { setSpotlight(null); return undefined; }
    let alive = true;
    axiosInstance.get(`/v1/playlists/${spotlightPick.playlistId}`)
      .then((res) => {
        if (!alive) return;
        const data = res.data || {};
        const tracks = (data.tracks || []).filter((x: any) => (x.status || 'active') === 'active').map(toTrack).filter((x: any) => x.url);
        setSpotlight(tracks.length ? { playlist: { ...data, ...spotlightPick }, tracks } : null);
      })
      .catch((err) => { console.error('[Home] playlist spotlight load failed (section hidden):', err?.message || err); if (alive) setSpotlight(null); });
    return () => { alive = false; };
  }, [spotlightPick]);

  // ── Signed in: today's vote, new songs from people you follow, release alerts ──
  useEffect(() => {
    if (!signedIn) { setVoteHistory([]); setFollowing([]); return undefined; }
    let alive = true;
    axiosInstance.get('/v1/vote/history?limit=20')
      .then((res) => { if (alive) setVoteHistory(Array.isArray(res.data) ? res.data : []); })
      .catch((err) => { console.error('[Home] vote history load failed:', err?.message || err); if (alive) setVoteHistory([]); });
    axiosInstance.get('/v1/media/following/new?days=7&limit=12')
      .then((res) => { if (alive) setFollowing((Array.isArray(res.data) ? res.data : []).map(toSong)); })
      .catch((err) => { console.error('[Home] following drops load failed (row hidden):', err?.message || err); if (alive) setFollowing([]); });
    const loadSeen = () => fetchAlertSummary()
      .then((sum: any) => { if (alive) setAlertSeen({ on: !!sum?.inApp, seenAt: sum?.seenAt || null }); })
      .catch((err: any) => console.error('[Home] release alert summary failed (no NEW tags):', err?.message || err));
    loadSeen();
    const off = onAppEvent(ALERTS_CHANGED, loadSeen);
    return () => { alive = false; off(); };
  }, [signedIn, userId, nonce]);

  const isNewToYou = (s: HomeSong) => {
    if (!alertSeen.on || !s.createdAt) return false;
    if (!alertSeen.seenAt) return true;
    const made = Date.parse(s.createdAt);
    const seen = Date.parse(alertSeen.seenAt);
    return !Number.isNaN(made) && !Number.isNaN(seen) && made > seen;
  };

  const votedToday = useMemo(() => {
    const today = toLocalISO(new Date());
    return voteHistory.some((v) => v?.voteDate === today
      && /^(dai|day)/i.test(v?.interval || 'day')
      && String(v?.targetType || '').toLowerCase() === 'song'
      && (!v?.jurisdictionId || v.jurisdictionId === area.id));
  }, [voteHistory, area.id]);

  const library = useMemo(() => {
    const seen = new Set<string>();
    const out: any[] = [];
    [...(playlists || []), ...(followedPlaylists || [])].forEach((pl: any) => {
      const id = pl?.playlistId || pl?.id;
      if (!id || seen.has(id)) return;
      seen.add(id);
      out.push({ ...pl, id });
    });
    return out.slice(0, 6);
  }, [playlists, followedPlaylists]);

  // ── Actions ──
  const play = useCallback((song: HomeSong) => {
    if (!song?.url) { feedback.info('This song is unavailable right now'); return; }
    requestPlay(song as any);
  }, [requestPlay, feedback]);
  const playRaceEntry = useCallback(async (entry: BoardEntry) => {
    const ok = await playEntry(entry, requestPlay as any, 'home');
    if (!ok) feedback.info('This song is unavailable right now');
  }, [requestPlay, feedback]);
  const openMenu = useCallback((song: HomeSong) => setMenuSong({ song, key: Date.now() }), []);
  const openSong = useCallback((s: { id: string }) => openScreen('Song', { songId: s.id }), []);
  const openArtist = useCallback((s: { artistId?: string | null }) => { if (s.artistId) openScreen('Artist', { artistId: s.artistId }); }, []);
  const vote = () => openScreen('Vote');
  const openChart = (key: string, period: string) => openScreen('Charts', { type: 'song', period, genre: 'all', place: key });
  const playSpotlight = (index = 0) => {
    if (!spotlight) return;
    const pl = spotlight.playlist;
    requestPlayCollection({ tracks: spotlight.tracks, playlist: { playlistId: pl.playlistId, id: pl.playlistId, name: pl.name }, startIndex: index });
  };
  const refresh = () => { setRefreshing(true); setNonce((n) => n + 1); };

  // ── Race card words ──
  const leadArt = entries[0]?.artwork || null;
  let liveLine = 'Live today';
  if (race) {
    if (race.state === 'LIVE') {
      const tm = formatCloseTime(race.closesAt);
      liveLine = tm ? `Live · closes ${/^12:00\s?AM$/i.test(tm) ? 'at midnight' : `at ${tm}`}` : 'Live today';
    } else {
      liveLine = describeBoard(race).title;
    }
  }
  const lede = race && entries.length === 0
    ? 'Nobody has scored today yet. Your vote could put the first song on the board.'
    : race?.state === 'PREVIOUS_FINAL'
      ? 'Yesterday’s final. Today’s race starts with the first play, like or vote.'
      : race?.state === 'PREVIOUS_CLOSING'
        ? 'Yesterday’s race is wrapping up. Today’s starts with the first play, like or vote.'
        : 'Today’s song race, live. One vote a day decides who tops it at midnight.';

  // ── Race card fillers ──
  const need = short ? 3 - entries.length : 0;
  const fillersLoading = need > 0 && (
    (!!leadArtistId && (leadArtist.forId !== leadArtistId || leadArtist.status === 'loading'))
    || lastWinner.areaId !== area.id || lastWinner.status === 'loading');
  let fillers: Filler[] = [];
  if (need > 0 && !fillersLoading) {
    const shown = new Set(entries.map((e) => String(e.id)));
    const pool: Filler[] = [];
    if (leadArtist.forId === leadArtistId && leadArtist.data) {
      pool.push({ kind: 'artist', key: `artist-${leadArtist.data.id}`, tag: 'Behind the #1', artist: leadArtist.data });
    }
    const w = lastWinner.song && !shown.has(String(lastWinner.song.id)) ? lastWinner.song : null;
    const winner: Filler | null = w ? {
      kind: 'winner', key: `winner-${w.id}`,
      tag: w.awardDate === estDay(-1) ? 'Yesterday’s winner' : `Song of the Day · ${shortDate(w.awardDate)}`,
      song: w,
    } : null;
    const d = fresh.find((s) => !shown.has(String(s.id)) && String(s.id) !== String(w?.id));
    const drop: Filler | null = d ? { kind: 'drop', key: `drop-${d.id}`, tag: `Just dropped in ${area.name}`, song: d } : null;
    pool.push(...((winnerFirst ? [winner, drop] : [drop, winner]).filter(Boolean) as Filler[]));
    const top = artists.find((a) => a.id && String(a.id) !== String(entries[0]?.artistId));
    if (top) {
      pool.push({ kind: 'artist', key: `top-${top.id}`, tag: 'Top artist this week', artist: { id: top.id, name: top.name, photo: top.artwork, area: top.homeJurisdictionName || '', bio: '', followers: null } });
    }
    fillers = pool.slice(0, need);
  }
  const openSpots = need > 0 && !fillersLoading ? need - fillers.length : 0;

  const raceRow = (key: string, art: React.ReactNode, washUri: string | null, rank: React.ReactNode, label: string | null, name: string, sub: string, onOpen: () => void, onPlay?: () => void, playLabel?: string) => (
    <View key={key} style={styles.entry}>
      <Wash uri={washUri} opacity={0.75} veil={0.48} radius={14} />
      <View style={styles.entryRank}>{rank}</View>
      <Pressable onPress={onOpen} accessibilityLabel={label ? `${label}: ${name}` : `Open ${name}`}>{art}</Pressable>
      <Pressable onPress={onOpen} style={styles.entryText}>
        {!!label && <Text style={styles.entryLabel} numberOfLines={1}>{label}</Text>}
        <Text style={styles.entryName} numberOfLines={1}>{name}</Text>
        <Text style={styles.entrySub} numberOfLines={1}>{sub}</Text>
      </Pressable>
      {onPlay && <PlayDot onPress={onPlay} size={38} label={playLabel || `Play ${name}`} />}
    </View>
  );

  const fillerRow = (f: Filler) => {
    if (f.kind === 'artist') {
      const a = f.artist;
      const sub = [a.area, followersLine(a.followers)].filter(Boolean).join(' · ') || 'Artist';
      return raceRow(f.key, <Art uri={a.photo} style={[styles.entryArt, { borderRadius: 27 }]} />, a.photo,
        <PersonGlyph size={18} color="rgba(255,255,255,0.55)" />, f.tag, a.name, sub, () => openScreen('Artist', { artistId: a.id }));
    }
    const s = f.song;
    return raceRow(f.key, <Art uri={s.artwork} style={styles.entryArt} />, s.artwork,
      f.kind === 'winner' ? <TrophyGlyph color="rgba(255,255,255,0.55)" /> : <SparkGlyph color="rgba(255,255,255,0.55)" />,
      f.tag, s.title, s.artist, () => openSong(s), () => play(s), `Play ${s.title} by ${s.artist}`);
  };

  // Top songs this week: pages of four rows, swiped sideways.
  const topPages = useMemo(() => {
    const pages: HomeSong[][] = [];
    for (let i = 0; i < weekTop.length; i += 4) pages.push(weekTop.slice(i, i + 4));
    return pages;
  }, [weekTop]);
  const pageW = Math.min(width * 0.86, 340);
  const otherLists = placeLists.filter((p) => p.playlistId !== spotlight?.playlist?.playlistId);

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: lift + 120 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#fff" />}
      >
        <LinearGradient colors={['#0c1018', '#07090f']} style={styles.topFade} pointerEvents="none" />
        <RewindBanner />

        {/* ── WHAT'S [AREA] PLAYING ── */}
        <View style={styles.race} accessibilityLabel="Today's race">
          <Wash uri={leadArt} opacity={0.8} veil={0.38} blur={60} radius={14} />
          <View style={styles.live}>
            <View style={[styles.liveDot, { backgroundColor: race?.state === 'LIVE' ? '#ff4d5e' : 'rgba(255,255,255,0.5)' }]} />
            <Text style={styles.liveText}>{liveLine}</Text>
          </View>
          <Text style={styles.raceTitle} accessibilityRole="header">
            What’s <Em style={{ fontSize: 33 }} color={t2}>{area.name}</Em> playing
          </Text>
          <Text style={styles.raceLede}>{lede}</Text>

          <View style={styles.raceList}>
            {!race && !raceFailed && [0, 1, 2].map((i) => <View key={i} style={[styles.entry, styles.ghost]} />)}
            {race && entries.map((e, i) => raceRow(
              e.id,
              <Art uri={e.artwork} style={styles.entryArt} />,
              e.artwork,
              <Text style={[styles.rankNum, i === 0 && { color: t2 }]}>{i + 1}</Text>,
              null,
              e.name,
              e.artistName,
              () => openScreen('Song', { songId: e.id }),
              () => playRaceEntry(e),
              `Play ${e.name}`,
            ))}
            {race && fillersLoading && Array.from({ length: need }, (_, i) => <View key={`fill-${i}`} style={[styles.entry, styles.ghost]} />)}
            {race && fillers.map(fillerRow)}
          </View>

          {race && (entries.length === 0 || openSpots > 0) && (
            <Text style={styles.raceNote}>
              {entries.length === 0
                ? 'Nobody has scored today yet. Your vote could put the first song on the board.'
                : `Only ${entries.length === 1 ? 'one song has' : 'two songs have'} points so far today. Your vote could put a new song on this list.`}
            </Text>
          )}
          {raceFailed && <Text style={styles.raceNote}>Today’s race couldn’t load. The full race is one tap away.</Text>}

          <View style={styles.cta}>
            {signedIn && votedToday ? (
              <View style={styles.voted} accessibilityRole="text">
                <View style={[styles.votedTick, { backgroundColor: t.primary }]}><CheckGlyph size={12} /></View>
                <Text style={styles.votedText}>You voted today · next race at midnight</Text>
              </View>
            ) : (
              <Pressable onPress={vote} style={({ pressed }) => [styles.voteBtn, { backgroundColor: t.primary, shadowColor: t.primary }, pressed && { transform: [{ scale: 0.98 }] }]} accessibilityRole="button">
                <VoteGlyph />
                <Text style={styles.voteText}>Vote in today’s race</Text>
              </Pressable>
            )}
            <Pressable onPress={() => openChart(placeKey, 'daily')} style={styles.more} accessibilityRole="button">
              <Text style={styles.moreText}>See the full race</Text>
              <ChevronGlyph color="rgba(255,255,255,0.85)" />
            </Pressable>
          </View>
        </View>

        {/* ── JUMP BACK IN ── */}
        {signedIn && library.length > 0 && (
          <View>
            <SectionHead>Jump back in</SectionHead>
            <View style={styles.jump}>
              {library.map((pl) => {
                const cover = playlistCover(pl);
                return (
                  <Pressable key={pl.id} onPress={() => openScreen('Playlist', { playlistId: pl.id })} style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.85 : 1 }]}>
                    <Wash uri={cover} opacity={0.7} veil={0.4} radius={6} />
                    {cover ? <Image source={{ uri: cover }} style={styles.tileCover} /> : <View style={[styles.tileCover, styles.center]}><NoteGlyph /></View>}
                    <Text style={styles.tileName} numberOfLines={2}>{pl.name || 'Playlist'}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {/* ── NEW FROM ARTISTS YOU FOLLOW ── */}
        {signedIn && following.length > 0 && (
          <View>
            <SectionHead>New from artists you follow</SectionHead>
            <Shelf>{following.map((s) => <HomeSongCard key={s.id} song={{ ...s, isNew: isNewToYou(s) }} onOpen={openSong} onPlay={play} onArtist={openArtist} onMenu={openMenu} />)}</Shelf>
          </View>
        )}

        {/* ── TOP SONGS THIS WEEK ── */}
        {weekTop.length > 0 && (
          <View>
            <SectionHead onSeeAll={() => openChart(placeKey, 'weekly')}>Top songs this week</SectionHead>
            <Shelf gap={16}>
              {topPages.map((page, pi) => (
                <View key={pi} style={{ width: pageW }}>
                  {page.map((s) => (
                    <View key={s.id} style={styles.topRow}>
                      <Pressable onPress={() => play(s)} accessibilityLabel={`Play ${s.title} by ${s.artist}`}>
                        <Art uri={s.artwork} style={styles.topArt} />
                        <View style={styles.topPlay}><PlayGlyph size={16} /></View>
                      </Pressable>
                      <Text style={styles.topRank}>{s.rank}</Text>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.topTitle} numberOfLines={1} onPress={() => openSong(s)} {...songMenuLongPress(s, openMenu)}>{s.title}</Text>
                        <Text style={styles.topArtist} numberOfLines={1} onPress={() => openArtist(s)}>{s.artist}</Text>
                      </View>
                      {hasSongMenu(s) && (
                        <Pressable onPress={() => openMenu(s)} hitSlop={10} accessibilityLabel={`More options for ${s.title}`}>
                          <KebabIcon color="rgba(255,255,255,0.7)" />
                        </Pressable>
                      )}
                    </View>
                  ))}
                </View>
              ))}
            </Shelf>
          </View>
        )}

        {/* ── NEW IN [AREA] ── */}
        {fresh.length > 0 && (
          <View>
            <SectionHead>New in <Em style={{ fontSize: 26 }} color={t2}>{area.name}</Em></SectionHead>
            <Shelf>{fresh.map((s) => <HomeSongCard key={s.id} song={s} onOpen={openSong} onPlay={play} onArtist={openArtist} onMenu={openMenu} />)}</Shelf>
          </View>
        )}

        {/* ── THE PLAYLIST SPOTLIGHT ── */}
        {spotlight && (() => {
          const pl = spotlight.playlist;
          const cover = playlistCover(pl);
          const community = pl.type === 'community';
          const count = pl.songCount || spotlight.tracks.length;
          const meta = [
            community ? 'Community playlist' : 'Playlist',
            pl.followerCount > 0 ? followersLine(pl.followerCount) : null,
            pl.creatorName && !community ? `by ${pl.creatorName}` : null,
            `${count} song${count === 1 ? '' : 's'}`,
          ].filter(Boolean).join(' · ');
          return (
            <View style={styles.spot}>
              <Wash uri={cover} opacity={0.85} veil={0.55} blur={50} radius={16} />
              <View style={styles.spotCover}>
                <Pressable onPress={() => openScreen('Playlist', { playlistId: pl.playlistId })} accessibilityLabel={`Open ${pl.name}`}>
                  <Art uri={cover} style={styles.spotImg} />
                </Pressable>
                <PlayDot onPress={() => playSpotlight(0)} size={52} label={`Play ${pl.name}`} style={styles.spotPlay} />
              </View>
              <Text style={styles.spotEyebrow}>{community ? `The ${area.name} community’s pick` : `Popular in ${area.name}`}</Text>
              <Text style={styles.spotName}>{pl.name}</Text>
              <Text style={styles.spotMeta}>{meta}</Text>
              <View style={styles.spotList}>
                {spotlight.tracks.slice(0, 5).map((tr, i) => (
                  <Pressable key={`${tr.id}-${i}`} onPress={() => playSpotlight(i)} style={styles.spotRow} accessibilityLabel={`Play ${tr.title} by ${tr.artist}`}>
                    <Text style={styles.spotNum}>{i + 1}</Text>
                    <Text style={styles.spotSong} numberOfLines={1}><Text style={{ fontWeight: '800', color: '#fff' }}>{tr.title}</Text> · {tr.artist}</Text>
                    {!!clock(tr.duration) && <Text style={styles.spotTime}>{clock(tr.duration)}</Text>}
                  </Pressable>
                ))}
              </View>
              <Pressable onPress={() => openScreen('Playlist', { playlistId: pl.playlistId })} style={styles.spotGo} accessibilityRole="button">
                <Text style={styles.spotGoText}>Go to playlist</Text>
              </Pressable>
            </View>
          );
        })()}

        {/* ── PLAYLISTS FROM [AREA] ── */}
        {otherLists.length > 0 && (
          <View>
            <SectionHead onSeeAll={() => openScreen('Discover', { type: 'playlist', jid: area.id })}>Playlists from <Em style={{ fontSize: 26 }} color={t2}>{area.name}</Em></SectionHead>
            <Shelf>
              {otherLists.map((p) => {
                const arts = (p.firstFourArtworks || []).map((a: string) => buildUrl(a)).filter(Boolean) as string[];
                const own = buildUrl(p.coverImageUrl);
                return (
                  <Pressable key={p.playlistId} onPress={() => openScreen('Playlist', { playlistId: p.playlistId })} style={styles.card}>
                    {own ? <Image source={{ uri: own }} style={styles.cardImg} />
                      : arts.length >= 2 ? (
                        <View style={[styles.cardImg, styles.mosaic]}>
                          {[0, 1, 2, 3].map((i) => (arts[i]
                            ? <Image key={i} source={{ uri: arts[i] }} style={styles.mosaicCell} />
                            : <View key={i} style={[styles.mosaicCell, { backgroundColor: mix(t.primary, '#07090f', 0.55) }]} />))}
                        </View>
                      ) : <Art uri={arts[0]} style={styles.cardImg} />}
                    <Text style={[styles.cardTitle, { marginTop: 8 }]} numberOfLines={1}>{p.name}</Text>
                    <Text style={styles.cardSub} numberOfLines={1}>{[p.creatorName, `${p.songCount} song${p.songCount === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</Text>
                  </Pressable>
                );
              })}
            </Shelf>
          </View>
        )}

        {/* ── CHARTS ── */}
        <SectionHead>Charts</SectionHead>
        <Shelf>
          {chartTiles(area, placeKey).map((c) => (
            <Pressable key={`${c.placeKey}-${c.period}`} onPress={() => openChart(c.placeKey, c.period)} style={({ pressed }) => [styles.chart, pressed && { transform: [{ scale: 0.98 }] }]}>
              <LinearGradient colors={[c.colour, '#07090f']} start={{ x: 0, y: 0 }} end={{ x: 1.1, y: 1.4 }} style={StyleSheet.absoluteFill} />
              <Text style={styles.chartPlace} numberOfLines={1}>{c.place}</Text>
              <Text style={styles.chartTitle}>Top songs{'\n'}{c.label}</Text>
            </Pressable>
          ))}
        </Shelf>

        {/* ── ARTISTS NEAR YOU ── */}
        {artists.length > 0 && (
          <View>
            <SectionHead>Artists near you</SectionHead>
            <Shelf gap={14}>
              {artists.map((a) => (
                <Pressable key={a.id} onPress={() => openScreen('Artist', { artistId: a.id })} style={styles.artist}>
                  <Art uri={a.artwork} style={styles.artistPhoto} letter={(a.name || '?').charAt(0).toUpperCase()} />
                  <Text style={styles.artistName} numberOfLines={1}>{a.name}</Text>
                </Pressable>
              ))}
            </Shelf>
          </View>
        )}

        {/* ── AD SPACE (none for Unis Plus) ── */}
        <View style={{ marginTop: 28 }}><AdSlot placement="feed" /></View>
      </ScrollView>

      {signedIn && <LastWonNotification />}
      {menuSong && (
        <SongMenu key={menuSong.key} song={menuSong.song} onClose={() => setMenuSong(null)} onPlayNow={play} isGuest={isGuest} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  content: { paddingHorizontal: 12, paddingTop: 12 },
  topFade: { position: 'absolute', top: 0, left: 0, right: 0, height: 420 },
  center: { alignItems: 'center', justifyContent: 'center' },

  race: { borderRadius: 14, padding: 16, paddingBottom: 14, overflow: 'hidden', backgroundColor: '#111624', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  live: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  liveText: { color: 'rgba(255,255,255,0.8)', fontSize: 11, fontWeight: '700', letterSpacing: 1.1, textTransform: 'uppercase' },
  raceTitle: { color: '#fff', fontSize: 28, lineHeight: 32, fontWeight: '800', letterSpacing: -0.6, marginTop: 6, marginBottom: 4 },
  raceLede: { color: 'rgba(255,255,255,0.78)', fontSize: 14, lineHeight: 20 },
  raceList: { gap: 8, marginTop: 14 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingLeft: 4, paddingRight: 10, borderRadius: 14, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' },
  ghost: { minHeight: 70, backgroundColor: 'rgba(255,255,255,0.06)' },
  entryRank: { width: 24, alignItems: 'center' },
  rankNum: { color: 'rgba(255,255,255,0.55)', fontSize: 28, fontWeight: '800', letterSpacing: -1, textAlign: 'center' },
  entryArt: { width: 54, height: 54, borderRadius: 6 },
  entryText: { flex: 1, minWidth: 0 },
  entryLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 2 },
  entryName: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  entrySub: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginTop: 2 },
  raceNote: { color: 'rgba(255,255,255,0.72)', fontSize: 13, lineHeight: 18, marginTop: 12 },
  cta: { marginTop: 14, gap: 10 },
  voteBtn: { height: 46, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  voteText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  voted: { height: 46, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, backgroundColor: 'rgba(255,255,255,0.08)' },
  votedTick: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  votedText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 36 },
  moreText: { color: 'rgba(255,255,255,0.85)', fontSize: 14, fontWeight: '700' },

  jump: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '48.8%', height: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 10, borderRadius: 6, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.07)' },
  tileCover: { width: 56, height: 56, backgroundColor: 'rgba(255,255,255,0.06)' },
  tileName: { flex: 1, color: '#fff', fontSize: 13, fontWeight: '700' },

  card: { width: 148 },
  cardArt: { width: 148, height: 148, borderRadius: 10, overflow: 'hidden' },
  cardImg: { width: 148, height: 148, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.06)' },
  cardPlay: { position: 'absolute', right: 8, bottom: 8 },
  newTag: { position: 'absolute', left: 8, top: 8, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: '#fff' },
  newTagText: { color: '#07090f', fontSize: 10.5, fontWeight: '800', letterSpacing: 0.4 },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  cardTitle: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '700' },
  cardSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 2 },
  mosaic: { flexDirection: 'row', flexWrap: 'wrap', overflow: 'hidden' },
  mosaicCell: { width: 74, height: 74 },

  topRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: '#1b2130' },
  topArt: { width: 48, height: 48, borderRadius: 6 },
  topPlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 6 },
  topRank: { width: 20, color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '800', textAlign: 'center' },
  topTitle: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  topArtist: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 2 },

  spot: { marginTop: 32, padding: 18, borderRadius: 16, overflow: 'hidden', backgroundColor: '#111624', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' },
  spotCover: { alignSelf: 'flex-start' },
  spotImg: { width: 180, height: 180, borderRadius: 12 },
  spotPlay: { position: 'absolute', right: -10, bottom: -10 },
  spotEyebrow: { color: 'rgba(255,255,255,0.75)', fontSize: 11.5, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', marginTop: 22 },
  spotName: { color: '#fff', fontSize: 26, fontWeight: '800', letterSpacing: -0.5, marginTop: 4 },
  spotMeta: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginTop: 4 },
  spotList: { marginTop: 12 },
  spotRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.12)' },
  spotNum: { width: 18, color: 'rgba(255,255,255,0.55)', fontSize: 13, fontWeight: '700', textAlign: 'center' },
  spotSong: { flex: 1, color: 'rgba(255,255,255,0.72)', fontSize: 14 },
  spotTime: { color: 'rgba(255,255,255,0.5)', fontSize: 12.5, fontVariant: ['tabular-nums'] },
  spotGo: { alignSelf: 'flex-start', marginTop: 14, height: 40, paddingHorizontal: 18, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  spotGoText: { color: '#07090f', fontSize: 14, fontWeight: '700' },

  chart: { width: 148, height: 148, padding: 14, borderRadius: 12, overflow: 'hidden', justifyContent: 'space-between' },
  chartPlace: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '700' },
  chartTitle: { color: '#fff', fontSize: 19, lineHeight: 22, fontWeight: '800', letterSpacing: -0.3 },

  artist: { width: 104, alignItems: 'center' },
  artistPhoto: { width: 104, height: 104, borderRadius: 52 },
  artistName: { color: '#fff', fontSize: 13.5, fontWeight: '700', marginTop: 8, textAlign: 'center' },
});
