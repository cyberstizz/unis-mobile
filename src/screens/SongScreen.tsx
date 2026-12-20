// src/screens/SongScreen.tsx — mobile port of web src/songPage.jsx ("poster front").
//
//   • The artwork runs edge to edge and melts into a colour taken from it;
//     the screen takes that colour, darkened so it never glows.
//   • Over the art: "#3 in Harlem this week" (or just the area), the title,
//     the artist, duration · plays · when, genre, subgenre and mood chips.
//   • Actions: Like, Share (link, Unis Code, picture; Poster on your own song),
//     ⋯ (Don't play, Report) on the left, Play on the right in your theme.
//   • Vote is a full-width card. Then: "From the album …", lyrics (they move
//     with the song while it plays, and a tap jumps there), About the song,
//     Day ones, song details, the artist as a photo card with Follow, the
//     artist's photos, Recommended, one ad, comments.
//   • While this song plays its glow breathes with the drums, and a motion
//     cover (if the artist added one) plays on the poster.
//   • The bar that follows you: art, title, like, Vote and (once the page's
//     own Play has scrolled away) Play.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Image, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation, useRoute } from '@react-navigation/native';
import Svg, { Path } from 'react-native-svg';
import { ArrowLeft, Ban, Check, ChevronRight, Ellipsis, FileText, Flag, Heart, Mic, Share2, TrendingUp } from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { useReward } from '../context/RewardContext';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { nameOf } from '../utils/displayName';
import { useTaxonomy } from '../utils/taxonomy';
import { fetchStandings } from '../utils/standings';
import { parseLrc } from '../utils/lrc';
import { usePulseSpot, pulseValue } from '../utils/lightPulse';
import { useMotionCover } from '../utils/motionCover';
import { openShareSheet } from '../utils/shareCode';
import { emitAppEvent } from '../utils/appEvents';
import { webUrl } from '../config/links';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import useArtworkPalette from '../hooks/useArtworkPalette';
import { VoteIcon } from '../icons/UnisIcons';
import UnisLoader from '../components/UnisLoader';
import AdSlot from '../components/AdSlot';
import VotingWizard from '../components/VotingWizard';
import CommentSection from '../components/Commentsection';
import LyricsWizard from '../components/LyricsWizard';
import RecommendedSongs from '../components/RecommendedSongs';
import LyricsLines from '../components/LyricsLines';
import MotionCover from '../components/MotionCover';
import DayOnes from '../components/DayOnes';
import SongReleaseLink from '../components/SongReleaseLink';
import PhotoLightbox from '../components/PhotoLightbox';
import FollowBar, { useFollowBar } from '../components/FollowBar';
import { Eq } from '../components/feed/FeedSections';
import Sheet from '../components/ui/Sheet';

const PlayG: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" style={{ marginLeft: 2 }}><Path d="M8 5v14l11-7z" fill="#fff" /></Svg>
);
const PauseG: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="#fff" /></Svg>
);

const formatDuration = (seconds?: number | null) => {
  if (!seconds) return '--:--';
  return `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
};
const formatDate = (dateString?: string) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  const diffDays = Math.floor((Date.now() - date.getTime()) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
const formatNumber = (num?: number) => {
  if (!num) return '0';
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
  return num.toLocaleString();
};

export default function SongScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const songId: string = route.params?.songId;
  const t = useUnisTheme();
  const { width } = useWindowDimensions();
  const lift = useBottomBarLift();
  const { requestPlay, currentMedia, isPlaying, togglePlayPause, seekTo, clock, isExpanded } = usePlayer();
  const { user } = useAuth();
  const { taxonomy } = useTaxonomy() as any;
  const userId = user?.userId;
  const feedback = useFeedback();
  const { showReward } = useReward();

  const [song, setSong] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showVotingWizard, setShowVotingWizard] = useState(false);
  const [selectedNominee, setSelectedNominee] = useState<any>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [showLyricsWizard, setShowLyricsWizard] = useState(false);
  const [isLiked, setIsLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [isBlocked, setIsBlocked] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [artistPhotos, setArtistPhotos] = useState<any[]>([]);
  const [photoIndex, setPhotoIndex] = useState<number | null>(null);
  const [standing, setStanding] = useState<{ rank: number; when: string } | null>(null);
  const [motionShown, setMotionShown] = useState(false);
  const timedLyrics = useMemo(() => parseLrc(song?.syncedLyrics), [song?.syncedLyrics]);
  const bar = useFollowBar();
  const palette = useArtworkPalette(song?.artwork || null);

  const load = useCallback(async () => {
    if (!songId) return;
    setLoading(true);
    setError('');
    try {
      const likedUrl = userId ? `/v1/media/song/${songId}/is-liked?userId=${userId}` : `/v1/media/song/${songId}/is-liked`;
      const [songRes, likedRes, likeCountRes]: any[] = await Promise.all([
        axiosInstance.get(`/v1/media/song/${songId}`),
        axiosInstance.get(likedUrl).catch(() => ({ data: { isLiked: false } })),
        axiosInstance.get(`/v1/media/song/${songId}/likes/count`).catch(() => ({ data: { count: 0 } })),
      ]);
      const d = songRes.data;
      if (d.removed) {
        setSong(null);
        setError(`"${d.title}" was removed from Unis. It stays in the winners history, but it can't be played anymore.`);
        return;
      }
      setSong({
        id: d.songId,
        title: d.title,
        artist: nameOf(d.artist),
        artistId: d.artist?.userId,
        artistPhoto: buildUrl(d.artist?.photoUrl) || null,
        jurisdiction: d.jurisdiction?.name || 'Unknown',
        jurisdictionId: d.jurisdiction?.jurisdictionId || null,
        artwork: buildUrl(d.artworkUrl) || null,
        url: buildUrl(d.fileUrl) || null,
        description: d.description || '',
        playCount: d.playCount || 0,
        playsToday: d.playsToday || 0,
        explicit: d.explicit || false,
        lyrics: d.lyrics || '',
        syncedLyrics: d.syncedLyrics || '',
        duration: d.duration ? Math.round(d.duration / 1000) : null,
        createdAt: d.createdAt,
        genre: d.genre?.name || 'Unknown',
        genreId: d.genre?.genreId || null,
        subgenres: [d.primarySubgenre, d.secondarySubgenre].filter(Boolean),
        moods: [d.primaryMood, d.secondaryMood].filter(Boolean),
        language: d.language || null,
        releaseId: d.releaseId || null,
        trackNumber: d.trackNumber || null,
      });
      setIsLiked(likedRes.data?.isLiked || false);
      setLikeCount(likeCountRes.data?.count || 0);
      setLyricsOpen(false);
    } catch (err: any) {
      console.error('Failed to load song:', err?.message || err);
      setError(err?.response?.status === 404 ? 'Song not found' : 'Failed to load song details');
    } finally {
      setLoading(false);
    }
  }, [songId, userId]);
  useEffect(() => { load(); }, [load]);

  const refreshLyrics = async () => {
    try {
      const res = await axiosInstance.get(`/v1/media/song/${songId}`);
      setSong((prev: any) => ({ ...prev, lyrics: res.data.lyrics || '', syncedLyrics: res.data.syncedLyrics || '', description: res.data.description || prev.description }));
    } catch (err) { console.error('Failed to refresh song:', err); }
  };

  useEffect(() => {
    if (!song?.artistId || !userId || song.artistId === userId) { setIsFollowing(false); return undefined; }
    let active = true;
    axiosInstance.get(`/v1/users/${song.artistId}/is-following`)
      .then((res) => { if (active) setIsFollowing(!!res.data?.isFollowing); })
      .catch((err) => console.error('Failed to load follow status:', err?.message));
    return () => { active = false; };
  }, [song?.artistId, userId]);

  useEffect(() => {
    if (!song?.id || !song.jurisdictionId) { setStanding(null); return undefined; }
    let active = true;
    fetchStandings({ type: 'song', jurisdictionId: song.jurisdictionId, genre: 'all', period: 'weekly', limit: 50 })
      .then((board) => {
        if (!active) return;
        const entry = board.entries.find((e) => e.id === song.id);
        setStanding(entry ? { rank: entry.rank, when: board.state === 'LIVE' ? 'this week' : 'last week' } : null);
      })
      .catch(() => { if (active) setStanding(null); });
    return () => { active = false; };
  }, [song?.id, song?.jurisdictionId]);

  useEffect(() => {
    setPhotoIndex(null);
    if (!song?.artistId) { setArtistPhotos([]); return undefined; }
    let active = true;
    axiosInstance.get(`/v1/users/${song.artistId}/photos`)
      .then((res) => { if (active) setArtistPhotos(Array.isArray(res.data?.photos) ? res.data.photos : []); })
      .catch(() => { if (active) setArtistPhotos([]); });
    return () => { active = false; };
  }, [song?.artistId]);

  useEffect(() => {
    if (!song?.id || !userId) { setIsBlocked(false); return undefined; }
    let active = true;
    axiosInstance.get('/v1/playlists/blocked-songs')
      .then((res) => { if (active) setIsBlocked((res.data || []).some((b: any) => b.songId === song.id)); })
      .catch((err) => console.error('Failed to load do-not-play status:', err?.message));
    return () => { active = false; };
  }, [song?.id, userId]);

  const isThisSongLoaded = !!currentMedia && !!song && (currentMedia.id === song.id || currentMedia.songId === song.id);
  const isThisSongPlaying = isThisSongLoaded && isPlaying;
  usePulseSpot(isThisSongPlaying);
  const motionCover = useMotionCover(song?.id || null);

  const handlePlay = () => {
    if (!song) return;
    requestPlay({ id: song.id, songId: song.id, type: 'song', url: song.url, title: song.title, artist: song.artist, artistId: song.artistId, artwork: song.artwork, jurisdiction: song.jurisdiction } as any);
  };
  const handleHeroPlay = () => (isThisSongLoaded ? togglePlayPause() : handlePlay());

  const handleVote = () => {
    setSelectedNominee({
      id: song.id, name: song.title, type: 'song', artistName: song.artist, jurisdiction: song.jurisdiction,
      jurisdictionId: song.jurisdictionId, genreId: song.genreId, artwork: song.artwork, artworkUrl: song.artwork,
    });
    setShowVotingWizard(true);
  };

  const handleLike = async () => {
    if (!userId || !song?.id) return;
    const name = `“${song.title}”`;
    try {
      if (isLiked) {
        const res = await axiosInstance.delete(`/v1/media/song/${song.id}/like?userId=${userId}`);
        if (res.data.success) {
          setIsLiked(false); setLikeCount((p) => Math.max(0, p - 1));
          feedback.info(`Removed ${name} from your likes`, { id: 'song-like' });
        } else feedback.error("Couldn't remove your like. Try again.");
      } else {
        const res = await axiosInstance.post(`/v1/media/song/${song.id}/like?userId=${userId}`);
        if (res.data.success) {
          setIsLiked(true); setLikeCount((p) => p + 1);
          const earned = res.data.pointsAwarded;
          if (earned === undefined || earned > 0) showReward({ points: earned || 1, label: 'Like counted', type: 'like', anchor: 'player' });
          else feedback.success(`Liked ${name}`, { id: 'song-like' });
        } else feedback.error("Couldn't like this song. Try again.");
      }
    } catch (err) {
      feedback.error(errorMessage(err, isLiked ? "Couldn't remove your like. Try again." : "Couldn't like this song. Try again."));
    }
  };

  const handleFollow = async () => {
    if (!userId) return;
    const next = !isFollowing;
    const who = song?.artist || 'this artist';
    setIsFollowing(next);
    try {
      if (next) await axiosInstance.post(`/v1/users/${song.artistId}/follow`);
      else await axiosInstance.delete(`/v1/users/${song.artistId}/follow`);
      feedback.success(next ? `Following ${who}` : `Unfollowed ${who}`, { id: 'song-follow' });
    } catch (err) {
      setIsFollowing(!next);
      feedback.error(errorMessage(err, next ? `Couldn't follow ${who}. Try again.` : `Couldn't unfollow ${who}. Try again.`));
    }
  };

  const handleDontPlay = async () => {
    setMoreOpen(false);
    if (!userId || !song?.id) return;
    try {
      if (isBlocked) {
        await axiosInstance.delete(`/v1/playlists/blocked-songs/${song.id}`);
        setIsBlocked(false);
        feedback.success(`“${song.title}” can play again in your queue`);
      } else {
        await axiosInstance.post('/v1/playlists/blocked-songs', { songId: song.id });
        setIsBlocked(true);
        feedback.success(`Added “${song.title}” to Don’t Play — your queue will skip it`);
      }
      emitAppEvent('blocked-songs-changed');
    } catch (err) {
      feedback.error(errorMessage(err, 'Couldn’t update your Don’t Play list. Try again.'));
    }
  };
  const handleReport = () => {
    setMoreOpen(false);
    Linking.openURL(webUrl(`/report?url=${encodeURIComponent(webUrl(`/song/${songId}`))}`)).catch(() => {});
  };
  const handleShare = () => openShareSheet({
    kind: 'song', id: songId, title: song.title, subtitle: song.artist, artUrl: song.artwork || null,
    canPoster: !!userId && String(userId) === String(song.artistId),
  });
  const openArtist = () => { if (song?.artistId) openScreen('Artist', { artistId: song.artistId }); };
  const goBack = () => (nav.canGoBack() ? nav.goBack() : openScreen('HomeMain'));

  if (loading) {
    return <View style={[styles.root, styles.center]}><UnisLoader label="Loading song..." /></View>;
  }
  if (error || !song) {
    return (
      <View style={[styles.root, styles.center, { padding: 24 }]}>
        <Pressable onPress={goBack} style={[styles.back, { top: 12 }]} accessibilityLabel="Back"><ArrowLeft size={19} color="#fff" /></Pressable>
        <Text style={styles.error}>{error || 'Song not found'}</Text>
      </View>
    );
  }

  const isOwner = !!userId && song.artistId === userId;
  const liveLyrics = !!song.lyrics && timedLyrics.length > 0 && isThisSongLoaded;
  const lyricsLong = !!song.lyrics && (song.lyrics.split('\n').length > 7 || song.lyrics.length > 360);
  const hasAbout = !!song.description && song.description !== 'No description available';
  const deep = palette.ready ? palette.deep : '#0b0e16';
  const mid = palette.ready ? palette.rest1 : '#161c2b';
  const accent = mix(t.primary, '#ffffff', 0.45);
  const barLine = standing ? `${song.artist} · #${standing.rank} in ${song.jurisdiction} ${standing.when}` : `${song.artist} · ${song.jurisdiction}`;
  const languageName = song.language ? (taxonomy?.languages?.find((l: any) => l.code === song.language)?.name || song.language) : null;
  const artH = width;

  return (
    <View style={[styles.root, { backgroundColor: deep }]}>
      <FollowBar bar={bar} backdrop={song.artwork}>
        <Pressable onPress={bar.scrollToTop} style={styles.fbWho} accessibilityLabel={`Back to the top of ${song.title}`}>
          {song.artwork && <Image source={{ uri: song.artwork }} style={styles.fbArt} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.fbTitle} numberOfLines={1}>{song.title}</Text>
            <View style={styles.fbLine}>
              {isThisSongPlaying && <Eq on />}
              <Text style={styles.fbSub} numberOfLines={1}>{isThisSongPlaying ? `Playing · ${song.artist}` : barLine}</Text>
            </View>
          </View>
        </Pressable>
        <Pressable onPress={handleLike} hitSlop={8} accessibilityLabel={isLiked ? `Unlike ${song.title}` : `Like ${song.title}`}>
          <Heart size={18} color={isLiked ? accent : '#fff'} fill={isLiked ? accent : 'none'} />
        </Pressable>
        <Pressable onPress={handleVote} style={styles.fbPill}><Text style={styles.fbPillText}>Vote</Text></Pressable>
        {bar.docked && (
          <Pressable onPress={handleHeroPlay} style={[styles.fbDock, { backgroundColor: t.primary }]} accessibilityLabel={isThisSongPlaying ? `Pause ${song.title}` : `Play ${song.title}`}>
            {isThisSongPlaying ? <PauseG size={16} /> : <PlayG size={17} />}
          </Pressable>
        )}
      </FollowBar>

      <Animated.ScrollView ref={bar.scrollRef} onScroll={bar.onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: lift + 120 }}>
        {/* ── POSTER FRONT ── */}
        <View onLayout={bar.titleLayout}>
          <View style={{ width, height: artH }}>
            <Image source={song.artwork ? { uri: song.artwork } : undefined} style={[StyleSheet.absoluteFill, motionShown && { opacity: 0 }]} accessibilityLabel={`${song.title} artwork`} />
            {isThisSongLoaded && motionCover.allowed && (
              <MotionCover songId={song.id} active={isThisSongPlaying && !isExpanded} onShow={setMotionShown} />
            )}
            {isThisSongPlaying && (
              <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: palette.glow, opacity: pulseValue.interpolate({ inputRange: [0, 1], outputRange: [0, 0.18] }) }]} />
            )}
            <LinearGradient colors={['rgba(7,9,15,0.35)', 'transparent', 'transparent', deep]} locations={[0, 0.2, 0.5, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            {motionCover.allowed && !isThisSongPlaying && (
              <View style={styles.motionHint}><Text style={styles.motionHintText}>Motion cover · moves when this song plays</Text></View>
            )}
          </View>
          <Pressable onPress={goBack} style={styles.back} accessibilityLabel="Back"><ArrowLeft size={19} color="#fff" /></Pressable>

          <View style={styles.posterText}>
            <Text style={styles.kicker}>
              {standing && <Text>#{standing.rank} in </Text>}
              <Text style={styles.kickerPlace} onPress={() => openScreen('Jurisdiction', { jurisdictionName: song.jurisdiction, jurisdictionId: song.jurisdictionId })}>{song.jurisdiction}</Text>
              {standing && <Text> {standing.when}</Text>}
            </Text>
            <Text style={[styles.title, song.title.length > 24 && { fontSize: 30, lineHeight: 34 }]}>
              {song.title}{song.explicit ? <Text style={styles.explicit}>  E</Text> : null}
            </Text>
            <Pressable onPress={openArtist} style={styles.artistRow} accessibilityLabel={`View ${song.artist}'s artist page`}>
              {song.artistPhoto
                ? <Image source={{ uri: song.artistPhoto }} style={styles.avatar} />
                : <View style={[styles.avatar, styles.center, { backgroundColor: t.soft }]}><Text style={{ color: '#fff', fontWeight: '800' }}>{song.artist?.charAt(0).toUpperCase() || '?'}</Text></View>}
              <Text style={styles.artistName}>{song.artist}</Text>
            </Pressable>
            <View style={styles.meta}>
              <Text style={styles.metaText}>{formatDuration(song.duration)}  ·  {formatNumber(song.playCount)} plays  ·  {formatDate(song.createdAt)}</Text>
              <View style={styles.genrePill}><Text style={styles.genreText}>{song.genre}</Text></View>
            </View>
            {(song.subgenres.length > 0 || song.moods.length > 0) && (
              <View style={styles.tags}>
                {song.subgenres.map((sg: any) => (
                  <Pressable key={sg.subgenreId} onPress={() => openScreen('BrowseTag', { kind: 'subgenre', slug: sg.slug })} style={styles.tag} accessibilityLabel={`More ${sg.name} songs`}>
                    <Text style={styles.tagText}>{sg.name}</Text>
                  </Pressable>
                ))}
                {song.moods.map((m: any) => (
                  <Pressable key={m.moodId} onPress={() => openScreen('BrowseTag', { kind: 'mood', slug: m.slug })} style={[styles.tag, styles.tagMood]} accessibilityLabel={`More ${m.name} songs`}>
                    <Text style={styles.tagText}>{m.name}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        </View>

        <View style={styles.body}>
          {/* ── ACTIONS ── */}
          <View style={styles.actions} onLayout={bar.playLayout}>
            <Pressable onPress={handleLike} style={styles.iconBtn} accessibilityLabel={isLiked ? `Unlike ${song.title}` : `Like ${song.title}`} accessibilityState={{ selected: isLiked }}>
              <Heart size={24} color={isLiked ? accent : '#fff'} fill={isLiked ? accent : 'none'} />
            </Pressable>
            <Pressable onPress={handleShare} style={styles.iconBtn} accessibilityLabel={`Share ${song.title}`}><Share2 size={22} color="#fff" /></Pressable>
            <Pressable onPress={() => setMoreOpen(true)} style={styles.iconBtn} accessibilityLabel="More options"><Ellipsis size={22} color="#fff" /></Pressable>
            <View style={{ flex: 1 }} />
            <Pressable onPress={handleHeroPlay} style={({ pressed }) => [styles.play, { backgroundColor: t.primary, shadowColor: t.primary }, pressed && { transform: [{ scale: 0.96 }] }]} accessibilityLabel={isThisSongPlaying ? `Pause ${song.title}` : `Play ${song.title}`}>
              {isThisSongPlaying ? <PauseG /> : <PlayG />}
            </Pressable>
          </View>

          <Pressable onPress={handleVote} style={({ pressed }) => [styles.voteCard, { backgroundColor: t.primary }, pressed && { opacity: 0.9 }]} accessibilityRole="button">
            <VoteIcon size={22} color="#fff" />
            <View style={{ flex: 1 }}>
              <Text style={styles.voteTitle} numberOfLines={1}>Vote for {song.title}</Text>
              <Text style={styles.voteSub}>Moves it up the {song.jurisdiction} rankings</Text>
            </View>
            <ChevronRight size={18} color="#fff" />
          </Pressable>

          {song.playsToday > 100 && (
            <View style={styles.hot}><TrendingUp size={15} color="#ffb36b" /><Text style={styles.hotText}>{formatNumber(song.playsToday)} plays today</Text></View>
          )}

          {song.releaseId && <SongReleaseLink releaseId={song.releaseId} trackNumber={song.trackNumber} />}

          {/* ── LYRICS ── */}
          {song.lyrics ? (
            <View style={[styles.lyrics, { backgroundColor: mid }]}>
              <View style={styles.lyricsHead}>
                <Text style={styles.lyricsLabel}>Lyrics</Text>
                {isOwner && (
                  <Pressable onPress={() => setShowLyricsWizard(true)} style={styles.chipBtn}><FileText size={14} color="#fff" /><Text style={styles.chipBtnText}>Edit</Text></Pressable>
                )}
                {!liveLyrics && lyricsLong && (
                  <Pressable onPress={() => setLyricsOpen((o) => !o)} style={styles.chipBtn}><Text style={styles.chipBtnText}>{lyricsOpen ? 'Show less' : 'Show all'}</Text></Pressable>
                )}
              </View>
              {liveLyrics ? (
                <View style={{ height: 320 }}>
                  <LyricsLines
                    lines={timedLyrics}
                    clock={clock}
                    size="md"
                    playing={isPlaying}
                    onSeek={(sec) => { seekTo(sec * 1000); if (!isPlaying) togglePlayPause(); }}
                    label={`Lyrics for ${song.title}`}
                  />
                </View>
              ) : (
                <Text style={styles.lyricsBody} numberOfLines={lyricsLong && !lyricsOpen ? 8 : undefined}>{song.lyrics}</Text>
              )}
              {timedLyrics.length > 0 && !isThisSongLoaded && <Text style={styles.lyricsHint}>Press play and these lyrics move with the song.</Text>}
            </View>
          ) : isOwner && (
            <View style={styles.lyricsEmpty}>
              <View style={styles.lyricsEmptyIcon}><Mic size={19} color="#fff" /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.lyricsEmptyTitle}>Lyrics</Text>
                <Text style={styles.lyricsEmptyText}>Only you see this until you add them.</Text>
              </View>
              <Pressable onPress={() => setShowLyricsWizard(true)} style={[styles.chipBtn, { backgroundColor: t.primary }]}><Text style={styles.chipBtnText}>Add lyrics</Text></Pressable>
            </View>
          )}

          {hasAbout && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>About the song</Text>
              <Text style={styles.aboutText}>{song.description}</Text>
            </View>
          )}

          <DayOnes songId={song.id} songTitle={song.title} artistName={song.artist} userId={userId} onPlay={handlePlay} />

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Song details</Text>
            <View style={styles.details}>
              {[
                ['Duration', formatDuration(song.duration)],
                ['Uploaded', formatDate(song.createdAt)],
                ['Plays', formatNumber(song.playCount)],
                ['Likes', formatNumber(likeCount)],
                ...(languageName ? [['Language', languageName]] : []),
              ].map(([label, value]) => (
                <View key={label} style={styles.detail}>
                  <Text style={styles.detailLabel}>{label}</Text>
                  <Text style={styles.detailValue}>{value}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* ── ARTIST: a photo card with Follow ── */}
          <Pressable onPress={openArtist} style={styles.artistCard} accessibilityLabel={`View ${song.artist}'s artist page`}>
            {song.artistPhoto
              ? <Image source={{ uri: song.artistPhoto }} style={StyleSheet.absoluteFill} />
              : <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: mix(t.primary, '#07090f', 0.5) }]}><Text style={styles.artistInitial}>{song.artist?.charAt(0).toUpperCase() || '?'}</Text></View>}
            <LinearGradient colors={['transparent', 'rgba(7,9,15,0.9)']} locations={[0.4, 1]} style={StyleSheet.absoluteFill} />
            <View style={styles.artistKicker}><Text style={styles.artistKickerText}>Artist</Text></View>
            <View style={styles.artistFoot}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.artistCardName} numberOfLines={1}>{song.artist}</Text>
                <Text style={styles.artistCardJur}>{song.jurisdiction}</Text>
              </View>
              {!isOwner && (
                <Pressable onPress={handleFollow} style={[styles.follow, isFollowing && styles.following]}>
                  {isFollowing && <Check size={14} color="#fff" />}
                  <Text style={[styles.followText, !isFollowing && { color: '#07090f' }]}>{isFollowing ? 'Following' : 'Follow'}</Text>
                </Pressable>
              )}
            </View>
          </Pressable>

          {artistPhotos.length > 0 && (
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <Text style={styles.cardTitle}>Photos</Text>
                {artistPhotos.length > 6 && <Pressable onPress={openArtist}><Text style={styles.cardLink}>See all {artistPhotos.length}</Text></Pressable>}
              </View>
              <View style={styles.grid}>
                {artistPhotos.slice(0, 6).map((p, idx) => (
                  <Pressable key={p.photoId || idx} onPress={() => setPhotoIndex(idx)} style={styles.gridCell} accessibilityLabel={`Open photo ${idx + 1} of ${artistPhotos.length}`}>
                    <Image source={{ uri: buildUrl(p.photoUrl) || undefined }} style={StyleSheet.absoluteFill} />
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          <RecommendedSongs songId={song.id} />
          <View style={{ marginVertical: 16 }}><AdSlot placement="song" /></View>
          <CommentSection songId={song.id} userId={userId} songArtistId={song.artistId} />
        </View>
      </Animated.ScrollView>

      <Sheet visible={moreOpen} onClose={() => setMoreOpen(false)} title={song.title}>
        <Pressable onPress={handleDontPlay} style={styles.menuRow} accessibilityRole="switch" accessibilityState={{ checked: isBlocked }}>
          <Ban size={19} color="#fff" />
          <View style={{ flex: 1 }}>
            <Text style={styles.menuText}>{isBlocked ? 'Won’t play' : 'Don’t play'}</Text>
            <Text style={styles.menuSub}>Your queue skips it</Text>
          </View>
          <View style={[styles.switch, isBlocked && { backgroundColor: t.primary }]}><View style={[styles.knob, isBlocked && { transform: [{ translateX: 18 }] }]} /></View>
        </Pressable>
        <Pressable onPress={handleReport} style={styles.menuRow}>
          <Flag size={19} color="#fff" />
          <Text style={styles.menuText}>Report</Text>
        </Pressable>
      </Sheet>

      <PhotoLightbox photos={artistPhotos} index={photoIndex} artistName={song.artist} onClose={() => setPhotoIndex(null)} />

      {showLyricsWizard && (
        <LyricsWizard visible={showLyricsWizard} onClose={() => setShowLyricsWizard(false)} onSuccess={refreshLyrics}
          song={{ id: song.id, songId: song.id, title: song.title, lyrics: song.lyrics, syncedLyrics: song.syncedLyrics, url: song.url } as any} />
      )}

      <VotingWizard
        visible={showVotingWizard}
        onClose={() => { setShowVotingWizard(false); setSelectedNominee(null); }}
        onVoteSuccess={() => setShowVotingWizard(false)}
        nominee={selectedNominee}
        userId={userId || ''}
        filters={{ selectedGenre: song.genre.toLowerCase().replace('/', '-'), selectedType: 'song', selectedInterval: 'daily', selectedJurisdiction: song.jurisdiction.toLowerCase().replace(' ', '-') } as any}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0b0e16' },
  center: { alignItems: 'center', justifyContent: 'center' },
  error: { color: '#fff', fontSize: 16, textAlign: 'center', lineHeight: 22 },
  back: { position: 'absolute', top: 12, left: 12, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(7,9,15,0.55)' },
  motionHint: { position: 'absolute', left: 16, bottom: 140, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(7,9,15,0.6)' },
  motionHintText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  posterText: { marginTop: -120, paddingHorizontal: 18 },
  kicker: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  kickerPlace: { textDecorationLine: 'underline' },
  title: { color: '#fff', fontSize: 38, lineHeight: 42, fontWeight: '800', letterSpacing: -1, marginTop: 6 },
  explicit: { fontSize: 14, fontWeight: '800', color: 'rgba(255,255,255,0.7)' },
  artistRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, alignSelf: 'flex-start' },
  avatar: { width: 30, height: 30, borderRadius: 15 },
  artistName: { color: '#fff', fontSize: 16, fontWeight: '700' },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 10 },
  metaText: { color: 'rgba(255,255,255,0.72)', fontSize: 13.5 },
  genrePill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' },
  genreText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  tag: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  tagMood: { backgroundColor: 'rgba(255,255,255,0.05)' },
  tagText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  body: { paddingHorizontal: 16, paddingTop: 16 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 14 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  play: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  voteCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, marginBottom: 14 },
  voteTitle: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  voteSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, marginTop: 2 },
  hot: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(255,140,60,0.14)', marginBottom: 14 },
  hotText: { color: '#ffb36b', fontSize: 12.5, fontWeight: '700' },
  lyrics: { borderRadius: 18, padding: 16, marginBottom: 16 },
  lyricsHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  lyricsLabel: { flex: 1, color: '#fff', fontSize: 19, fontWeight: '800' },
  chipBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.14)' },
  chipBtnText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  lyricsBody: { color: '#fff', fontSize: 17, lineHeight: 26, fontWeight: '700' },
  lyricsHint: { color: 'rgba(255,255,255,0.65)', fontSize: 12.5, marginTop: 10 },
  lyricsEmpty: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.2)', marginBottom: 16 },
  lyricsEmptyIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  lyricsEmptyTitle: { color: '#fff', fontSize: 15, fontWeight: '800' },
  lyricsEmptyText: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5 },
  card: { padding: 16, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', marginBottom: 16 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { color: '#fff', fontSize: 18, fontWeight: '800', marginBottom: 10 },
  cardLink: { color: 'rgba(255,255,255,0.75)', fontSize: 13.5, fontWeight: '700', marginBottom: 10 },
  aboutText: { color: 'rgba(255,255,255,0.82)', fontSize: 15, lineHeight: 22 },
  details: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  detail: { width: '50%' },
  detailLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  detailValue: { color: '#fff', fontSize: 15.5, fontWeight: '700', marginTop: 2 },
  artistCard: { height: 280, borderRadius: 18, overflow: 'hidden', marginBottom: 16, backgroundColor: '#141a28' },
  artistInitial: { color: '#fff', fontSize: 90, fontWeight: '800' },
  artistKicker: { position: 'absolute', top: 12, left: 12, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(7,9,15,0.6)' },
  artistKickerText: { color: '#fff', fontSize: 11, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  artistFoot: { position: 'absolute', left: 14, right: 14, bottom: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  artistCardName: { color: '#fff', fontSize: 22, fontWeight: '800' },
  artistCardJur: { color: 'rgba(255,255,255,0.75)', fontSize: 13.5 },
  follow: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: '#fff' },
  following: { backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
  followText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  gridCell: { width: '32.6%', aspectRatio: 1, borderRadius: 8, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)' },
  fbWho: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  fbArt: { width: 36, height: 36, borderRadius: 6 },
  fbTitle: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  fbLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fbSub: { flex: 1, color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  fbPill: { height: 32, paddingHorizontal: 14, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)', justifyContent: 'center' },
  fbPillText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  fbDock: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  menuText: { color: '#fff', fontSize: 15.5, fontWeight: '600' },
  menuSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 1 },
  switch: { width: 44, height: 26, borderRadius: 13, padding: 2, backgroundColor: 'rgba(255,255,255,0.22)' },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff' },
});
