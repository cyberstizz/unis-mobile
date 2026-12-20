// src/screens/VoteAwardsScreen.tsx
// ─────────────────────────────────────────────────────────────
// The Vote tab: "The Bill" — mobile port of web src/voteawards.jsx
// (Master Craftsmanship, Dec 18 2026).
//
//   • Your ballot is six tickets, one per period. Each has two stubs, artist
//     and song, for the genre on screen: an open stub is empty, a used one
//     shows your pick's face (GET /v1/vote/ballot). One vote per artist or
//     song, per genre, per period. Tapping a ticket opens its race.
//   • The bill: the top three are posters made of their own art. On a phone
//     the leader runs full width and #2 and #3 share the row under it, each
//     as wide as its share of the two's points (posterShares, with a floor).
//   • Everyone else gets a row in their own cover's colours
//     (useArtworkPalette). No cover: the user's theme colour, never grey.
//   • "3 votes from #1" turns the points gap into votes at this race's real
//     vote weight (INTERVAL_WEIGHTS).
//   • One tap rule: a picture or name opens the page, ▶ plays (and pauses)
//     it, ⋮ / long-press opens the song menu.
//   • Route params (type, genre, period, place) pick the race, so other
//     screens can open a given race.
//   • Vote opens the vote sheet (VotingWizard): one sheet, hold to vote.
// ─────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import axiosInstance from '../services/axiosInstance';
import { useFeedback } from '../context/FeedbackContext';
import RankMove from '../components/RankMove';
import VotingWizard from '../components/VotingWizard';
import SongMenu, { KebabIcon, hasSongMenu, songMenuLongPress } from '../components/SongMenu';
import useArtworkPalette from '../hooks/useArtworkPalette';
import useScrollToTop from '../hooks/useScrollToTop';
import { INTERVAL_WEIGHTS } from '../data/helpFigures';
import { GENRE_IDS, JURISDICTION_IDS, JURISDICTION_NAMES, CANONICAL_GENRES } from '../utils/IdMappings';
import { fetchStandings, describeBoard, playEntry, formatCount, type Board, type BoardEntry } from '../utils/standings';
import { PERIODS, periodOf, normalizeBallot, reopensLabel, formatLeft, periodClosesAt, type Ballot } from '../utils/ballot';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import { Eq } from '../components/feed/FeedSections';
import { SERIF } from '../components/ui/kit';

const NOMINEE_PAGE = 48;
const POSTERS = 3;
const FIRST = 8;

const PLACES = [
  { key: 'uptown-harlem', label: 'Uptown Harlem' },
  { key: 'downtown-harlem', label: 'Downtown Harlem' },
  { key: 'harlem', label: 'Harlem' },
];
const placeLabel = (key: string) => (PLACES.find((p) => p.key === key) || PLACES[2]).label;
const TYPES = [{ key: 'artist', label: 'Artist' }, { key: 'song', label: 'Song' }] as const;
type VoteType = 'artist' | 'song';

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const plural = (n: number, one: string) => `${formatCount(n)} ${one}${n === 1 ? '' : 's'}`;
const weightOf = (period: string) => (INTERVAL_WEIGHTS as any[]).find((i) => i.key === period)?.weight || 10;
const initialsOf = (name: string) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('') || '?';

/** Poster widths: each one's share of the points, with a floor so it stays readable. */
const posterShares = (points: number[]) => {
  const n = points.length;
  const sum = points.reduce((a, b) => a + b, 0);
  if (n < 2 || !sum) return points.map(() => 1);
  const floor = n === 2 ? 0.34 : 0.22;
  const raw = points.map((p) => Math.max(floor, p / sum));
  const total = raw.reduce((a, b) => a + b, 0);
  return raw.map((r) => r / total);
};

const whereItCounts = (home: string | null, place: string, type: string) => {
  if (!home) return null;
  const homeName = placeLabel(home);
  if (place === home) return home === 'harlem' ? 'Your vote counts in Harlem.' : `Your vote counts in ${homeName} and in Harlem.`;
  if (place === 'harlem') return `Your vote counts in Harlem, and in ${homeName} too when the ${type} is from there.`;
  return `You’re looking at ${placeLabel(place)}. You live in ${homeName}, so a vote here counts in Harlem’s race only.`;
};

const CheckIcon: React.FC<{ size?: number; color?: string }> = ({ size = 18, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none"><Path d="M5 12.5l4.5 4.5L19 7.5" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" /></Svg>
);
const PlayPause: React.FC<{ pausing: boolean; size?: number; color?: string }> = ({ pausing, size = 18, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={pausing ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5.5v13l11-6.5z'} fill={color} /></Svg>
);

/** The nominee's picture; their initials on the theme colour when there's none (or it fails). */
const NomArt: React.FC<{ entry: BoardEntry; style: any; textSize?: number }> = ({ entry, style, textSize = 22 }) => {
  const t = useUnisTheme();
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [entry.artwork]);
  if (!entry.artwork || failed) {
    return <View style={[style, styles.initials, { backgroundColor: mix(t.primary, '#07090f', 0.35) }]}><Text style={[styles.initialsText, { fontSize: textSize }]}>{initialsOf(entry.name)}</Text></View>;
  }
  return <Image source={{ uri: entry.artwork }} style={style} onError={() => setFailed(true)} />;
};

/** Time left, on its own timer so the screen doesn't re-render with it. */
const Clock: React.FC<{ closesAt: number }> = ({ closesAt }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(id); }, []);
  return (
    <View style={styles.clock}>
      <Text style={styles.clockLabel}>Closes in</Text>
      <Text style={styles.clockValue}>{formatLeft(closesAt - now)}</Text>
    </View>
  );
};

const Stub: React.FC<{ type: string; vote: any }> = ({ type, vote }) => {
  const t = useUnisTheme();
  const [failed, setFailed] = useState(false);
  return (
    <View style={styles.stub}>
      <View style={[styles.stubSlot, type === 'song' ? { borderRadius: 4 } : { borderRadius: 9 }, vote && { backgroundColor: t.primary, borderStyle: 'solid', borderColor: t.primary }]}>
        {vote && (vote.nomineeArtwork && !failed
          ? <Image source={{ uri: vote.nomineeArtwork }} style={StyleSheet.absoluteFill} onError={() => setFailed(true)} />
          : <CheckIcon size={11} />)}
      </View>
      <Text style={[styles.stubText, vote && { color: '#fff' }]}>{vote ? 'Voted' : cap(type)}</Text>
    </View>
  );
};

interface NomProps {
  entry: BoardEntry;
  look: 'poster' | 'row';
  lead?: boolean;
  rank: number | null;
  line: string;
  sub: string;
  won: string;
  mine: boolean;
  canVote: boolean;
  isNow: boolean;
  isPlaying: boolean;
  menuSong: any;
  height?: number;
  onOpen: (e: BoardEntry) => void;
  onPlay: (e: BoardEntry) => void;
  onVote: (e: BoardEntry) => void;
  onMenu: (song: any) => void;
}

const Nominee: React.FC<NomProps> = ({ entry, look, lead = false, rank, line, sub, won, mine, canVote, isNow, isPlaying, menuSong, height = 0, onOpen, onPlay, onVote, onMenu }) => {
  const t = useUnisTheme();
  const palette = useArtworkPalette(entry.artwork || null);
  const glow = palette.ready ? palette.glow : t.primary;
  const deep = palette.ready ? palette.deep : mix(t.primary, '#07090f', 0.72);
  const accent = mix(glow, '#ffffff', 0.4);
  const pausing = isNow && isPlaying;
  const playLabel = entry.type === 'artist' ? `${entry.name}’s featured song` : entry.name;
  const longPress = menuSong ? songMenuLongPress(menuSong, onMenu) : {};

  const tags = (won || mine) ? (
    <View style={styles.tags}>
      {!!won && <View style={[styles.tag, { backgroundColor: rgba('#f5c451', 0.25) }]}><Text style={styles.tagText}>{won}</Text></View>}
      {mine && <View style={[styles.tag, { backgroundColor: rgba(glow, 0.4) }]}><CheckIcon size={12} /><Text style={styles.tagText}>Your vote</Text></View>}
    </View>
  ) : null;

  if (look === 'poster') {
    return (
      <View style={[styles.poster, { height, borderColor: isNow || mine ? accent : 'rgba(255,255,255,0.08)' }]}>
        <Pressable onPress={() => onOpen(entry)} {...longPress} style={StyleSheet.absoluteFill} accessibilityLabel={`Open ${entry.name}`}>
          <NomArt entry={entry} style={StyleSheet.absoluteFill} textSize={lead ? 54 : 32} />
          <LinearGradient colors={['transparent', rgba(deep, 0.55), rgba(deep, 0.96)]} locations={[0.25, 0.6, 1]} style={StyleSheet.absoluteFill} />
        </Pressable>
        {rank != null && <Text style={[styles.posterRank, lead && { fontSize: 64, lineHeight: 64 }]}>{rank}</Text>}
        <View style={styles.posterTopRight}>
          <Pressable onPress={() => onPlay(entry)} style={styles.posterPlay} accessibilityLabel={`${pausing ? 'Pause' : 'Play'} ${playLabel}`}>
            <PlayPause pausing={pausing} size={lead ? 20 : 16} />
          </Pressable>
          {menuSong && (
            <Pressable onPress={() => onMenu(menuSong)} style={styles.posterPlay} accessibilityLabel={`More options for ${entry.name}`}>
              <KebabIcon size={16} />
            </Pressable>
          )}
        </View>
        <View style={styles.posterBody} pointerEvents="box-none">
          {tags}
          <View style={styles.titleRow}>
            <Text style={[styles.posterName, lead ? { fontSize: 32, lineHeight: 35 } : { fontSize: 17, lineHeight: 20 }]} numberOfLines={2} onPress={() => onOpen(entry)}>{entry.name}</Text>
            {isNow && <Eq on={isPlaying} />}
          </View>
          {!!sub && <Text style={styles.posterSub} numberOfLines={1}>{sub}</Text>}
          <View style={styles.ptsRow}>
            {entry.points > 0 && <Text style={styles.pts}><Text style={styles.ptsB}>{formatCount(entry.points)}</Text> pts</Text>}
            {entry.points > 0 && (entry.isNew || !!entry.movement) && <RankMove movement={entry.movement} isNew={entry.isNew} />}
          </View>
          {!!line && <Text style={[styles.line, { color: accent }]} numberOfLines={lead ? 1 : 2}>{line}</Text>}
          {canVote && (
            <Pressable onPress={() => onVote(entry)} style={[styles.posterVote, { backgroundColor: lead ? '#fff' : rgba('#ffffff', 0.16) }]} accessibilityLabel={`Vote for ${entry.name}`}>
              <CheckIcon size={16} color={lead ? '#07090f' : '#fff'} />
              <Text style={[styles.posterVoteText, lead && { color: '#07090f' }]} numberOfLines={1}>Vote{lead ? ` for ${entry.name}` : ''}</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.row, { borderColor: isNow || mine ? accent : 'transparent' }]}>
      <LinearGradient colors={[rgba(glow, palette.ready ? 0.28 : 0.16), 'rgba(255,255,255,0.03)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <Text style={styles.rowRank}>{rank ?? '–'}</Text>
      <Pressable onPress={() => onOpen(entry)} {...longPress} accessibilityLabel={`Open ${entry.name}`}>
        <NomArt entry={entry} style={[styles.rowArt, entry.type === 'artist' && { borderRadius: 26 }]} textSize={16} />
      </Pressable>
      <Pressable onPress={() => onPlay(entry)} style={styles.rowPlay} accessibilityLabel={`${pausing ? 'Pause' : 'Play'} ${playLabel}`}>
        <PlayPause pausing={pausing} size={13} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        {tags}
        <View style={styles.titleRow}>
          <Text style={styles.rowName} numberOfLines={1} onPress={() => onOpen(entry)}>{entry.name}</Text>
          {isNow && <Eq on={isPlaying} />}
          {entry.points > 0 && (entry.isNew || !!entry.movement) && <RankMove movement={entry.movement} isNew={entry.isNew} />}
        </View>
        {!!sub && <Text style={styles.rowSub} numberOfLines={1}>{sub}</Text>}
        <Text style={styles.rowPts} numberOfLines={1}>
          {entry.points > 0 ? <Text style={styles.ptsB}>{formatCount(entry.points)}</Text> : null}
          {entry.points > 0 ? ' pts' : ''}{entry.points > 0 && line ? ' · ' : ''}{line}
        </Text>
      </View>
      {menuSong && (
        <Pressable onPress={() => onMenu(menuSong)} hitSlop={6} style={styles.rowMenu} accessibilityLabel={`More options for ${entry.name}`}><KebabIcon color="rgba(255,255,255,0.75)" /></Pressable>
      )}
      {canVote && (
        <Pressable onPress={() => onVote(entry)} style={[styles.rowVote, { backgroundColor: t.primary }]} accessibilityLabel={`Vote for ${entry.name}`}>
          <Text style={styles.rowVoteText}>Vote</Text>
        </Pressable>
      )}
    </View>
  );
};

export default function VoteAwardsScreen() {
  const route = useRoute<any>();
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const lift = useBottomBarLift();
  const feedback = useFeedback();
  const { requestPlay, currentMedia, isPlaying, togglePlayPause } = usePlayer();
  const { user, isGuest } = useAuth();
  const signedIn = !!user && !isGuest;
  const userId = signedIn ? ((user as any).userId || (user as any).id || null) : null;
  const scrollRef = useScrollToTop('Vote');

  // ── The race on screen: route params, else the voter's own area and genre ──
  const voterHome = JURISDICTION_NAMES[(user as any)?.jurisdiction?.jurisdictionId] || null;
  const ownGenre = String((user as any)?.genre?.name || '').toLowerCase();
  const pick = (v: any, allowed: string[], fallback: string) => (allowed.includes(v) ? v : fallback);
  const initial = () => ({
    place: pick(route.params?.place, PLACES.map((p) => p.key), voterHome || 'harlem'),
    genre: pick(route.params?.genre, [...CANONICAL_GENRES], (CANONICAL_GENRES as readonly string[]).includes(ownGenre) ? ownGenre : 'rap'),
    type: pick(route.params?.type, TYPES.map((x) => x.key), 'artist') as VoteType,
    period: pick(route.params?.period, PERIODS.map((p) => p.key), 'daily'),
    all: false,
  });
  const [race, setRace] = useState(initial);
  const { place, genre, type, period, all: showAll } = race;
  useEffect(() => {
    if (route.params && (route.params.place || route.params.genre || route.params.type || route.params.period)) setRace(initial());
  }, [route.params?.place, route.params?.genre, route.params?.type, route.params?.period]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = useCallback((patch: Partial<typeof race>) => setRace((prev) => ({ ...prev, all: false, ...patch })), []);

  const [placeMenu, setPlaceMenu] = useState(false);
  const [board, setBoard] = useState<Board | null>(null);
  const [nominees, setNominees] = useState<BoardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [ballot, setBallot] = useState<Ballot | null>(null);
  const [ballotState, setBallotState] = useState<'idle' | 'ready' | 'error'>('idle');
  const [selectedNominee, setSelectedNominee] = useState<any>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [songMenu, setSongMenu] = useState<{ song: any; key: number } | null>(null);

  const raceRef = useRef(0);
  const loadBoard = useCallback(async ({ quiet = false } = {}) => {
    raceRef.current += 1;
    const mine = raceRef.current;
    setLoadingMore(false);
    if (!quiet) { setLoading(true); setBoard(null); setNominees([]); }
    setError('');
    try {
      const b = await fetchStandings({ type, jurisdictionId: JURISDICTION_IDS[place], genre, period, limit: NOMINEE_PAGE, offset: 0 });
      if (mine !== raceRef.current) return;
      setBoard(b);
      setNominees(b.entries || []);
    } catch (err) {
      if (mine !== raceRef.current) return;
      console.error('[Vote] standings failed:', { type, place, genre, period, err });
      if (!quiet) setError('We couldn’t load this race.');
    } finally {
      if (mine === raceRef.current) setLoading(false);
    }
  }, [type, place, genre, period]);

  useEffect(() => { loadBoard(); return () => { raceRef.current += 1; }; }, [loadBoard]);

  const loadBallot = useCallback(async () => {
    if (!signedIn) { setBallot(null); setBallotState('idle'); return; }
    try {
      const res = await axiosInstance.get('/v1/vote/ballot');
      setBallot(normalizeBallot(res.data));
      setBallotState('ready');
    } catch (err: any) {
      console.error('[Vote] ballot failed (open/voted marks hidden):', err?.response?.status, err?.message);
      setBallot(null);
      setBallotState('error');
    }
  }, [signedIn]);
  useEffect(() => { loadBallot(); }, [loadBallot]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadBoard({ quiet: true }), loadBallot()]);
    setRefreshing(false);
  };

  const loadMore = async () => {
    if (!board || loadingMore) return;
    const mine = raceRef.current;
    setLoadingMore(true);
    try {
      const b = await fetchStandings({ type, jurisdictionId: JURISDICTION_IDS[place], genre, period, limit: NOMINEE_PAGE, offset: nominees.length });
      if (mine !== raceRef.current) return;
      setNominees((prev) => {
        const seen = new Set(prev.map((n) => n.id));
        return [...prev, ...(b.entries || []).filter((e) => !seen.has(e.id))];
      });
      setBoard((prev) => (prev ? { ...prev, total: b.total } : prev));
    } catch (err) {
      console.error('[Vote] more nominees failed:', err);
      if (mine === raceRef.current) feedback.error('Couldn’t load more. Try again.');
    } finally {
      if (mine === raceRef.current) setLoadingMore(false);
    }
  };

  // Keep the open ticket in view.
  const ticketsRef = useRef<ScrollView>(null);
  const ticketX = useRef<Record<string, number>>({});
  useEffect(() => {
    const x = ticketX.current[period];
    if (x != null) ticketsRef.current?.scrollTo({ x: Math.max(0, x - (width - 140) / 2), animated: true });
  }, [period, width]);

  // ── The ballot ───────────────────────────────────────────
  const genreId = GENRE_IDS[genre];
  const voteIn = (periodKey: string, tp: string) => (ballot?.[periodKey]?.votes || [])
    .find((v: any) => v.targetType === tp && (!v.genreId || v.genreId === genreId)) || null;
  const ballotKnown = ballotState !== 'error' && (ballotState === 'ready' || !signedIn);
  const myVote: any = voteIn(period, type);
  const otherType: VoteType = type === 'artist' ? 'song' : 'artist';
  const otherOpen = !!myVote && !voteIn(period, otherType);

  // ── The race ─────────────────────────────────────────────
  const p = periodOf(period);
  const placeName = placeLabel(place);
  const genreLabel = cap(genre);
  const live = (board?.state || 'LIVE') === 'LIVE';
  const status = board && !live ? describeBoard(board) : null;
  const serverClose = live && board?.closesAt ? Date.parse(board.closesAt) : NaN;
  const closesAt = Number.isFinite(serverClose) ? serverClose : periodClosesAt(period);
  const total = Math.max(board?.total || 0, nominees.length);
  const bill = nominees.slice(0, POSTERS);
  const cards = nominees.slice(POSTERS, FIRST);
  const rows = showAll ? nominees.slice(FIRST) : [];
  const canSeeAll = !showAll && total > FIRST;
  const canLoadMore = showAll && nominees.length < total;
  const emptyRace = !loading && !error && nominees.length === 0;
  const counts = whereItCounts(voterHome, place, type);
  const away = !!voterHome && place !== voterHome && place !== 'harlem';

  const leadPalette = useArtworkPalette(nominees[0]?.artwork || null);
  const stageGlow = leadPalette.ready ? leadPalette.glow : t.primary;
  const stageDeep = leadPalette.ready ? leadPalette.deep : mix(t.primary, '#07090f', 0.78);

  const weight = weightOf(period);
  const lineFor = (e: BoardEntry, i: number) => {
    if (!live) return '';
    if (!(e.points > 0)) return i === 0 ? 'The first vote takes the lead' : `One vote puts ${type === 'song' ? 'it' : 'them'} on the board`;
    if (i === 0) {
      const next = nominees[1];
      if (!next) return '';
      return e.points > next.points ? `Leads by ${formatCount(e.points - next.points)}` : 'Tied for #1';
    }
    const gap = nominees[i - 1].points - e.points;
    return gap > 0 ? `${plural(Math.floor(gap / weight) + 1, 'vote')} from #${i}` : `Tied with #${i}`;
  };

  // ── Actions ──────────────────────────────────────────────
  const openPage = useCallback((e: BoardEntry) => openScreen(e.type === 'artist' ? 'Artist' : 'Song', e.type === 'artist' ? { artistId: e.id } : { songId: e.id }), []);
  const nowSong = (currentMedia as any)?.songId || currentMedia?.id || null;
  const isNowOf = (e: BoardEntry) => (e.type === 'artist' ? !!(currentMedia as any)?.artistId && (currentMedia as any).artistId === e.id : !!nowSong && nowSong === e.id);
  const play = async (e: BoardEntry) => {
    if (isNowOf(e) && togglePlayPause) { togglePlayPause(); return; }
    const played = await playEntry(e, requestPlay as any, 'voteawards');
    if (!played) feedback.info(e.type === 'artist' ? `${e.name} hasn’t picked a song to feature yet` : 'This song can’t play right now');
  };
  const openSongMenu = useCallback((song: any) => setSongMenu({ song, key: Date.now() }), []);
  const vote = (e: BoardEntry) => {
    setSelectedNominee({
      id: e.id, name: e.name, type: e.type, genreKey: genre,
      artist: e.type === 'song' ? (e.artistName || 'Unknown artist') : undefined,
      artistName: e.artistName || undefined, artistId: e.artistId,
      imageUrl: e.artwork || undefined, artwork: e.artwork || undefined, fileUrl: e.fileUrl,
      rank: e.points > 0 ? e.rank : null, points: e.points,
      jurisdiction: e.homeJurisdictionName || '', jurisdictionId: e.homeJurisdictionId || null,
    });
    setShowWizard(true);
  };
  const onVoted = async () => {
    setShowWizard(false);
    setSelectedNominee(null);
    await Promise.all([loadBoard({ quiet: true }), loadBallot()]);
  };
  const wizardFilters = useMemo(() => ({ selectedGenre: genre, selectedType: type, selectedInterval: period, selectedJurisdiction: place, fromBallot: true }), [genre, type, period, place]);

  const renderNominee = (e: BoardEntry, i: number, look: 'poster' | 'row', height?: number) => {
    const song = e.type === 'song' ? {
      id: e.id, songId: e.id, type: 'song', title: e.name, artist: e.artistName, artistId: e.artistId,
      artwork: e.artwork, artworkUrl: e.artwork, url: e.fileUrl || null, fileUrl: e.fileUrl || null,
    } : null;
    const home = place === 'harlem' && e.homeJurisdictionName !== 'Harlem' ? e.homeJurisdictionName : '';
    return (
      <Nominee
        key={e.id}
        entry={e}
        look={look}
        lead={look === 'poster' && i === 0}
        height={height}
        rank={e.points > 0 ? e.rank : null}
        line={lineFor(e, i)}
        sub={e.type === 'song' ? (e.artistName || 'Unknown artist') : home}
        won={e.winner && board?.state === 'PREVIOUS_FINAL' ? `Won ${period === 'daily' ? 'yesterday' : 'last time'}` : ''}
        mine={!!myVote && String(myVote.targetId) === String(e.id)}
        canVote={!myVote}
        isNow={isNowOf(e)}
        isPlaying={!!isPlaying}
        menuSong={hasSongMenu(song) ? song : null}
        onOpen={openPage}
        onPlay={play}
        onVote={vote}
        onMenu={openSongMenu}
      />
    );
  };

  const pad = 16;
  const inner = width - pad * 2;
  const pair = bill.slice(1);
  const pairShares = posterShares(pair.map((e) => e.points));
  const gap = 10;

  const seg = (items: { key: string; label: string }[], on: string, onPick: (k: string) => void, label: string) => (
    <View style={styles.seg} accessibilityLabel={label}>
      {items.map((it) => (
        <Pressable key={it.key} onPress={() => onPick(it.key)} style={[styles.segBtn, on === it.key && styles.segOn]} accessibilityRole="button" accessibilityState={{ selected: on === it.key }}>
          <Text style={[styles.segText, on === it.key && { color: '#07090f' }]}>{it.label}</Text>
        </Pressable>
      ))}
    </View>
  );

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef as any}
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: lift + 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#fff" />}
      >
        {/* Header */}
        <View style={{ paddingHorizontal: pad }}>
          <Text style={styles.h1}>
            Vote{' '}
            <Text onPress={() => setPlaceMenu(true)} style={styles.placeBtn} accessibilityRole="button" accessibilityLabel={`Neighborhood: ${placeName}. Change`}>
              in {placeName} ▾
            </Text>
          </Text>
          <View style={styles.controls}>
            {seg(TYPES.map((x) => ({ key: x.key, label: x.label })), type, (k) => change({ type: k as VoteType }), 'Artist or song')}
            {seg(CANONICAL_GENRES.map((g) => ({ key: g, label: cap(g) })), genre, (k) => change({ genre: k }), 'Genre')}
          </View>
        </View>

        {/* Your ballot */}
        <ScrollView ref={ticketsRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: pad, gap: 10 }} style={{ marginTop: 14 }} accessibilityLabel="Your ballot">
          {PERIODS.map((pp) => {
            const on = pp.key === period;
            return (
              <Pressable
                key={pp.key}
                onLayout={(ev) => { ticketX.current[pp.key] = ev.nativeEvent.layout.x; }}
                onPress={() => change({ period: pp.key })}
                style={[styles.ticket, on && { borderColor: mix(t.primary, '#ffffff', 0.35), backgroundColor: rgba(t.primary, 0.3) }]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <View style={styles.ticketHead}>
                  <Text style={styles.ticketChip}>{pp.chip}</Text>
                  <Text style={styles.ticketGenre}>{genreLabel}</Text>
                </View>
                <View style={styles.ticketStubs}>
                  {ballotKnown
                    ? TYPES.map((x) => <Stub key={x.key} type={x.key} vote={voteIn(pp.key, x.key)} />)
                    : <Text style={styles.stubText}>Artist and song</Text>}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* The race */}
        <View style={[styles.stage, { marginHorizontal: pad }]}>
          <LinearGradient colors={[rgba(stageGlow, 0.45), rgba(stageDeep, 0.9), '#07090f']} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
          <View style={styles.raceHead}>
            <Text style={styles.raceTitle}>{genreLabel} {cap(type)} <Text style={styles.raceEm}>of the {p.race}</Text></Text>
            <Clock closesAt={closesAt} />
          </View>
          {away && !myVote && !!counts && <Text style={styles.note}>{counts}</Text>}
          {status && !emptyRace && <Text style={styles.note}>{status.title}. {status.detail}</Text>}
          {myVote && (
            <View style={styles.voted}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <CheckIcon />
                <Text style={styles.votedText}>
                  Your {type} vote for {p.noun} went to <Text style={styles.strong}>{myVote.nomineeName || 'your pick'}</Text>. The next one opens {reopensLabel(period, ballot?.[period]?.periodEnd)}.
                </Text>
              </View>
              {otherOpen && (
                <Pressable onPress={() => change({ type: otherType })} style={[styles.btn, { backgroundColor: t.primary, marginTop: 10 }]}>
                  <Text style={styles.btnText}>Vote in {p.possessive} {cap(otherType)} race</Text>
                </Pressable>
              )}
            </View>
          )}

          {loading && (
            <View accessibilityLabel="Loading the race">
              <View style={[styles.sk, { height: inner * 1.05 }]} />
              <View style={{ flexDirection: 'row', gap, marginTop: gap }}>
                <View style={[styles.sk, { flex: 0.58, height: 230 }]} />
                <View style={[styles.sk, { flex: 0.42, height: 230 }]} />
              </View>
            </View>
          )}

          {!!error && !loading && (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>{error}</Text>
              <Text style={styles.emptyBody}>Check your connection and try again.</Text>
              <Pressable onPress={() => loadBoard()} style={[styles.btn, { backgroundColor: t.primary }]}><Text style={styles.btnText}>Try again</Text></Pressable>
            </View>
          )}

          {emptyRace && (
            <View style={styles.empty}>
              <View style={[styles.emptyPoster, { backgroundColor: rgba(t.primary, 0.35) }]}><Text style={styles.emptyQ}>?</Text></View>
              <Text style={styles.emptyTitle}>No {genre} {type}s in {placeName} yet</Text>
              <Text style={styles.emptyBody}>Know one? Send them your invite code. Their first song puts them in the race.</Text>
              {place !== 'harlem' && (
                <Pressable onPress={() => change({ place: 'harlem' })} style={[styles.btn, { backgroundColor: t.primary }]}><Text style={styles.btnText}>See Harlem’s {genre} race</Text></Pressable>
              )}
            </View>
          )}

          {!loading && !error && bill.length > 0 && (
            <View style={{ gap }}>
              {renderNominee(bill[0], 0, 'poster', Math.round((inner - 24) * 1.05))}
              {pair.length > 0 && (
                <View style={{ flexDirection: 'row', gap }}>
                  {pair.map((e, i) => (
                    <View key={e.id} style={{ flex: pairShares[i] }}>{renderNominee(e, i + 1, 'poster', 250)}</View>
                  ))}
                </View>
              )}
            </View>
          )}
        </View>

        {!loading && !error && cards.length > 0 && (
          <View style={[styles.list, { paddingHorizontal: pad }]} accessibilityLabel="Next in the race">
            {cards.map((e, i) => renderNominee(e, POSTERS + i, 'row'))}
          </View>
        )}
        {!loading && !error && rows.length > 0 && (
          <View style={[styles.list, { paddingHorizontal: pad }]} accessibilityLabel="Everyone else in the race">
            {rows.map((e, i) => renderNominee(e, FIRST + i, 'row'))}
          </View>
        )}
        {canSeeAll && !loading && !error && (
          <Pressable onPress={() => change({ all: true })} style={[styles.more, { marginHorizontal: pad }]}><Text style={styles.btnText}>See all {formatCount(total)} in the race</Text></Pressable>
        )}
        {canLoadMore && !loading && !error && (
          <Pressable onPress={loadMore} disabled={loadingMore} style={[styles.more, { marginHorizontal: pad }]}>
            <Text style={styles.btnText}>{loadingMore ? 'Loading…' : `Show ${Math.min(NOMINEE_PAGE, total - nominees.length)} more`}</Text>
          </Pressable>
        )}

        <Text style={[styles.foot, { paddingHorizontal: pad }]}>
          {!away && counts ? `${counts} ` : ''}
          <Text style={styles.footLink} onPress={() => openScreen('Help', { section: 'voting' })}>How voting works</Text>
        </Text>
      </ScrollView>

      {/* Neighborhood picker */}
      <Modal visible={placeMenu} transparent animationType="fade" onRequestClose={() => setPlaceMenu(false)}>
        <Pressable style={styles.menuOverlay} onPress={() => setPlaceMenu(false)}>
          <View style={[styles.menu, { marginTop: insets.top + 60 }]}>
            {PLACES.map((pl) => (
              <Pressable key={pl.key} onPress={() => { change({ place: pl.key }); setPlaceMenu(false); }} style={[styles.menuItem, pl.key === place && { backgroundColor: rgba(t.primary, 0.3) }]} accessibilityRole="button" accessibilityState={{ selected: pl.key === place }}>
                <Text style={styles.menuText}>{pl.label}</Text>
                {pl.key === place && <CheckIcon />}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>

      <VotingWizard
        visible={showWizard}
        onClose={() => { setShowWizard(false); setSelectedNominee(null); }}
        onVoteSuccess={onVoted}
        nominee={selectedNominee}
        userId={userId}
        filters={wizardFilters as any}
      />
      {songMenu && (
        <SongMenu key={songMenu.key} song={songMenu.song} onClose={() => setSongMenu(null)} onPlayNow={(s: any) => requestPlay?.({ ...s, source: 'voteawards' })} isGuest={!signedIn} showArtist />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  h1: { color: '#fff', fontSize: 34, fontWeight: '800', letterSpacing: -0.8 },
  placeBtn: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400', color: 'rgba(255,255,255,0.9)', textDecorationLine: 'underline' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  seg: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  segBtn: { paddingHorizontal: 14, height: 32, borderRadius: 999, justifyContent: 'center' },
  segOn: { backgroundColor: '#fff' },
  segText: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, fontWeight: '700' },
  ticket: { width: 132, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.04)', gap: 10 },
  ticketHead: { gap: 1 },
  ticketChip: { color: '#fff', fontSize: 15, fontWeight: '800' },
  ticketGenre: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontFamily: SERIF, fontStyle: 'italic' },
  ticketStubs: { flexDirection: 'row', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.2)', borderStyle: 'dashed', paddingTop: 8 },
  stub: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  stubSlot: { width: 18, height: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  stubText: { color: 'rgba(255,255,255,0.6)', fontSize: 11.5, fontWeight: '700' },
  stage: { marginTop: 16, padding: 12, borderRadius: 24, overflow: 'hidden', gap: 10 },
  raceHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, paddingHorizontal: 4, paddingTop: 4 },
  raceTitle: { flex: 1, color: '#fff', fontSize: 22, fontWeight: '800' },
  raceEm: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  clock: { alignItems: 'flex-end' },
  clockLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 },
  clockValue: { color: '#fff', fontSize: 15, fontWeight: '800' },
  note: { color: 'rgba(255,255,255,0.75)', fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
  voted: { padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)' },
  votedText: { flex: 1, color: 'rgba(255,255,255,0.85)', fontSize: 13.5, lineHeight: 19 },
  strong: { color: '#fff', fontWeight: '800' },
  btn: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  sk: { borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.07)' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 12 },
  emptyPoster: { width: 90, height: 120, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  emptyQ: { color: '#fff', fontSize: 44, fontFamily: SERIF, fontStyle: 'italic' },
  emptyTitle: { color: '#fff', fontSize: 18, fontWeight: '800', textAlign: 'center' },
  emptyBody: { color: 'rgba(255,255,255,0.7)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  poster: { borderRadius: 20, overflow: 'hidden', borderWidth: 1.5, backgroundColor: 'rgba(255,255,255,0.05)' },
  posterRank: { position: 'absolute', top: 10, left: 14, color: '#fff', fontSize: 40, lineHeight: 42, fontFamily: SERIF, fontStyle: 'italic', textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 8 },
  posterTopRight: { position: 'absolute', top: 10, right: 10, gap: 8 },
  posterPlay: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(7,9,15,0.55)', alignItems: 'center', justifyContent: 'center' },
  posterBody: { position: 'absolute', left: 12, right: 12, bottom: 12, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  posterName: { flexShrink: 1, color: '#fff', fontWeight: '800', letterSpacing: -0.3 },
  posterSub: { color: 'rgba(255,255,255,0.78)', fontSize: 13 },
  ptsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pts: { color: 'rgba(255,255,255,0.75)', fontSize: 13 },
  ptsB: { color: '#fff', fontWeight: '800' },
  line: { fontSize: 12.5, fontWeight: '700' },
  posterVote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 40, borderRadius: 20, marginTop: 8 },
  posterVoteText: { color: '#fff', fontSize: 14, fontWeight: '800', flexShrink: 1 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 2 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  tagText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  list: { marginTop: 14, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 16, overflow: 'hidden', borderWidth: 1.5 },
  rowRank: { width: 22, color: 'rgba(255,255,255,0.75)', fontSize: 18, fontFamily: SERIF, fontStyle: 'italic', textAlign: 'center' },
  rowArt: { width: 52, height: 52, borderRadius: 8 },
  rowPlay: { position: 'absolute', left: 70, top: 38, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(7,9,15,0.75)', alignItems: 'center', justifyContent: 'center' },
  rowName: { flexShrink: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
  rowSub: { color: 'rgba(255,255,255,0.65)', fontSize: 12.5, marginTop: 1 },
  rowPts: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5, marginTop: 2 },
  rowMenu: { width: 30, height: 40, alignItems: 'center', justifyContent: 'center' },
  rowVote: { height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  rowVoteText: { color: '#fff', fontSize: 13.5, fontWeight: '800' },
  initials: { alignItems: 'center', justifyContent: 'center' },
  initialsText: { color: '#fff', fontWeight: '800' },
  more: { marginTop: 14, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  foot: { color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 19, marginTop: 20 },
  footLink: { color: '#fff', fontWeight: '700', textDecorationLine: 'underline' },
  menuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 16 },
  menu: { borderRadius: 16, backgroundColor: '#141826', padding: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  menuItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, height: 50, borderRadius: 12 },
  menuText: { color: '#fff', fontSize: 15.5, fontWeight: '700' },
});
