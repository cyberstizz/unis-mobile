// src/screens/FeedScreen.tsx — mobile port of web src/feed.jsx (Dec 16 2026).
//
// Two tabs, one race card, no lenses:
//   [Place]      Today's race (songs | artists, plus your two daily votes),
//                Moving today (or yesterday's most played before today's
//                first play), New in [place], one ad, This week's winners
//                (foil cards), This week's chart, Playlists rising, and the
//                end of the feed.
//   [Following]  Jump back in, then new songs from the artists you follow,
//                grouped by day, with like / save / menu.
// The headline's place picker changes the whole feed. Plays are counted by
// the Player after real listening, never here; ▶ on the song that's already
// playing pauses or resumes it. A failed load shows an honest notice with a
// retry; there is never demo content.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import { useReward } from '../context/RewardContext';
import { useFeedback } from '../context/FeedbackContext';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { nameOf } from '../utils/displayName';
import { JURISDICTION_NAMES, INTERVAL_IDS } from '../utils/IdMappings';
import { fetchStandings, playEntry } from '../utils/standings';
import { toLocalISO } from '../utils/periodBounds';
import { openScreen } from '../navigation/navigationRef';
import { useBottomBarLift } from '../utils/bottomBar';
import useScrollToTop from '../hooks/useScrollToTop';
import AdSlot from '../components/AdSlot';
import LastWonNotification from './LastWonNotification';
import { JumpBackIn } from './LibraryLists';
import SongMenu from '../components/SongMenu';
import {
  FeedHeadline, FeedTabs, FeedSkeleton, RaceCard, MovingToday, NewShelf, Winners,
  WeekChart, PlaylistShelf, FollowingStream, CaughtUp,
} from '../components/feed/FeedSections';

const bestPerAwardDate = (awards: any[]) => {
  const byDate = new Map<string, any>();
  awards.forEach((a) => {
    const key = a?.awardDate;
    if (!key) return;
    const held = byDate.get(key);
    if (!held) { byDate.set(key, a); return; }
    const weight = (x: any) => (x?.totalPoints ?? x?.weightedPoints ?? x?.votesCount ?? 0);
    if (weight(a) > weight(held)) byDate.set(key, a);
  });
  return Array.from(byDate.values()).sort((a, b) => (a.awardDate < b.awardDate ? 1 : -1));
};

const pickPhoto = (obj: any) => {
  if (!obj) return null;
  const c = obj.photoUrl || obj.imageUrl || obj.profilePhotoUrl || obj.avatarUrl || obj.pictureUrl || obj.photo || obj.profilePhoto || obj.avatar || obj.picture;
  return c ? buildUrl(c) : null;
};
const toApiDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const todayInEst = () => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()); } catch { return toApiDate(new Date()); }
};

const entryToItem = (e: any) => ({
  id: e.id, songId: e.id, type: 'song', title: e.name, artist: e.artistName, artistId: e.artistId,
  artistData: { userId: e.artistId, username: e.artistName },
  artworkUrl: e.artwork, artwork: e.artwork, url: e.fileUrl || null, mediaUrl: e.fileUrl || null, fileUrl: e.fileUrl || null, source: 'feed',
});

const ACTIVE_JURISDICTIONS = [
  { id: '1cf6ceb1-aae6-4113-98c0-d9fe8ad8b5e3', name: 'Harlem' },
  { id: '52740de0-e4e9-4c9e-b68e-1e170f6788c4', name: 'Uptown Harlem' },
  { id: '4b09eaa2-03bc-4778-b7c2-db8b42c9e732', name: 'Downtown Harlem' },
];
const DEFAULT_JURISDICTION_ID = '1cf6ceb1-aae6-4113-98c0-d9fe8ad8b5e3';

const normalizeMedia = (items: any[]) => (items || []).map((item) => ({
  id: item.songId || item.videoId,
  songId: item.songId,
  title: item.title,
  artist: nameOf(item.artist) || 'Unknown',
  artistData: item.artist || { userId: 'unknown', username: 'Unknown' },
  artworkUrl: buildUrl(item.artworkUrl),
  mediaUrl: buildUrl(item.fileUrl),
  url: buildUrl(item.fileUrl),
  artwork: buildUrl(item.artworkUrl),
  type: item.songId ? 'song' : 'video',
  score: item.score || 0,
  artistId: item.artist?.userId || 'unknown',
  duration: item.duration || null,
  createdAt: item.createdAt || null,
  explicit: item.explicit || false,
  playsToday: item.playsToday || 0,
  playCount: item.playCount || 0,
  source: 'feed',
}));

export default function FeedScreen() {
  const { requestPlay, requestPlayCollection, currentMedia, isPlaying, togglePlayPause, loadPlaylistDetails } = usePlayer();
  const { user, isGuest } = useAuth();
  const { displayedScore } = useReward();
  const feedback = useFeedback();
  const lift = useBottomBarLift();
  const scrollRef = useScrollToTop('Feed');

  const [trendingToday, setTrendingToday] = useState<any[]>([]);
  const [newMedia, setNewMedia] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<'place' | 'following'>('place');
  const [chartType, setChartType] = useState<'song' | 'artist'>('song');
  const [weeklyWinners, setWeeklyWinners] = useState<any[]>([]);
  const [artistOfWeek, setArtistOfWeek] = useState<any>(null);
  const lastWinner = weeklyWinners.length ? weeklyWinners[0] : null;
  const [weekSongs, setWeekSongs] = useState<any>(null);
  const [weekArtists, setWeekArtists] = useState<any>(null);
  const [featuredPlaylist, setFeaturedPlaylist] = useState<any>(null);
  const [communityPlaylists, setCommunityPlaylists] = useState<any[]>([]);
  const [playlistBusy, setPlaylistBusy] = useState<string | null>(null);
  const [upcoming, setUpcoming] = useState<any[]>([]);
  const [dailySongBoard, setDailySongBoard] = useState<any>(null);
  const [dailyArtistBoard, setDailyArtistBoard] = useState<any>(null);
  const [raceCategory, setRaceCategory] = useState<'song' | 'artist'>('song');
  const [voteHistory, setVoteHistory] = useState<any[]>([]);
  const [followingDrops, setFollowingDrops] = useState<any[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const [songMenu, setSongMenu] = useState<{ song: any; key: number; view?: 'menu' | 'playlist' } | null>(null);

  const userId = user?.userId;
  const userJurisdictionId = user?.jurisdiction?.jurisdictionId || DEFAULT_JURISDICTION_ID;
  const nowId = currentMedia?.id ?? currentMedia?.songId ?? null;
  const [selectedJurisdictionId, setSelectedJurisdictionId] = useState(userJurisdictionId);
  useEffect(() => { if (userJurisdictionId) setSelectedJurisdictionId(userJurisdictionId); }, [userJurisdictionId]);
  const selectedJurisdictionName = ACTIVE_JURISDICTIONS.find((j) => j.id === selectedJurisdictionId)?.name || 'Your Area';

  // ─── The latest Song of the Week + Artist of the Week ───
  useEffect(() => {
    if (!selectedJurisdictionId) return;
    (async () => {
      const today = new Date();
      today.setDate(today.getDate() - 1);
      const sixtyDaysAgo = new Date(today);
      sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);
      const baseParams = `startDate=${toApiDate(sixtyDaysAgo)}&endDate=${toApiDate(today)}&jurisdictionId=${selectedJurisdictionId}&intervalId=${INTERVAL_IDS.weekly}`;
      const cutoff = todayInEst();
      try {
        const [songRes, artistRes] = await Promise.all([
          axiosInstance.get(`/v1/awards/past?type=song&${baseParams}`),
          axiosInstance.get(`/v1/awards/past?type=artist&${baseParams}`),
        ]);
        const songAwards = bestPerAwardDate((songRes.data || []).filter((a: any) => !a?.awardDate || a.awardDate <= cutoff).filter((a: any) => a?.song));
        setWeeklyWinners(songAwards.slice(0, 4).map((award) => ({
          awardId: award.awardId,
          awardDate: award.awardDate,
          songId: award.song.songId || award.targetId,
          title: award.song.title || 'Unknown',
          artworkUrl: buildUrl(award.song.artworkUrl),
          artistName: nameOf(award.song.artist) || 'Unknown',
          artistId: award.song.artist?.userId,
          fileUrl: buildUrl(award.song.fileUrl),
        })));
        const artistAwards = bestPerAwardDate((artistRes.data || []).filter((a: any) => !a?.awardDate || a.awardDate <= cutoff).filter((a: any) => a?.user));
        if (artistAwards.length) {
          const award = artistAwards[0];
          setArtistOfWeek({
            awardId: award.awardId,
            userId: award.user.userId || award.targetId,
            username: award.user.username || 'Unknown',
            photoUrl: pickPhoto(award.user),
            votesCount: award.votesCount || 0,
            awardDate: award.awardDate,
          });
        } else {
          setArtistOfWeek(null);
        }
      } catch (err) {
        console.error('[Feed] awards fetch failed (winners hidden):', err);
        setWeeklyWinners([]);
        setArtistOfWeek(null);
      }
    })();
  }, [selectedJurisdictionId, reloadKey]);

  // ─── Main feed data ───
  useEffect(() => {
    if (!selectedJurisdictionId) return;
    (async () => {
      setLoading((l) => l && !refreshing);
      setLoadFailed(false);
      try {
        const jId = selectedJurisdictionId;
        const [trendingRes, newRes] = await Promise.all([
          axiosInstance.get(`/v1/media/trending/today?jurisdictionId=${jId}&limit=10`),
          axiosInstance.get(`/v1/media/new?jurisdictionId=${jId}&limit=5`),
        ]);
        setTrendingToday(normalizeMedia(trendingRes.data || []));
        setNewMedia(normalizeMedia(newRes.data || []));
      } catch (err: any) {
        console.error('[Feed] media load failed (notice + retry shown):', err?.message || err);
        setTrendingToday([]);
        setNewMedia([]);
        setLoadFailed(true);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedJurisdictionId, reloadKey]);

  // ─── This week's chart: songs and artists ───
  useEffect(() => {
    if (!selectedJurisdictionId) return undefined;
    let cancelled = false;
    setWeekSongs(null);
    setWeekArtists(null);
    const load = (type: 'song' | 'artist', set: (b: any) => void) => fetchStandings({ type, jurisdictionId: selectedJurisdictionId, genre: 'all', period: 'weekly', limit: 5 })
      .then((board) => { if (!cancelled) set(board); })
      .catch((err) => {
        console.error(`[Feed] weekly ${type} chart fetch failed (shown empty):`, err?.message || err);
        if (!cancelled) set({ state: 'LIVE', entries: [] });
      });
    load('song', setWeekSongs);
    load('artist', setWeekArtists);
    return () => { cancelled = true; };
  }, [selectedJurisdictionId, reloadKey]);

  // ─── Today's song race ───
  useEffect(() => {
    if (!selectedJurisdictionId) return undefined;
    let cancelled = false;
    setDailySongBoard(null);
    fetchStandings({ type: 'song', jurisdictionId: selectedJurisdictionId, genre: 'all', period: 'daily', limit: 50 })
      .then((board) => { if (!cancelled) setDailySongBoard(board); })
      .catch((err) => {
        console.error('[Feed] daily song race fetch failed (race shows empty):', err?.message || err);
        if (!cancelled) setDailySongBoard({ state: 'LIVE', entries: [], closesAt: null });
      });
    return () => { cancelled = true; };
  }, [selectedJurisdictionId, reloadKey]);

  // ─── Today's artist race, once someone flips to Artists ───
  useEffect(() => {
    if (raceCategory !== 'artist' || !selectedJurisdictionId) return undefined;
    let cancelled = false;
    setDailyArtistBoard(null);
    fetchStandings({ type: 'artist', jurisdictionId: selectedJurisdictionId, genre: 'all', period: 'daily', limit: 50 })
      .then((board) => { if (!cancelled) setDailyArtistBoard(board); })
      .catch((err) => {
        console.error('[Feed] daily artist race fetch failed (race shows empty):', err?.message || err);
        if (!cancelled) setDailyArtistBoard({ state: 'LIVE', entries: [], closesAt: null });
      });
    return () => { cancelled = true; };
  }, [raceCategory, selectedJurisdictionId, reloadKey]);

  // ─── Your votes ───
  useEffect(() => {
    if (!userId) { setVoteHistory([]); return undefined; }
    let cancelled = false;
    axiosInstance.get('/v1/vote/history?limit=20')
      .then((res) => { if (!cancelled) setVoteHistory(Array.isArray(res.data) ? res.data : []); })
      .catch((err) => {
        console.error('[Feed] vote history fetch failed (vote marks hidden):', err?.message || err);
        if (!cancelled) setVoteHistory([]);
      });
    return () => { cancelled = true; };
  }, [userId, reloadKey]);

  // ─── New songs from artists you follow ───
  useEffect(() => {
    if (!userId) { setFollowingDrops([]); return undefined; }
    let cancelled = false;
    axiosInstance.get('/v1/media/following/new?days=7&limit=12')
      .then((res) => {
        if (cancelled) return;
        const raw = Array.isArray(res.data) ? res.data : [];
        setFollowingDrops(normalizeMedia(raw).map((song, i) => ({ ...song, artistPhoto: pickPhoto(raw[i]?.artist) })));
      })
      .catch((err) => {
        console.error('[Feed] following drops fetch failed (row hidden):', err?.message || err);
        if (!cancelled) setFollowingDrops([]);
      });
    return () => { cancelled = true; };
  }, [userId, reloadKey]);

  // ─── Playlists rising (official + community) ───
  const playlistsFetchedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedJurisdictionId || playlistsFetchedFor.current === selectedJurisdictionId) return;
    (async () => {
      try {
        const [officialRes, communityRes] = await Promise.all([
          axiosInstance.get('/v1/playlists/official'),
          axiosInstance.get(`/v1/playlists/community/${selectedJurisdictionId}`),
        ]);
        const official = officialRes.data || [];
        const community = (communityRes.data || []).slice().sort((a: any, b: any) => (b.followerCount || 0) - (a.followerCount || 0));
        setFeaturedPlaylist(official.length ? official[0] : (community.length ? community[0] : null));
        setCommunityPlaylists(official.length ? community : community.slice(1));
      } catch (err) {
        console.error('[Feed] playlists fetch failed (shelf hidden):', err);
        setFeaturedPlaylist(null);
        setCommunityPlaylists([]);
      } finally {
        playlistsFetchedFor.current = selectedJurisdictionId;
      }
    })();
  }, [selectedJurisdictionId]);

  // ─── Upcoming releases (hidden until scheduling exists on the backend) ───
  const upcomingFetchedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedJurisdictionId || upcomingFetchedFor.current === selectedJurisdictionId) return;
    axiosInstance.get(`/v1/media/upcoming?jurisdictionId=${selectedJurisdictionId}&limit=5`)
      .then((res) => setUpcoming(Array.isArray(res.data) ? res.data : []))
      .catch(() => setUpcoming([]))
      .finally(() => { upcomingFetchedFor.current = selectedJurisdictionId; });
  }, [selectedJurisdictionId]);

  // ─── Which Following songs you've liked (once the tab opens) ───
  useEffect(() => {
    if (tab !== 'following' || !userId || !followingDrops.length) return undefined;
    let cancelled = false;
    Promise.all(followingDrops.map((d) => axiosInstance.get(`/v1/media/song/${d.id}/is-liked?userId=${userId}`)
      .then((res) => (res.data?.isLiked ? d.id : null)).catch(() => null)))
      .then((ids) => { if (!cancelled) setLikedIds(new Set(ids.filter(Boolean) as string[])); });
    return () => { cancelled = true; };
  }, [tab, userId, followingDrops]);

  const openSong = useCallback((id: string, type = 'song') => (type === 'video' ? openScreen('Video', { videoId: id }) : openScreen('Song', { songId: id })), []);
  const openArtist = useCallback((id: string) => { if (id && id !== 'unknown') openScreen('Artist', { artistId: id }); }, []);

  // ─── Playing ───
  const playSong = useCallback(async (item: any) => {
    if (!item?.id) return;
    if (nowId && item.id === nowId) { togglePlayPause(); return; }
    let media = item;
    if (!media.url && !media.mediaUrl && !media.fileUrl) {
      try {
        const res = await axiosInstance.get(`/v1/media/song/${item.id}`);
        const url = buildUrl(res.data?.fileUrl);
        if (!url) throw new Error('song has no file');
        media = { ...item, url, mediaUrl: url, fileUrl: url };
      } catch (err: any) {
        console.error('[Feed] song load failed:', err?.message || err);
        feedback.info(`${item.title || 'This song'} is unavailable right now`);
        return;
      }
    }
    requestPlay(media);
  }, [nowId, togglePlayPause, requestPlay, feedback]);

  const playEntryItem = useCallback(async (entry: any) => {
    if (entry?.type === 'artist') {
      const played = await playEntry(entry, requestPlay as any, 'feed');
      if (!played) feedback.info(`${entry?.name || 'This artist'} hasn’t picked a song to feature yet`);
      return;
    }
    playSong(entryToItem(entry));
  }, [requestPlay, feedback, playSong]);

  const playWinner = useCallback((w: any) => {
    playSong({
      id: w.songId, songId: w.songId, type: 'song', title: w.title, artist: w.artistName, artistId: w.artistId,
      artistData: { userId: w.artistId, username: w.artistName }, artworkUrl: w.artworkUrl, artwork: w.artworkUrl,
      url: w.fileUrl || null, mediaUrl: w.fileUrl || null, fileUrl: w.fileUrl || null, source: 'feed',
    });
  }, [playSong]);

  const playPlaylist = useCallback(async (p: any) => {
    if (!p?.playlistId || playlistBusy) return;
    setPlaylistBusy(p.playlistId);
    try {
      const data: any = await loadPlaylistDetails(p.playlistId);
      if (!data) { feedback.error('Couldn’t load that playlist. Try again.'); return; }
      const tracks = (data.tracks || []).filter((x: any) => (x.status || 'active') === 'active' && (x.url || x.fileUrl));
      if (!tracks.length) { feedback.info(`${p.name || 'This playlist'} has no songs to play yet`); return; }
      const first = (p.firstFourArtworks || []).find(Boolean);
      requestPlayCollection({
        tracks,
        playlist: { playlistId: p.playlistId, name: p.name, coverUrl: p.coverImageUrl ? buildUrl(p.coverImageUrl) : (first ? buildUrl(first) : null) },
      });
    } catch (err: any) {
      console.error('[Feed] playlist play failed:', err?.message || err);
      feedback.error('Couldn’t load that playlist. Try again.');
    } finally {
      setPlaylistBusy(null);
    }
  }, [playlistBusy, loadPlaylistDetails, feedback, requestPlayCollection]);

  const openSongMenu = useCallback((song: any) => setSongMenu({ song, key: Date.now() }), []);
  const onPlaceChange = useCallback((id: string) => { if (id) setSelectedJurisdictionId(id); }, []);
  const vote = useCallback(() => openScreen('Vote'), []);
  const addToPlaylist = useCallback((item: any) => setSongMenu({ song: item, key: Date.now(), view: 'playlist' }), []);

  const handleLike = useCallback(async (song: any) => {
    if (!userId) return;
    const was = likedIds.has(song.id);
    const flip = (on: boolean) => setLikedIds((cur) => {
      const next = new Set(cur);
      if (on) next.add(song.id); else next.delete(song.id);
      return next;
    });
    flip(!was);
    try {
      await axiosInstance({ method: was ? 'delete' : 'post', url: `/v1/media/song/${song.id}/like?userId=${userId}` });
      feedback.success(was ? `Removed ${song.title} from your likes` : `Added ${song.title} to Liked Songs`);
    } catch (err: any) {
      flip(was);
      console.error('[Feed] like failed:', err?.message || err);
      feedback.error('Couldn’t update your likes. Try again.');
    }
  }, [userId, likedIds, feedback]);

  // ─── Moving today ───
  const todayMovers = trendingToday.filter((i) => i.type === 'song' && i.playsToday > 0).slice(0, 5);
  const yesterdayMovers = (!todayMovers.length && dailySongBoard && dailySongBoard.state !== 'LIVE')
    ? dailySongBoard.entries.filter((e: any) => e.plays > 0).slice().sort((a: any, b: any) => b.plays - a.plays).slice(0, 5).map(entryToItem)
    : [];
  const movingMode = todayMovers.length ? 'today' : 'yesterday';
  const movingList = todayMovers.length ? todayMovers : yesterdayMovers;
  const playAllMoving = () => {
    const tracks = movingList.filter((i: any) => i.url);
    if (!tracks.length) { feedback.info('Nothing to play yet'); return; }
    requestPlayCollection({
      tracks,
      title: movingMode === 'today' ? `Moving today in ${selectedJurisdictionName}` : `Yesterday’s most played in ${selectedJurisdictionName}`,
    });
  };

  const scoredOf = (board: any) => (board ? board.entries.filter((e: any) => e.points > 0).slice(0, 5) : []);
  const weekSongEntries = scoredOf(weekSongs);
  const weekArtistEntries = scoredOf(weekArtists);
  const chartBoard = chartType === 'artist' ? weekArtists : weekSongs;
  const chartLoaded = weekSongs !== null && weekArtists !== null;
  const showChart = !chartLoaded || weekSongEntries.length > 0 || weekArtistEntries.length > 0;
  const playlistList = [featuredPlaylist, ...communityPlaylists]
    .filter((p, i, all) => p && all.findIndex((q) => q?.playlistId === p.playlistId) === i)
    .slice(0, 6);
  const otherPlace = ACTIVE_JURISDICTIONS.find((j) => j.id !== selectedJurisdictionId);
  const newFollowing = followingDrops.filter((d) => d.createdAt && Date.now() - new Date(d.createdAt).getTime() < 86400000).length;
  const placeKey = JURISDICTION_NAMES[selectedJurisdictionId] || 'harlem';
  const openChart = (type: string, period = 'weekly', extra: Record<string, string> = {}) => openScreen('Charts', { type, period, genre: 'all', place: placeKey, ...extra });

  const todayIso = toLocalISO(new Date());
  const todaysVotes = voteHistory.filter((v) => v?.voteDate === todayIso
    && /^(dai|day)/i.test(v?.interval || 'day')
    && (!v?.jurisdictionId || v.jurisdictionId === selectedJurisdictionId));
  const isVoteType = (v: any, type: string) => String(v?.targetType || '').toLowerCase() === type;
  const votedSongToday = todaysVotes.some((v) => isVoteType(v, 'song'));
  const votedArtistToday = todaysVotes.some((v) => isVoteType(v, 'artist'));
  const myVoteRow = todaysVotes.find((v) => isVoteType(v, raceCategory));
  const myVote = myVoteRow ? {
    name: myVoteRow.nomineeName && myVoteRow.nomineeName !== 'Unknown' ? myVoteRow.nomineeName : null,
    image: myVoteRow.nomineeImage ? buildUrl(myVoteRow.nomineeImage) : null,
  } : null;

  const refresh = () => { setRefreshing(true); playlistsFetchedFor.current = null; setReloadKey((k) => k + 1); };

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: lift + 120 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#fff" />}
      >
        <FeedHeadline mode={tab} placeName={selectedJurisdictionName} places={ACTIVE_JURISDICTIONS} placeId={selectedJurisdictionId} onPlaceChange={onPlaceChange}>
          <FeedTabs tab={tab} onTab={setTab} placeName={selectedJurisdictionName} newCount={newFollowing} />
        </FeedHeadline>

        {tab === 'place' && loading && <FeedSkeleton />}

        {tab === 'place' && !loading && (
          <View style={styles.stack}>
            {loadFailed && (
              <View style={styles.error} accessibilityRole="alert">
                <Text style={styles.errorText}>Couldn’t load what’s new and moving in {selectedJurisdictionName}.</Text>
                <Pressable onPress={() => setReloadKey((k) => k + 1)} style={styles.errorBtn}><Text style={styles.errorBtnText}>Try again</Text></Pressable>
              </View>
            )}

            <RaceCard
              placeName={selectedJurisdictionName}
              category={raceCategory}
              onCategory={setRaceCategory}
              board={raceCategory === 'artist' ? dailyArtistBoard : dailySongBoard}
              votedSong={votedSongToday}
              votedArtist={votedArtistToday}
              myVote={myVote}
              isGuest={isGuest}
              score={displayedScore ?? (user as any)?.score}
              onVote={vote}
              onOpenEntry={(entry: any) => (raceCategory === 'artist' ? openArtist(entry.id) : openSong(entry.id))}
              onPlay={playEntryItem}
              onStandings={() => openChart(raceCategory, 'daily')}
              nowId={nowId}
              isPlaying={isPlaying}
              onSongMenu={openSongMenu}
            />
            <MovingToday
              placeName={selectedJurisdictionName}
              mode={movingMode}
              items={movingList}
              onPlayAll={playAllMoving}
              onPlay={playSong}
              onOpen={(item: any) => openSong(item.id)}
              onSongMenu={openSongMenu}
              nowId={nowId}
              isPlaying={isPlaying}
            />
            <NewShelf
              placeName={selectedJurisdictionName}
              released={newMedia.slice(0, 5)}
              upcoming={upcoming}
              onOpen={(item: any) => openSong(item.id, item.type)}
              onPlay={playSong}
              nowId={nowId}
              isPlaying={isPlaying}
              onSongMenu={openSongMenu}
            />

            <AdSlot placement="feed" />

            <Winners
              placeName={selectedJurisdictionName}
              song={lastWinner}
              artist={artistOfWeek}
              onPlay={playWinner}
              onPlayArtist={(a: any) => playEntryItem({ type: 'artist', id: a.userId, name: nameOf(a) })}
              onAward={(id: string) => openScreen('Award', { awardId: id })}
              onSeeAll={() => openChart('song', 'weekly', { tab: 'winners' })}
              onOpenSong={(id: string) => openSong(id)}
              onOpenArtist={openArtist}
              nowId={nowId}
              isPlaying={isPlaying}
              onSongMenu={openSongMenu}
            />
            {showChart && (
              <WeekChart
                type={chartType}
                onType={setChartType}
                entries={chartType === 'artist' ? weekArtistEntries : weekSongEntries}
                loading={chartBoard === null}
                onOpen={(entry: any) => (chartType === 'artist' ? openArtist(entry.id) : openSong(entry.id))}
                onPlay={playEntryItem}
                onFull={() => openChart(chartType)}
                nowId={nowId}
                isPlaying={isPlaying}
                onSongMenu={openSongMenu}
              />
            )}

            <PlaylistShelf playlists={playlistList} onOpen={(p: any) => openScreen('Playlist', { playlistId: p.playlistId })} onPlay={playPlaylist} busyId={playlistBusy} />

            <CaughtUp
              check
              title={`You’re all caught up in ${selectedJurisdictionName}`}
              text="New plays and votes update this page all day."
              actions={[
                ...(otherPlace ? [{ label: `Try ${otherPlace.name}`, onPress: () => onPlaceChange(otherPlace.id) }] : []),
                { label: 'Discover', onPress: () => openScreen('Discover') },
              ]}
            />
          </View>
        )}

        {tab === 'following' && (
          <FollowingStream
            drops={followingDrops}
            isGuest={isGuest}
            likedIds={likedIds}
            onSignUp={() => {}}
            onPlay={playSong}
            onOpen={(d: any) => openSong(d.id)}
            onArtist={openArtist}
            onLike={handleLike}
            onAdd={addToPlaylist}
            onFind={() => openScreen('Discover', { type: 'artist', jid: selectedJurisdictionId })}
            nowId={nowId}
            isPlaying={isPlaying}
            onSongMenu={openSongMenu}
          >
            <JumpBackIn />
          </FollowingStream>
        )}
      </ScrollView>

      {!isGuest && <LastWonNotification />}
      {songMenu && (
        <SongMenu
          key={songMenu.key}
          song={songMenu.song}
          onClose={() => setSongMenu(null)}
          onPlayNow={(s) => requestPlay(s)}
          isGuest={isGuest}
          initialView={songMenu.view || 'menu'}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  content: { paddingHorizontal: 12, paddingTop: 14 },
  stack: { gap: 14 },
  error: { padding: 14, borderRadius: 14, backgroundColor: 'rgba(255,90,90,0.12)', borderWidth: 1, borderColor: 'rgba(255,90,90,0.3)', gap: 10 },
  errorText: { color: '#fff', fontSize: 14, lineHeight: 20 },
  errorBtn: { alignSelf: 'flex-start', height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  errorBtnText: { color: '#07090f', fontSize: 13.5, fontWeight: '800' },
});
