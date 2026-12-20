// src/screens/ArtistScreen.tsx — mobile port of web src/artistpage.jsx (v4, Dec 2026).
//
//   • Hero: the artist's photo stays clear; back and share float on top; the
//     area chip and "#3 in Rap ↑2" sit over it, then the name and handle.
//   • Stats line, the start of the bio ("more about …"), and one action row:
//     Follow · release-alert bell · Support · Message … Shuffle · Play. Play
//     and Shuffle use the whole catalog, most played first.
//   • Vote is a full-width card.
//   • Tabs: Music / Photos / About.
//     Music: Fans pick, Popular (5, or all), Standing (Week | Day), Support
//     (Supporting · Buy songs), Latest release + Discography, the Trophy case
//     (foil cards, plus a locked Artist of the Year), a photo strip, one ad.
//     Photos: the gallery; tap one to open it full screen.
//     About: the photo, stats, area and genre, the bio (editable on your own
//     page), and social links.
//   • ⋮ (or a long-press) on every song opens the song menu.
//   • The bar that follows you: photo, name, what's playing or this week's
//     rank, Vote and (once the page's own Play has scrolled away) Play.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, Linking, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation, useRoute } from '@react-navigation/native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { ArrowLeft, Check, ChevronRight, Clock, ShoppingBag, X } from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { nameOf, handleUnder } from '../utils/displayName';
import { visitorChip } from '../utils/visitor';
import { tierForInterval } from '../utils/foil';
import { openShareSheet } from '../utils/shareCode';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import useArtworkPalette from '../hooks/useArtworkPalette';
import { VoteIcon, SupportIcon } from '../icons/UnisIcons';
import UnisLoader from '../components/UnisLoader';
import AdSlot from '../components/AdSlot';
import VotingWizard from '../components/VotingWizard';
import MessageButton from '../components/MessageButton';
import DownloadModal from '../components/DownloadModal';
import SongMenu, { KebabIcon, songMenuLongPress } from '../components/SongMenu';
import ArtistDiscography from '../components/ArtistDiscography';
import ReleaseAlertBell from '../components/ReleaseAlertBell';
import FoilCard from '../components/FoilCard';
import PhotoLightbox from '../components/PhotoLightbox';
import FollowBar, { useFollowBar } from '../components/FollowBar';
import { Eq } from '../components/feed/FeedSections';
import Sheet from '../components/ui/Sheet';
import { Art, Em } from '../components/ui/kit';

const AWARD_DEFS = [
  { key: 'artist-annual', entity: 'artist', interval: 'annual', rank: 0, label: 'Artist of the Year' },
  { key: 'artist-quarterly', entity: 'artist', interval: 'quarterly', rank: 1, label: 'Artist of the Quarter' },
  { key: 'artist-monthly', entity: 'artist', interval: 'monthly', rank: 2, label: 'Artist of the Month' },
  { key: 'artist-midterm', entity: 'artist', interval: 'midterm', rank: 3, label: 'Artist of the Midterm' },
  { key: 'artist-weekly', entity: 'artist', interval: 'weekly', rank: 4, label: 'Artist of the Week' },
  { key: 'artist-daily', entity: 'artist', interval: 'daily', rank: 5, label: 'Artist of the Day' },
  { key: 'song-annual', entity: 'song', interval: 'annual', rank: 0, label: 'Song of the Year' },
  { key: 'song-quarterly', entity: 'song', interval: 'quarterly', rank: 1, label: 'Song of the Quarter' },
  { key: 'song-monthly', entity: 'song', interval: 'monthly', rank: 2, label: 'Song of the Month' },
  { key: 'song-midterm', entity: 'song', interval: 'midterm', rank: 3, label: 'Song of the Midterm' },
  { key: 'song-weekly', entity: 'song', interval: 'weekly', rank: 4, label: 'Song of the Week' },
  { key: 'song-daily', entity: 'song', interval: 'daily', rank: 5, label: 'Song of the Day' },
];

const normalizeAwards = (data: any): Record<string, number> => {
  const map: Record<string, number> = {};
  if (!data) return map;
  if (Array.isArray(data)) {
    data.forEach((a) => {
      const key = a.key || `${(a.entity || a.category || '').toLowerCase()}-${(a.interval || a.period || '').toLowerCase()}`;
      const count = a.count ?? a.wins ?? a.times ?? 0;
      if (key) map[key] = (map[key] || 0) + Number(count || 0);
    });
  } else if (typeof data === 'object') {
    Object.entries(data).forEach(([k, v]) => { map[k.toLowerCase()] = Number(v || 0); });
  }
  return map;
};
const latestAwards = (data: any) => {
  const map: Record<string, any> = {};
  if (!Array.isArray(data)) return map;
  data.forEach((a) => {
    const key = `${(a.entity || '').toLowerCase()}-${(a.interval || '').toLowerCase()}`;
    if (a.latestAwardId) map[key] = a;
  });
  return map;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const shortPeriod = (interval: string, isoDate?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || '');
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = new Date(Date.UTC(y, mo, Number(m[3])));
  switch (interval) {
    case 'weekly': {
      const day = (d.getUTCDay() + 6) % 7;
      const start = new Date(d.getTime() - day * 86400000);
      return `week of ${MONTHS[start.getUTCMonth()]} ${start.getUTCDate()}`;
    }
    case 'monthly': return `${MONTHS_LONG[mo]} ${y}`;
    case 'quarterly': return `Q${Math.floor(mo / 3) + 1} ${y}`;
    case 'midterm': return `${mo < 6 ? 'Jan–Jun' : 'Jul–Dec'} ${y}`;
    case 'annual': return String(y);
    default: return `${MONTHS[mo]} ${d.getUTCDate()}`;
  }
};

const SOCIAL_PATHS: Record<string, string> = {
  instagram: 'M12 2.2c3.2 0 3.6 0 4.8.1 3.3.1 4.8 1.7 4.9 4.9.1 1.3.1 1.6.1 4.8s0 3.6-.1 4.8c-.1 3.2-1.7 4.8-4.9 4.9-1.3.1-1.6.1-4.8.1s-3.6 0-4.8-.1c-3.3-.1-4.8-1.7-4.9-4.9C2.2 15.6 2.2 15.2 2.2 12s0-3.6.1-4.8C2.4 3.9 3.9 2.4 7.2 2.3 8.4 2.2 8.8 2.2 12 2.2zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4zm5.2-9.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z',
  twitter: 'M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z',
  tiktok: 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z',
  youtube: 'M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z',
};
const SOCIAL_DEFS = [
  { key: 'instagram', name: 'Instagram', field: 'instagramUrl' },
  { key: 'twitter', name: 'X', field: 'twitterUrl' },
  { key: 'tiktok', name: 'TikTok', field: 'tiktokUrl' },
  { key: 'youtube', name: 'YouTube', field: 'youtubeUrl' },
];

const playsOf = (song: any) => song?.playCount ?? song?.plays ?? 0;
const fmt = (n?: number) => (n || 0).toLocaleString();
const formatEffective = (iso?: string | null) => {
  if (!iso) return 'the start of next month';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'the start of next month' : d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
};
const formatSongPrice = (song: any) => (song.downloadPolicy === 'paid' && song.downloadPrice ? `$${(Number(song.downloadPrice) / 100).toFixed(2)}` : 'Free');

const PlayFill: React.FC<{ size?: number; color?: string }> = ({ size = 22, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" style={{ marginLeft: 2 }}><Path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z" fill={color} /></Svg>
);
const PauseFill: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Rect x={6.5} y={5} width={3.8} height={14} rx={1.2} fill="#fff" /><Rect x={13.7} y={5} width={3.8} height={14} rx={1.2} fill="#fff" /></Svg>
);
const G: React.FC<{ size?: number; children: React.ReactNode; color?: string }> = ({ size = 20, children, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">{children}</Svg>
);
const ShuffleGlyph: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <G size={size}><Path d="M3 7h3.5c4.5 0 6.5 10 11 10H20" /><Path d="M3 17h3.5c1.6 0 2.8-1.3 3.8-3M13.7 10c1-1.7 2.2-3 3.8-3H20" /><Path d="M18 4.5L20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5" /></G>
);
const FollowGlyph: React.FC<{ on?: boolean }> = ({ on }) => (
  <G size={16}><Circle cx={9.5} cy={8} r={3.6} /><Path d="M3.5 19.5c.6-3.3 3-5.2 6-5.2s5.4 1.9 6 5.2" />{on ? <Path d="M15.5 11l2 2 3.5-4" /> : <Path d="M18.5 8v6M15.5 11h6" />}</G>
);
const ShareGlyph = () => (<G size={19}><Path d="M12 15V4" /><Path d="M8 8l4-4 4 4" /><Path d="M6 12v6.5A1.5 1.5 0 0 0 7.5 20h9a1.5 1.5 0 0 0 1.5-1.5V12" /></G>);
const PinGlyph = () => (<G size={13}><Path d="M12 21.3C9.6 19.5 4.6 15.1 4.6 9.9a7.4 7.4 0 0 1 14.8 0c0 5.2-5 9.6-7.4 11.4z" /><Circle cx={12} cy={9.9} r={2.6} /></G>);

const TABS = [{ id: 'music', label: 'Music' }, { id: 'photos', label: 'Photos' }, { id: 'about', label: 'About' }] as const;
const POPULAR_COUNT = 5;
const STANDING_PERIODS = [{ id: 'week', label: 'Week' }, { id: 'today', label: 'Day' }];

// ─── Standing: Week | Day ───
const ArtistStanding: React.FC<{ artistName: string; standing: any; territory: { state: string; data: any } }> = ({ artistName, standing, territory }) => {
  const t = useUnisTheme();
  const [period, setPeriod] = useState('week');
  const { state, data } = territory;
  if (state === 'loading') return null;
  const fallback = standing && standing.rank != null ? standing : null;
  if (state === 'hidden' || !data) {
    if (!fallback) return null;
    return (
      <View style={styles.card}>
        <Text style={styles.h3sm}>Standing</Text>
        <Text style={styles.standHead}><Text style={styles.standNum}>#{fallback.rank}</Text> in {fallback.jurisdictionName || 'their area'}</Text>
        <Text style={styles.standMove}>
          This week{fallback.genreName ? ` · ${fallback.genreName}` : ''}{fallback.total ? ` · of ${fallback.total}` : ''}
          {fallback.deltaSpots > 0 ? ` · up ${fallback.deltaSpots} spot${fallback.deltaSpots > 1 ? 's' : ''}` : ''}
        </Text>
      </View>
    );
  }
  if (data.status === 'calculating') {
    return (
      <View style={styles.card}>
        <Text style={styles.h3sm}>Standing</Text>
        <Text style={styles.standMove}>Ranks are worked out every night. {artistName}’s standing shows up after tonight’s update.</Text>
      </View>
    );
  }
  const rows: any[] = (data.periods && data.periods[period]) || [];
  const home = rows[0] || null;
  const genreName = data.genreName || null;
  const bits: string[] = [];
  if (genreName) bits.push(genreName);
  if (period === 'week' && fallback?.deltaSpots > 0) bits.push(`up ${fallback.deltaSpots} spot${fallback.deltaSpots > 1 ? 's' : ''} this week`);
  else bits.push(period === 'week' ? 'this week' : 'today');
  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <Text style={styles.h3sm}>Standing</Text>
        <View style={styles.seg}>
          {STANDING_PERIODS.map((p) => (
            <Pressable key={p.id} onPress={() => setPeriod(p.id)} style={[styles.segBtn, p.id === period && styles.segOn]} accessibilityRole="tab" accessibilityState={{ selected: p.id === period }}>
              <Text style={[styles.segText, p.id === period && { color: '#07090f' }]}>{p.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      {rows.length === 0 ? (
        <Text style={styles.standMove}>No ranking yet for {period === 'week' ? 'this week' : 'today'}.</Text>
      ) : (
        <>
          {home && home.overallRank != null && <Text style={styles.standHead}><Text style={styles.standNum}>#{home.overallRank}</Text> in {home.jurisdictionName}</Text>}
          <Text style={styles.standMove}>{bits.join(' · ')}</Text>
          {rows.map((j, i) => (
            <View key={j.jurisdictionId || `${j.jurisdictionName}-${i}`} style={[styles.standRow, i === 0 && { backgroundColor: t.soft }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.standPlace}>{j.jurisdictionName}</Text>
                {j.genreRank != null && genreName && <Text style={styles.standGenre}>#{j.genreRank} in {genreName}</Text>}
              </View>
              <Text style={styles.standRank}>{j.overallRank != null ? `#${j.overallRank}` : '—'}</Text>
            </View>
          ))}
        </>
      )}
    </View>
  );
};

export default function ArtistScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const artistId: string = route.params?.artistId;
  const t = useUnisTheme();
  const { width } = useWindowDimensions();
  const lift = useBottomBarLift();
  const { requestPlayCollection, currentMedia, isPlaying, togglePlayPause } = usePlayer();
  const { user, isGuest, refreshUser } = useAuth();
  const feedback = useFeedback();
  const userId = user?.userId;
  const isOwnProfile = !!userId && userId === artistId;

  const [artist, setArtist] = useState<any>(null);
  const [songs, setSongs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isFollowing, setIsFollowing] = useState(false);
  const [followerCount, setFollowerCount] = useState(0);
  const [bio, setBio] = useState('');
  const [showVotingWizard, setShowVotingWizard] = useState(false);
  const [selectedNominee, setSelectedNominee] = useState<any>(null);
  const [awards, setAwards] = useState<Record<string, number>>({});
  const [awardLatest, setAwardLatest] = useState<Record<string, any>>({});
  const [standing, setStanding] = useState<any>(null);
  const [photos, setPhotos] = useState<any[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showShop, setShowShop] = useState(false);
  const [shopSong, setShopSong] = useState<any>(null);
  const [showAllSongs, setShowAllSongs] = useState(false);
  const [tab, setTab] = useState<'music' | 'photos' | 'about'>('music');
  const [menu, setMenu] = useState<{ song: any; key: number } | null>(null);
  const [isSupporting, setIsSupporting] = useState(false);
  const [showSupporter, setShowSupporter] = useState(false);
  const [supporterBusy, setSupporterBusy] = useState(false);
  const [supporterError, setSupporterError] = useState<string | null>(null);
  const [supporterResult, setSupporterResult] = useState<any>(null);
  const [pendingSwitch, setPendingSwitch] = useState<any>(null);
  const [territory, setTerritory] = useState<{ state: string; data: any }>({ state: 'loading', data: null });
  const bar = useFollowBar();
  const tabsY = useRef(0);

  useEffect(() => { setIsSupporting(Boolean(userId && (user as any)?.supportedArtistId === artistId)); }, [userId, (user as any)?.supportedArtistId, artistId]);
  useEffect(() => { setTab('music'); setShowAllSongs(false); }, [artistId]);

  useEffect(() => {
    if (!artistId) return undefined;
    let cancelled = false;
    setTerritory({ state: 'loading', data: null });
    axiosInstance.get(`/v1/users/${artistId}/territory-rank`)
      .then((res) => {
        if (cancelled) return;
        const payload = res.data || null;
        const hasRows = payload?.periods && STANDING_PERIODS.some(({ id }) => Array.isArray(payload.periods[id]) && payload.periods[id].length);
        setTerritory(!payload || (!hasRows && payload.status !== 'calculating') ? { state: 'hidden', data: null } : { state: 'ready', data: payload });
      })
      .catch(() => { if (!cancelled) setTerritory({ state: 'hidden', data: null }); });
    return () => { cancelled = true; };
  }, [artistId]);

  useEffect(() => {
    if (!artistId) return;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const viewingOther = userId && userId !== artistId;
        const [artistRes, followersRes, songsRes, followRes, awardsRes, standingRes, photosRes]: any[] = await Promise.all([
          axiosInstance.get(`/v1/users/profile/${artistId}`),
          axiosInstance.get(`/v1/users/${artistId}/followers/count`).catch(() => ({ data: { count: 0 } })),
          axiosInstance.get(`/v1/media/songs/artist/${artistId}`).catch(() => ({ data: [] })),
          viewingOther ? axiosInstance.get(`/v1/users/${artistId}/is-following`).catch(() => ({ data: { isFollowing: false } })) : Promise.resolve({ data: { isFollowing: false } }),
          axiosInstance.get(`/v1/users/${artistId}/awards`).catch(() => ({ data: [] })),
          axiosInstance.get(`/v1/users/${artistId}/standing`).catch(() => ({ data: null })),
          axiosInstance.get(`/v1/users/${artistId}/photos`).catch(() => ({ data: { photos: [] } })),
        ]);
        setArtist(artistRes.data);
        setBio(artistRes.data?.bio || '');
        setFollowerCount(followersRes.data?.count || 0);
        setSongs(Array.isArray(songsRes.data) ? songsRes.data : []);
        setIsFollowing(followRes.data?.isFollowing || false);
        setAwards(normalizeAwards(awardsRes.data));
        setAwardLatest(latestAwards(awardsRes.data));
        setStanding(standingRes.data || null);
        setPhotos(Array.isArray(photosRes.data?.photos) ? photosRes.data.photos : []);
      } catch (err) {
        console.error('Failed to load artist:', err);
        setError('Failed to load artist details');
      } finally {
        setLoading(false);
      }
    })();
  }, [artistId, userId]);

  const popularSongs = useMemo(() => [...songs].sort((a, b) => playsOf(b) - playsOf(a)), [songs]);
  const topSong = songs.length ? songs.reduce((p, c) => ((c.score || 0) > (p.score || 0) ? c : p), songs[0]) : null;
  const pickPalette = useArtworkPalette(topSong ? buildUrl(topSong.artworkUrl) || null : null);

  const toTrack = useCallback((song: any) => {
    const art = buildUrl(song.artworkUrl) || (artist?.photoUrl ? buildUrl(artist.photoUrl) : null);
    return {
      type: 'song', id: song.songId, songId: song.songId, url: buildUrl(song.fileUrl), fileUrl: buildUrl(song.fileUrl),
      title: song.title, artist: nameOf(artist), artistId: artist?.userId, artwork: art, artworkUrl: art,
    };
  }, [artist]);
  const catalog = useMemo(() => popularSongs.filter((s) => s.fileUrl).map(toTrack), [popularSongs, toTrack]);

  const playCatalog = ({ startIndex = 0, shuffle = false } = {}) => {
    if (!catalog.length) { feedback.info(`${nameOf(artist) || 'This artist'} hasn’t uploaded any songs yet`); return; }
    requestPlayCollection({ tracks: catalog as any, startIndex, shuffle, title: nameOf(artist) });
  };
  const playFromSong = (song: any) => {
    const i = catalog.findIndex((x) => x.songId === song.songId);
    if (i >= 0) playCatalog({ startIndex: i });
  };

  const handleFollow = async () => {
    if (isGuest) return;
    const prev = isFollowing;
    const prevCount = followerCount;
    const who = nameOf(artist) || 'this artist';
    setIsFollowing(!prev);
    setFollowerCount((c) => (!prev ? c + 1 : c - 1));
    try {
      if (!prev) await axiosInstance.post(`/v1/users/${artistId}/follow`);
      else await axiosInstance.delete(`/v1/users/${artistId}/follow`);
      feedback.success(prev ? `Unfollowed ${who}` : `Following ${who}`, { id: 'artist-follow' });
    } catch (err) {
      setIsFollowing(prev);
      setFollowerCount(prevCount);
      feedback.error(errorMessage(err, prev ? `Couldn't unfollow ${who}. Try again.` : `Couldn't follow ${who}. Try again.`));
    }
  };

  const openSupporter = () => { setSupporterResult(null); setSupporterError(null); setShowSupporter(true); };
  const confirmSupporter = async () => {
    if (!userId) return;
    setSupporterBusy(true);
    setSupporterError(null);
    try {
      const res = await axiosInstance.put(`/v1/users/${userId}/supported-artist`, { artistId });
      const data = res.data || {};
      setSupporterResult(data);
      const who = nameOf(artist) || 'this artist';
      if (data.status === 'immediate' || data.status === 'cancelled') {
        setIsSupporting(true);
        setPendingSwitch(null);
        feedback.success(data.status === 'cancelled' ? `Pending switch cancelled — you're still supporting ${who}` : `You now support ${who}`);
      }
      if (data.status === 'pending') {
        setPendingSwitch({ effectiveDate: data.effectiveDate || null });
        feedback.success(`Switch saved — you'll support ${who} starting ${data.effectiveDate ? new Date(data.effectiveDate).toLocaleDateString() : 'soon'}`);
      }
      refreshUser?.();
    } catch (err: any) {
      const text = err?.response?.data?.error || 'Could not update your supported artist. Please try again.';
      setSupporterError(text);
      feedback.error(text);
    } finally {
      setSupporterBusy(false);
    }
  };

  const saveBio = async () => {
    try {
      await axiosInstance.put(`/v1/users/profile/${artistId}/bio`, { bio });
      feedback.success('Bio saved');
    } catch (err) {
      feedback.error(errorMessage(err, "Couldn't save your bio. Try again."));
    }
  };

  const handleVote = () => {
    setSelectedNominee({
      id: artistId, name: nameOf(artist), type: 'artist', jurisdiction: artist.jurisdiction,
      jurisdictionId: artist.jurisdiction?.jurisdictionId || null, genreId: artist.genre?.genreId || null, photoUrl: artist.photoUrl || null,
    });
    setShowVotingWizard(true);
  };

  const share = () => openShareSheet({
    kind: 'artist', id: artist?.userId || artistId, title: nameOf(artist) || 'Artist', subtitle: artist?.jurisdiction?.name || '',
    artUrl: artist?.photoUrl ? buildUrl(artist.photoUrl) : null, round: true, canPoster: isOwnProfile,
  });
  const goToTab = (id: 'music' | 'photos' | 'about') => {
    setTab(id);
    const node = bar.scrollRef.current;
    if (node?.scrollTo) node.scrollTo({ y: Math.max(0, tabsY.current - 8), animated: true });
  };
  const goBack = () => (nav.canGoBack() ? nav.goBack() : openScreen('HomeMain'));

  if (loading) return <View style={[styles.root, styles.center]}><UnisLoader label="Loading artist..." /></View>;
  if (error || !artist) {
    return (
      <View style={[styles.root, styles.center]}>
        <Pressable onPress={goBack} style={[styles.circ, styles.back]} accessibilityLabel="Back"><ArrowLeft size={20} color="#fff" /></Pressable>
        <Text style={styles.empty}>Artist not found</Text>
      </View>
    );
  }

  const name = nameOf(artist);
  const artistPhoto = artist.photoUrl ? buildUrl(artist.photoUrl) : null;
  const aboutPhoto = photos.length ? buildUrl(photos[0].photoUrl) : artistPhoto;
  const topSongArt = topSong ? buildUrl(topSong.artworkUrl) || artistPhoto : artistPhoto;
  const showActions = !isOwnProfile;
  const isFirstPick = !(user as any)?.supportedArtistId;
  const earned = AWARD_DEFS.map((d) => ({ ...d, count: awards[d.key] || 0 })).filter((a) => a.count > 0)
    .sort((a, b) => (a.entity === b.entity ? a.rank - b.rank : (a.entity === 'artist' ? -1 : 1)));
  const totalWins = earned.reduce((s, a) => s + a.count, 0);
  const socialLinks = SOCIAL_DEFS.map((d) => ({ ...d, url: artist[d.field] })).filter((d) => Boolean(d.url));
  const standingPlace = standing?.genreName || artist.genre?.name || '';
  const standingArea = standing?.jurisdictionName || artist.jurisdiction?.name || 'your area';
  const hasRank = Boolean(standing && standing.rank != null);
  const playingThem = !!currentMedia && (currentMedia.artistId === artistId || currentMedia.artistData?.userId === artistId);
  const weekHome = territory.state === 'ready' ? territory.data?.periods?.week?.[0] : null;
  const barRank = weekHome && weekHome.overallRank != null
    ? `#${weekHome.overallRank} in ${weekHome.jurisdictionName} this week`
    : hasRank ? `#${standing.rank} in ${standing.jurisdictionName || standingArea} this week` : (artist.jurisdiction?.name || '');
  const supportSub = isSupporting
    ? `Your listening backs ${name} every month.`
    : pendingSwitch ? `You'll switch to ${name} on ${formatEffective(pendingSwitch.effectiveDate)}.` : `Make ${name} your supported artist and your listening backs them.`;
  const visibleSongs = showAllSongs ? popularSongs : popularSongs.slice(0, POPULAR_COUNT);
  const bioText = (bio || '').trim();
  const bioParagraphs = bioText ? bioText.split(/\n{2,}|\r\n\r\n/).map((p) => p.trim()).filter(Boolean) : [];
  const menuSong = (song: any) => ({ ...toTrack(song), id: song.songId, type: 'song', artistData: { userId: artist.userId, username: artist.username, displayName: artist.displayName } });
  const heroH = Math.round(width * 1.05);
  const area = artist.jurisdiction?.name || null;
  const vChip = !area ? visitorChip(artist) : null;
  const accent = mix(t.primary, '#ffffff', 0.45);

  const stats = (
    <Text style={styles.statline}>
      <Text style={styles.b}>{fmt(artist.totalPlays)}</Text> plays · <Text style={styles.b}>{fmt(followerCount)}</Text> {followerCount === 1 ? 'follower' : 'followers'} · <Text style={styles.b}>{fmt(artist.score)}</Text> score
    </Text>
  );

  return (
    <View style={styles.root}>
      <FollowBar bar={bar} backdrop={artistPhoto}>
        <Pressable onPress={bar.scrollToTop} style={styles.fbWho} accessibilityLabel={`Back to the top of ${name}`}>
          <Art uri={artistPhoto} style={styles.fbAvatar} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.fbName} numberOfLines={1}>{name}</Text>
            {playingThem && isPlaying ? (
              <View style={styles.fbLine}><Eq on /><Text style={styles.fbSub} numberOfLines={1}>Playing · {currentMedia?.title}</Text></View>
            ) : !!barRank && <Text style={styles.fbSub} numberOfLines={1}>{barRank}</Text>}
          </View>
        </Pressable>
        {showActions && <Pressable onPress={handleVote} style={styles.fbVote}><VoteIcon size={16} color="#fff" /><Text style={styles.fbVoteText}>Vote</Text></Pressable>}
        {bar.docked && (
          <Pressable onPress={() => (playingThem ? togglePlayPause() : playCatalog())} disabled={!catalog.length && !playingThem} style={[styles.fbPlay, { backgroundColor: t.primary }]} accessibilityLabel={playingThem && isPlaying ? 'Pause' : `Play all of ${name}'s songs`}>
            {playingThem && isPlaying ? <PauseFill size={16} /> : <PlayFill size={17} />}
          </Pressable>
        )}
      </FollowBar>

      <Animated.ScrollView ref={bar.scrollRef} onScroll={bar.onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: lift + 120 }}>
        {/* ===== HERO ===== */}
        <View style={{ height: heroH }} onLayout={bar.titleLayout}>
          <Art uri={artistPhoto} style={StyleSheet.absoluteFill} letter={name.charAt(0).toUpperCase()} />
          <LinearGradient colors={['rgba(7,9,15,0.45)', 'transparent', 'rgba(7,9,15,0.2)', '#07090f']} locations={[0, 0.25, 0.6, 1]} style={StyleSheet.absoluteFill} />
          <View style={styles.heroTop}>
            <Pressable onPress={goBack} style={styles.circGlass} accessibilityLabel="Back"><ArrowLeft size={20} color="#fff" /></Pressable>
            <Pressable onPress={share} style={styles.circGlass} accessibilityLabel={`Share ${name}`}><ShareGlyph /></Pressable>
          </View>
          <View style={styles.heroContent}>
            <View style={styles.chips}>
              {area && (
                <Pressable onPress={() => openScreen('Jurisdiction', { jurisdictionName: area, jurisdictionId: artist.jurisdiction?.jurisdictionId })} style={styles.chip}>
                  <PinGlyph /><Text style={styles.chipText}>{area}</Text>
                </Pressable>
              )}
              {!!vChip && <View style={styles.chip}><PinGlyph /><Text style={styles.chipText}>{vChip}</Text></View>}
              {hasRank && (
                <View style={[styles.chip, { backgroundColor: t.soft, borderColor: t.border }]}>
                  <Text style={styles.chipText}>#{standing.rank}{standingPlace ? ` in ${standingPlace}` : ''}{standing.deltaSpots > 0 ? `  ↑${standing.deltaSpots}` : ''}</Text>
                </View>
              )}
            </View>
            <Text style={[styles.heroName, name.length > 14 && { fontSize: 40, lineHeight: 44 }]} numberOfLines={2}>{name}</Text>
            {!!handleUnder(artist) && <Text style={styles.handle}>{handleUnder(artist)}</Text>}
          </View>
        </View>

        {/* ===== IDENTITY + ACTIONS ===== */}
        <View style={styles.wrap}>
          {stats}
          {!!bioText && (
            <View style={{ marginTop: 8 }}>
              <Text style={styles.teaser} numberOfLines={2}>{bioText}</Text>
              <Pressable onPress={() => goToTab('about')}><Text style={styles.linkBright}>more about {name}</Text></Pressable>
            </View>
          )}
          <View style={styles.actions} onLayout={bar.playLayout}>
            {showActions && (
              <Pressable onPress={handleFollow} style={[styles.pill, isFollowing && { backgroundColor: t.soft, borderColor: t.border }]} accessibilityState={{ selected: isFollowing }}>
                <FollowGlyph on={isFollowing} /><Text style={styles.pillText}>{isFollowing ? 'Following' : 'Follow'}</Text>
              </Pressable>
            )}
            {showActions && !isGuest && <ReleaseAlertBell artistId={artistId} artistName={name} isFollowing={isFollowing} />}
            {showActions && (
              <Pressable onPress={openSupporter} style={[styles.circ, isSupporting && { backgroundColor: t.soft, borderColor: t.border }]} accessibilityLabel={isSupporting ? `Supporting ${name}` : `Support ${name}`}>
                <SupportIcon size={21} tone={isSupporting ? 'on' : 'default'} />
              </Pressable>
            )}
            {showActions && <MessageButton iconOnly recipientId={artistId} recipientName={name} recipientPhotoUrl={artistPhoto} />}
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => playCatalog({ shuffle: true })} disabled={!catalog.length} style={[styles.bare, !catalog.length && { opacity: 0.4 }]} accessibilityLabel={`Shuffle all of ${name}'s songs`}>
              <ShuffleGlyph />
            </Pressable>
            <Pressable onPress={() => playCatalog()} disabled={!catalog.length} style={[styles.play, { backgroundColor: t.primary, shadowColor: t.primary }, !catalog.length && { opacity: 0.4 }]} accessibilityLabel={`Play all of ${name}'s songs`}>
              <PlayFill />
            </Pressable>
          </View>
          {showActions && (
            <Pressable onPress={handleVote} style={({ pressed }) => [styles.voteCard, { backgroundColor: t.primary }, pressed && { opacity: 0.9 }]}>
              <VoteIcon size={22} color="#fff" />
              <View style={{ flex: 1 }}>
                <Text style={styles.voteTitle} numberOfLines={1}>Vote for {name}</Text>
                <Text style={styles.voteSub}>Moves them up the {standingArea} rankings</Text>
              </View>
              <ChevronRight size={18} color="#fff" />
            </Pressable>
          )}
        </View>

        {/* ===== TABS ===== */}
        <View style={styles.tabs} onLayout={(e) => { tabsY.current = e.nativeEvent.layout.y; }} accessibilityRole="tablist">
          {TABS.map((x) => (
            <Pressable key={x.id} onPress={() => goToTab(x.id)} style={[styles.tab, tab === x.id && { borderBottomColor: accent }]} accessibilityRole="tab" accessibilityState={{ selected: tab === x.id }}>
              <Text style={[styles.tabText, tab === x.id && { color: '#fff' }]}>{x.label}</Text>
              {x.id === 'photos' && photos.length > 0 && <Text style={styles.tabCount}>{photos.length}</Text>}
            </Pressable>
          ))}
        </View>

        {/* ===== MUSIC ===== */}
        {tab === 'music' && (
          <View style={styles.wrap}>
            {topSong && (
              <View style={[styles.pick, pickPalette.ready && { borderColor: pickPalette.glow }]}>
                {pickPalette.ready && <LinearGradient colors={[pickPalette.rest1, 'rgba(255,255,255,0.03)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.4 }} style={StyleSheet.absoluteFill} />}
                <Pressable onPress={() => playFromSong(topSong)} style={styles.pickOpen} accessibilityLabel={`Play ${topSong.title}`}>
                  <Art uri={topSongArt} style={styles.pickArt} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.pickBadge}>Fans pick</Text>
                    <Text style={styles.pickTitle} numberOfLines={1}>{topSong.title}</Text>
                    <Text style={styles.pickMeta} numberOfLines={1}>Song · {fmt(playsOf(topSong))} plays{artist.genre?.name ? ` · ${artist.genre.name}` : ''}</Text>
                  </View>
                </Pressable>
                <Pressable onPress={() => playFromSong(topSong)} style={styles.pickPlay} accessibilityLabel={`Play ${topSong.title}`}><PlayFill size={17} color="#111" /></Pressable>
              </View>
            )}

            <View style={styles.secHead}>
              <Text style={styles.h3}>Popular</Text>
              {popularSongs.length > POPULAR_COUNT && (
                <Pressable onPress={() => setShowAllSongs((v) => !v)}><Text style={styles.link}>{showAllSongs ? 'Show less' : `See all ${popularSongs.length}`}</Text></Pressable>
              )}
            </View>
            {popularSongs.length === 0 ? <Text style={styles.empty}>No songs yet</Text> : visibleSongs.map((song, idx) => {
              const ms = menuSong(song);
              const now = !!currentMedia && (currentMedia.id === song.songId || currentMedia.songId === song.songId);
              return (
                <View key={song.songId} style={styles.track}>
                  <Pressable onPress={() => playFromSong(song)} {...songMenuLongPress(ms, (s) => setMenu({ song: s, key: Date.now() }))} style={styles.trackMain} accessibilityLabel={`Play ${song.title}`}>
                    <View style={styles.trackNum}>{now ? <Eq on={isPlaying} /> : <Text style={styles.trackNumText}>{idx + 1}</Text>}</View>
                    <Art uri={buildUrl(song.artworkUrl) || artistPhoto} style={styles.trackArt} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.trackTitle, now && { color: accent }]} numberOfLines={1}>{song.title}</Text>
                      <Text style={styles.trackPlays}>{fmt(playsOf(song))} plays</Text>
                    </View>
                  </Pressable>
                  <Pressable onPress={() => setMenu({ song: ms, key: Date.now() })} hitSlop={8} style={styles.kebab} accessibilityLabel={`More options for ${song.title}`}>
                    <KebabIcon color="rgba(255,255,255,0.7)" />
                  </Pressable>
                </View>
              );
            })}

            <ArtistStanding artistName={name} standing={standing} territory={territory} />

            {showActions && (
              <View style={styles.card}>
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <Art uri={artistPhoto} style={styles.supAvatar} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.supTitle}>Support {name}</Text>
                    <Text style={styles.supSub}>{supportSub}</Text>
                  </View>
                </View>
                <View style={styles.supActions}>
                  <Pressable onPress={openSupporter} style={[styles.pill, isSupporting && { backgroundColor: t.soft, borderColor: t.border }]}>
                    <SupportIcon size={17} tone={isSupporting ? 'on' : 'default'} /><Text style={styles.pillText}>{isSupporting ? 'Supporting' : 'Support'}</Text>
                  </Pressable>
                  <Pressable onPress={() => setShowShop(true)} style={styles.pill}><ShoppingBag size={16} color="#fff" /><Text style={styles.pillText}>Buy songs</Text></Pressable>
                </View>
              </View>
            )}

            <ArtistDiscography artistId={artistId} artistName={name} songs={songs} onShowAllSongs={() => { setShowAllSongs(true); goToTab('music'); }} />

            {earned.length > 0 && (
              <View style={{ marginTop: 26 }} accessibilityLabel={`${name} awards`}>
                <View style={styles.secHead}>
                  <View style={{ flex: 1 }}>
                    <Em style={{ fontSize: 26 }} color="#fff">Trophy case</Em>
                    <Text style={styles.caseSub}>Every award {area || 'the neighborhood'} voted to {name}. Touch a card to catch the light.</Text>
                  </View>
                  <Text style={styles.caseCount}>{fmt(totalWins)} {totalWins === 1 ? 'award' : 'awards'}</Text>
                </View>
                <View style={styles.case}>
                  {earned.map((a) => {
                    const latest = awardLatest[a.key];
                    const isSong = a.entity === 'song';
                    const when = latest ? shortPeriod(a.interval, latest.latestAwardDate) : '';
                    const title = isSong ? (latest?.songTitle || 'A winning song') : name;
                    const art = isSong ? (latest?.artworkUrl ? buildUrl(latest.artworkUrl) : null) : artistPhoto;
                    const times = a.count === 1 ? 'once' : `${fmt(a.count)} times`;
                    return (
                      <View key={a.key} style={styles.caseSlot}>
                        <FoilCard size="case" tier={tierForInterval(a.interval)} kicker={a.label} art={art} initial={String(title).trim().charAt(0).toUpperCase() || '?'}
                          title={title} footLeft={when ? `${a.count > 1 ? 'Last won' : 'Won'} ${when}` : `Won ${times}`} footRight={`×${fmt(a.count)}`} stacked={a.count > 1}
                          onPress={latest ? () => openScreen('Award', { awardId: latest.latestAwardId }) : undefined}
                          label={`${a.label}: ${title}. Won ${times}${latest?.periodLabel ? `, last for ${latest.periodLabel}` : ''}.`} />
                      </View>
                    );
                  })}
                  {!awards['artist-annual'] && (
                    <View style={styles.caseSlot}>
                      <FoilCard size="case" tier="cosmos" kicker="Artist of the Year" initial="" title="Closes Dec 31" footLeft="Not won yet" footRight="—" locked
                        onPress={() => openScreen('Vote')} label="Artist of the Year: not won yet. The race closes December 31. Vote in today's races." />
                    </View>
                  )}
                </View>
              </View>
            )}

            {photos.length > 0 && (
              <View style={{ marginTop: 26 }}>
                <View style={styles.secHead}>
                  <Text style={styles.h3}>Photos</Text>
                  <Pressable onPress={() => goToTab('photos')}><Text style={styles.link}>See all {photos.length}</Text></Pressable>
                </View>
                <View style={styles.strip}>
                  {photos.slice(0, 6).map((p, idx) => (
                    <Pressable key={p.photoId || idx} onPress={() => setLightboxIndex(idx)} style={styles.stripTile} accessibilityLabel={`Open photo ${idx + 1} of ${photos.length}`}>
                      <Image source={{ uri: buildUrl(p.photoUrl) || undefined }} style={StyleSheet.absoluteFill} />
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            <View style={{ marginTop: 24 }}><AdSlot placement="artist" /></View>
          </View>
        )}

        {/* ===== PHOTOS ===== */}
        {tab === 'photos' && (
          <View>
            {photos.length === 0 ? (
              <Text style={[styles.empty, styles.wrap]}>{isOwnProfile ? 'No photos yet. Add some from your artist dashboard.' : `${name} hasn’t posted any photos yet.`}</Text>
            ) : (
              <>
                <Text style={[styles.hint, styles.wrap]}>{photos.length} {photos.length === 1 ? 'photo' : 'photos'} · tap one to open it full screen</Text>
                <View style={styles.grid}>
                  {photos.map((p, idx) => (
                    <Pressable key={p.photoId || idx} onPress={() => setLightboxIndex(idx)} style={[styles.gridTile, { width: (width - 4) / 3 }]} accessibilityLabel={`Open photo ${idx + 1} of ${photos.length}`}>
                      <Image source={{ uri: buildUrl(p.photoUrl) || undefined }} style={StyleSheet.absoluteFill} />
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </View>
        )}

        {/* ===== ABOUT ===== */}
        {tab === 'about' && (
          <View style={styles.wrap}>
            <Art uri={aboutPhoto} style={styles.aboutImg} />
            <Text style={styles.aboutTitle}><Em style={{ fontSize: 30 }} color={accent}>About</Em> {name}</Text>
            <View style={styles.aboutStats}>
              {[[fmt(artist.totalPlays), 'Plays'], [fmt(followerCount), followerCount === 1 ? 'Follower' : 'Followers'], [fmt(artist.score), 'Score'], [fmt(totalWins), 'Awards won']].map(([v, l]) => (
                <View key={l} style={styles.stat}><Text style={styles.statV}>{v}</Text><Text style={styles.statL}>{l}</Text></View>
              ))}
            </View>
            {(area || vChip || artist.genre?.name) && (
              <View style={[styles.chips, { marginTop: 14 }]}>
                {area && <Pressable onPress={() => openScreen('Jurisdiction', { jurisdictionName: area })} style={styles.chipFlat}><PinGlyph /><Text style={styles.chipText}>{area}</Text></Pressable>}
                {!!vChip && <View style={styles.chipFlat}><PinGlyph /><Text style={styles.chipText}>{vChip}</Text></View>}
                {!!artist.genre?.name && <View style={styles.chipFlat}><Text style={styles.chipText}>{artist.genre.name}</Text></View>}
              </View>
            )}
            {isOwnProfile ? (
              <View style={{ marginTop: 18, gap: 10 }}>
                <Text style={styles.label}>Your bio</Text>
                <TextInput value={bio} onChangeText={setBio} multiline placeholder="Tell fans about yourself…" placeholderTextColor="rgba(255,255,255,0.4)" style={styles.textarea} />
                <Pressable onPress={saveBio} style={[styles.pill, { alignSelf: 'flex-start', backgroundColor: t.primary, borderColor: t.primary }]}><Text style={styles.pillText}>Save bio</Text></Pressable>
              </View>
            ) : bioParagraphs.length > 0 ? (
              <View style={{ marginTop: 18, gap: 12 }}>{bioParagraphs.map((p, i) => <Text key={i} style={styles.bio}>{p}</Text>)}</View>
            ) : (
              <Text style={[styles.empty, { marginTop: 18 }]}>{name} hasn’t written a bio yet.</Text>
            )}
            {socialLinks.length > 0 && (
              <View style={{ marginTop: 22 }}>
                <Text style={styles.h3sm}>Connect</Text>
                {socialLinks.map((sl) => (
                  <Pressable key={sl.key} onPress={() => Linking.openURL(sl.url).catch(() => {})} style={styles.social} accessibilityLabel={`${name} on ${sl.name}`}>
                    <Svg width={20} height={20} viewBox="0 0 24 24"><Path d={SOCIAL_PATHS[sl.key]} fill="#fff" /></Svg>
                    <Text style={styles.socialName}>{sl.name}</Text>
                    <ChevronRight size={16} color="rgba(255,255,255,0.6)" />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )}
      </Animated.ScrollView>

      <VotingWizard
        visible={showVotingWizard}
        onClose={() => setShowVotingWizard(false)}
        onVoteSuccess={() => setShowVotingWizard(false)}
        nominee={selectedNominee}
        userId={userId || ''}
        filters={{
          selectedGenre: artist.genre?.name?.toLowerCase().replace('/', '-') || 'unknown',
          selectedType: 'artist',
          selectedInterval: 'daily',
          selectedJurisdiction: artist.jurisdiction?.name?.toLowerCase().replace(' ', '-') || 'unknown',
        } as any}
      />

      {/* Support: make them your supported artist */}
      <Sheet visible={showSupporter} onClose={() => setShowSupporter(false)} title={`Support ${name}`}>
        {supporterResult ? (
          <View style={styles.supState}>
            <View style={[styles.supIcon, { backgroundColor: t.soft }]}>{supporterResult.status === 'pending' ? <Clock size={26} color="#fff" /> : <Check size={26} color="#fff" />}</View>
            <Text style={styles.supStateTitle}>
              {supporterResult.status === 'immediate' ? `You’re now supporting ${name}` : supporterResult.status === 'pending' ? 'Locked in' : 'Queued switch cancelled'}
            </Text>
            <Text style={styles.supStateSub}>
              {supporterResult.status === 'immediate' ? 'Your listening backs them from this moment on.'
                : supporterResult.status === 'pending' ? `You’ll switch to ${name} on ${formatEffective(supporterResult.effectiveDate)}. Until then your current pick keeps your backing.`
                  : `You’re staying with ${name}.`}
            </Text>
            <Pressable onPress={() => setShowSupporter(false)} style={[styles.bigBtn, { backgroundColor: t.primary }]}><Text style={styles.bigBtnText}>Done</Text></Pressable>
          </View>
        ) : isSupporting ? (
          <View style={styles.supState}>
            <View style={[styles.supIcon, { backgroundColor: t.soft }]}><SupportIcon size={24} tone="on" /></View>
            <Text style={styles.supStateTitle}>{name} is your supported artist</Text>
            <Text style={styles.supStateSub}>Every stream you play on Unis puts weight behind them.</Text>
            <Pressable onPress={() => setShowSupporter(false)} style={[styles.bigBtn, { backgroundColor: t.primary }]}><Text style={styles.bigBtnText}>Done</Text></Pressable>
          </View>
        ) : (
          <View style={styles.supState}>
            <Art uri={artistPhoto} style={styles.supPhoto} />
            <Text style={styles.supStateTitle}>Make {name} your supported artist?</Text>
            <Text style={styles.supStateSub}>
              {isFirstPick ? 'Your first pick takes effect right away — your listening on Unis backs them directly.'
                : `You already support another artist. Switches take effect at the start of next month, so ${name} becomes your pick on the 1st.`}
            </Text>
            {!!supporterError && <Text style={styles.supError}>{supporterError}</Text>}
            <Pressable onPress={confirmSupporter} disabled={supporterBusy} style={[styles.bigBtn, { backgroundColor: t.primary }, supporterBusy && { opacity: 0.6 }]}>
              <SupportIcon size={15} tone="on" /><Text style={styles.bigBtnText}>{supporterBusy ? 'Saving…' : (isFirstPick ? 'Support them' : 'Switch to them')}</Text>
            </Pressable>
            <Pressable onPress={() => setShowSupporter(false)} disabled={supporterBusy} style={styles.ghostBtn}><Text style={styles.bigBtnText}>Not now</Text></Pressable>
          </View>
        )}
      </Sheet>

      {/* Shop: their downloadable songs */}
      <Sheet visible={showShop} onClose={() => setShowShop(false)} title={`${name}’s Shop`}>
        {songs.filter((s) => s.downloadPolicy !== 'unavailable').length === 0 ? (
          <View style={styles.supState}>
            <View style={[styles.supIcon, { backgroundColor: t.soft }]}><ShoppingBag size={24} color="#fff" /></View>
            <Text style={styles.supStateSub}>Nothing for sale yet — {name} hasn’t put any songs up for download. Check back soon.</Text>
            <Pressable onPress={() => setShowShop(false)} style={[styles.bigBtn, { backgroundColor: t.primary }]}><Text style={styles.bigBtnText}>Got it</Text></Pressable>
          </View>
        ) : songs.filter((s) => s.downloadPolicy !== 'unavailable').map((song) => (
          <Pressable key={song.songId} onPress={() => { setShowShop(false); setShopSong(song); }} style={styles.shopRow}>
            <Art uri={buildUrl(song.artworkUrl)} style={styles.shopArt} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.trackTitle} numberOfLines={1}>{song.title}</Text>
              <Text style={styles.trackPlays}>{fmt(playsOf(song))} plays</Text>
            </View>
            <Text style={[styles.price, song.downloadPolicy === 'paid' && { color: accent }]}>{formatSongPrice(song)}</Text>
          </Pressable>
        ))}
      </Sheet>

      <DownloadModal
        isOpen={Boolean(shopSong)}
        onClose={() => setShopSong(null)}
        song={shopSong ? { id: shopSong.songId, title: shopSong.title || 'Untitled', artist: name, artworkUrl: buildUrl(shopSong.artworkUrl) || artistPhoto, fileName: `${name} - ${shopSong.title || 'Track'}.mp3` } : {}}
      />
      <PhotoLightbox photos={photos} index={lightboxIndex} artistName={name} onClose={() => setLightboxIndex(null)} />
      {menu && (
        <SongMenu key={menu.key} song={menu.song} onClose={() => setMenu(null)} onPlayNow={(track) => requestPlayCollection({ tracks: [track], title: track.title })} isGuest={isGuest} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  center: { alignItems: 'center', justifyContent: 'center' },
  b: { fontWeight: '800', color: '#fff' },
  empty: { color: 'rgba(255,255,255,0.65)', fontSize: 14.5, paddingVertical: 10 },
  back: { position: 'absolute', top: 12, left: 12 },
  heroTop: { position: 'absolute', top: 12, left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  circGlass: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(7,9,15,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  heroContent: { position: 'absolute', left: 18, right: 18, bottom: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(7,9,15,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  chipFlat: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  chipText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  heroName: { color: '#fff', fontSize: 50, lineHeight: 54, fontWeight: '800', letterSpacing: -1.5 },
  handle: { color: 'rgba(255,255,255,0.7)', fontSize: 14.5, marginTop: 2 },
  wrap: { paddingHorizontal: 16 },
  statline: { color: 'rgba(255,255,255,0.72)', fontSize: 14, marginTop: 4 },
  teaser: { color: 'rgba(255,255,255,0.78)', fontSize: 14, lineHeight: 20 },
  linkBright: { color: '#fff', fontSize: 13.5, fontWeight: '800', marginTop: 4, textDecorationLine: 'underline' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, marginBottom: 14 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 42, paddingHorizontal: 16, borderRadius: 21, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(255,255,255,0.06)' },
  pillText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  circ: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.07)' },
  bare: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  play: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  voteCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, marginBottom: 8 },
  voteTitle: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  voteSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, marginTop: 2 },
  tabs: { flexDirection: 'row', gap: 22, paddingHorizontal: 16, marginTop: 12, marginBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.14)' },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabText: { color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '800' },
  tabCount: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '700' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)', overflow: 'hidden', marginBottom: 18 },
  pickOpen: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pickArt: { width: 72, height: 72, borderRadius: 10 },
  pickBadge: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  pickTitle: { color: '#fff', fontSize: 18, fontWeight: '800', marginTop: 2 },
  pickMeta: { color: 'rgba(255,255,255,0.65)', fontSize: 12.5, marginTop: 2 },
  pickPlay: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  secHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, marginBottom: 8 },
  h3: { color: '#fff', fontSize: 20, fontWeight: '800' },
  h3sm: { color: '#fff', fontSize: 17, fontWeight: '800', marginBottom: 6 },
  link: { color: 'rgba(255,255,255,0.75)', fontSize: 13.5, fontWeight: '700' },
  track: { flexDirection: 'row', alignItems: 'center', borderRadius: 12 },
  trackMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  trackNum: { width: 20, alignItems: 'center' },
  trackNumText: { color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '800' },
  trackArt: { width: 48, height: 48, borderRadius: 6 },
  trackTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  trackPlays: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, marginTop: 2 },
  kebab: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  card: { padding: 16, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', marginTop: 18 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  seg: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  segBtn: { paddingHorizontal: 14, height: 28, borderRadius: 999, justifyContent: 'center' },
  segOn: { backgroundColor: '#fff' },
  segText: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, fontWeight: '700' },
  standHead: { color: 'rgba(255,255,255,0.8)', fontSize: 16, fontWeight: '700', marginTop: 4 },
  standNum: { color: '#fff', fontSize: 34, fontWeight: '800', letterSpacing: -1 },
  standMove: { color: 'rgba(255,255,255,0.62)', fontSize: 13, marginTop: 4, marginBottom: 8, lineHeight: 18 },
  standRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingHorizontal: 10, borderRadius: 10 },
  standPlace: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  standGenre: { color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 1 },
  standRank: { color: '#fff', fontSize: 16, fontWeight: '800' },
  supAvatar: { width: 48, height: 48, borderRadius: 24 },
  supTitle: { color: '#fff', fontSize: 16.5, fontWeight: '800' },
  supSub: { color: 'rgba(255,255,255,0.65)', fontSize: 13, lineHeight: 18, marginTop: 2 },
  supActions: { flexDirection: 'row', gap: 10, marginTop: 14, flexWrap: 'wrap' },
  caseSub: { color: 'rgba(255,255,255,0.62)', fontSize: 13, lineHeight: 18, marginTop: 4 },
  caseCount: { color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '700' },
  case: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 6 },
  caseSlot: { width: '47.5%' },
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  stripTile: { width: '32.6%', aspectRatio: 1, borderRadius: 8, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)' },
  hint: { color: 'rgba(255,255,255,0.6)', fontSize: 13, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 2 },
  gridTile: { aspectRatio: 1, backgroundColor: 'rgba(255,255,255,0.06)', overflow: 'hidden' },
  aboutImg: { width: '100%', height: 260, borderRadius: 18 },
  aboutTitle: { color: '#fff', fontSize: 28, fontWeight: '800', marginTop: 18 },
  aboutStats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  stat: { width: '47.5%', padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)' },
  statV: { color: '#fff', fontSize: 20, fontWeight: '800' },
  statL: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 2 },
  label: { color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  textarea: { minHeight: 160, color: '#fff', fontSize: 15, lineHeight: 21, padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', textAlignVertical: 'top' },
  bio: { color: 'rgba(255,255,255,0.85)', fontSize: 15.5, lineHeight: 23 },
  social: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.12)' },
  socialName: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '700' },
  supState: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  supIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  supPhoto: { width: 96, height: 96, borderRadius: 48 },
  supStateTitle: { color: '#fff', fontSize: 19, fontWeight: '800', textAlign: 'center' },
  supStateSub: { color: 'rgba(255,255,255,0.7)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  supError: { color: '#ff8a8a', fontSize: 13.5, textAlign: 'center' },
  bigBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'stretch', height: 48, borderRadius: 24, marginTop: 6 },
  ghostBtn: { alignSelf: 'stretch', height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  bigBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  shopRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  shopArt: { width: 48, height: 48, borderRadius: 8 },
  price: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  fbWho: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  fbAvatar: { width: 36, height: 36, borderRadius: 18 },
  fbName: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  fbLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fbSub: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  fbVote: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)' },
  fbVoteText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  fbPlay: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
