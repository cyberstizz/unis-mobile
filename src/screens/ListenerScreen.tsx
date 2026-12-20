// src/screens/ListenerScreen.tsx — mobile port of web src/ListenerPage.jsx
// (Scout, Sketch, Ship, Dec 2026). Route 'Listener' { userId }. Artists are
// sent to their artist screen.
//
// Only real things, and a section with nothing in it is left out:
//   Hero        photo ringed in the level's colour, place, name, bio, counts;
//               Follow (reads whether you already follow), Message, Share, ⋯
//   Backing     the artist they back, with play
//   Top four    four songs they pin (from any song's ⋯ menu). They can hide
//               it here or in Settings › Privacy; hidden = only they see it.
//   Called it   songs they were a First fan on that went on to win
//   Playlists   their public playlists
//   Votes       only when "Show vote history" is on (always, to the owner)
//   Photos, About
// On your own profile a bar says this is how others see it, and short steps
// offer what's still missing.
//
// Data: GET /v1/users/profile/{id} and GET /v1/users/{id}/listener-profile.
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { ArrowLeft, ChevronLeft, ChevronRight, Eye, MoreHorizontal, Pin, User, X } from 'lucide-react-native';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { useAuth } from '../context/AuthContext';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { usePlayer } from '../context/PlayerContext';
import useArtworkPalette from '../hooks/useArtworkPalette';
import { isVisitor, visitorPlace } from '../utils/visitor';
import { openShareSheet } from '../utils/shareCode';
import { nameOf } from '../utils/displayName';
import { WEB_ORIGIN } from '../config/links';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import ProfilePhotos from '../components/ProfilePhotos';
import MessageButton from '../components/MessageButton';
import Sheet from '../components/ui/Sheet';
import UnisLoader from '../components/UnisLoader';
import { SERIF } from '../components/ui/kit';

const TOP_FOUR = 4;
const VOTES_SHOWN = 5;
const LEVELS = ['silver', 'gold', 'platinum', 'diamond'];
const LEVEL_COLORS: Record<string, [string, string]> = { silver: ['#e2e6ee', '#8a93a6'], gold: ['#ffd36e', '#c4901f'], platinum: ['#d9f1ff', '#7fb3d9'], diamond: ['#c3f3ff', '#7a6cff'] };
const INTERVAL_WORD: Record<string, string> = { daily: 'day', weekly: 'week', monthly: 'month', quarterly: 'quarter', midterm: 'midterm', annual: 'year' };
const periodWord = (name: any) => INTERVAL_WORD[String(name || '').toLowerCase()] || null;
const fmtCount = (n: any) => {
  const v = Number(n) || 0;
  if (v >= 10000) return `${Math.round(v / 1000)}K`;
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return v.toLocaleString('en-US');
};
const plural = (n: number, one: string, many: string) => `${fmtCount(n)} ${n === 1 ? one : many}`;
const monthYear = (iso?: string) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
};
const shortDay = (ymd?: string) => {
  if (!ymd || ymd === 'null') return '';
  const [y, m, d] = String(ymd).split('-').map(Number);
  if (!y || !m || !d) return '';
  const day = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return day.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(y !== today.getFullYear() ? { year: 'numeric' } : {}) });
};

const SOCIAL_PATHS: Record<string, React.ReactNode> = {
  Instagram: <><Rect x={3} y={3} width={18} height={18} rx={5} stroke="#fff" strokeWidth={2} fill="none" /><Circle cx={12} cy={12} r={4} stroke="#fff" strokeWidth={2} fill="none" /></>,
  X: <Path d="M18 2h3l-7 8 8 12h-6l-5-7-5 7H0l8-9L0 2h6l4 6 5-6z" fill="#fff" />,
  TikTok: <Path d="M14 3v10.5a3.5 3.5 0 1 1-3-3.46M14 5.5A4.5 4.5 0 0 0 19 9" stroke="#fff" strokeWidth={2} fill="none" strokeLinecap="round" />,
  YouTube: <><Rect x={2.5} y={5} width={19} height={14} rx={4} stroke="#fff" strokeWidth={2} fill="none" /><Path d="M10 9.5v5l4.5-2.5z" fill="#fff" /></>,
};

const Cover: React.FC<{ src?: string | null; label: string; size: number; round?: boolean; radius?: number }> = ({ src, label, size, round, radius = 10 }) => {
  const t = useUnisTheme();
  const [broken, setBroken] = useState(false);
  const url = buildUrl(src);
  const shape = { width: size, height: size, borderRadius: round ? size / 2 : radius };
  if (!url || broken) return <View style={[shape, styles.center, { backgroundColor: mix(t.primary, '#07090f', 0.35) }]}><Text style={[styles.initial, { fontSize: size * 0.36 }]}>{(label || '?').trim().charAt(0).toUpperCase()}</Text></View>;
  return <Image source={{ uri: url }} style={shape} onError={() => setBroken(true)} />;
};
const Mosaic: React.FC<{ playlist: any; size: number }> = ({ playlist, size }) => {
  if (playlist.coverImageUrl) return <Cover src={playlist.coverImageUrl} label={playlist.name} size={size} />;
  const tiles = (playlist.firstFourArtworks || []).map(buildUrl).filter(Boolean) as string[];
  if (tiles.length < 2) return <Cover src={tiles[0]} label={playlist.name} size={size} />;
  return (
    <View style={{ width: size, height: size, borderRadius: 10, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap', backgroundColor: 'rgba(255,255,255,0.06)' }}>
      {[0, 1, 2, 3].map((i) => (tiles[i] ? <Image key={i} source={{ uri: tiles[i] }} style={{ width: size / 2, height: size / 2 }} /> : <View key={i} style={{ width: size / 2, height: size / 2 }} />))}
    </View>
  );
};
const Section: React.FC<{ title: string; aside?: React.ReactNode; children: React.ReactNode }> = ({ title, aside, children }) => (
  <View style={styles.sec}>
    <View style={styles.secHead}><Text style={styles.h2}>{title}</Text>{aside}</View>
    {children}
  </View>
);

export default function ListenerScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const userId: string = route.params?.userId;
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const lift = useBottomBarLift();
  const { width } = useWindowDimensions();
  const feedback = useFeedback();
  const { user: authUser, isGuest } = useAuth();
  const { requestPlay } = usePlayer();

  const [user, setUser] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [following, setFollowing] = useState(false);
  const [followers, setFollowers] = useState(0);
  const [four, setFour] = useState<any[]>([]);
  const [fourShown, setFourShown] = useState(true);
  const [editingFour, setEditingFour] = useState(false);
  const [savingFour, setSavingFour] = useState(false);
  const [allVotes, setAllVotes] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const isSelf = Boolean((authUser as any)?.userId && String((authUser as any).userId) === String(userId));

  useEffect(() => {
    let cancelled = false;
    if (!refreshing) setStatus('loading');
    setEditingFour(false);
    setAllVotes(false);
    (async () => {
      try {
        const profRes = await axiosInstance.get(`/v1/users/profile/${userId}`);
        if (cancelled) return;
        const u = profRes.data || {};
        if (u.role === 'artist') { nav.replace ? nav.replace('Artist', { artistId: userId }) : openScreen('Artist', { artistId: userId }); return; }
        const lpRes = await axiosInstance.get(`/v1/users/${userId}/listener-profile`);
        if (cancelled) return;
        const d = lpRes.data || {};
        setUser(u);
        setData(d);
        setFollowing(Boolean(d.isFollowing));
        setFollowers(Number(d.followers) || 0);
        setFour(d.topFour?.songs || []);
        setFourShown(d.topFour ? d.topFour.shown !== false : false);
        setStatus('ready');
      } catch (err: any) {
        if (cancelled) return;
        console.error('[ListenerScreen] load failed:', err?.message || err);
        setStatus(err?.response?.status === 404 ? 'missing' : 'error');
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    })();
    return () => { cancelled = true; };
  }, [userId, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const photo = buildUrl(user?.photoUrl);
  const palette = useArtworkPalette(photo);
  const name = user?.username || 'this listener';

  const toggleFollow = useCallback(async () => {
    if (isGuest || !authUser) { feedback.info('Sign in to follow people.'); return; }
    const next = !following;
    setFollowing(next);
    setFollowers((n) => Math.max(0, n + (next ? 1 : -1)));
    try {
      if (next) await axiosInstance.post(`/v1/users/${userId}/follow`); else await axiosInstance.delete(`/v1/users/${userId}/follow`);
      feedback.success(next ? `Following ${name}` : `Unfollowed ${name}`, { id: 'listener-follow' });
    } catch (err) {
      setFollowing(!next);
      setFollowers((n) => Math.max(0, n + (next ? -1 : 1)));
      feedback.error(errorMessage(err, next ? `Couldn't follow ${name}. Try again.` : `Couldn't unfollow ${name}. Try again.`));
    }
  }, [isGuest, authUser, following, userId, name, feedback]);

  const share = () => {
    setMoreOpen(false);
    openShareSheet({ kind: 'user', id: userId, title: name, subtitle: user?.jurisdiction?.name || visitorPlace(user) || 'Listener on Unis', artUrl: photo || null, round: true } as any);
  };
  const copyLink = async () => {
    setMoreOpen(false);
    const url = `${WEB_ORIGIN}/user/${userId}`;
    try { await Clipboard.setStringAsync(url); feedback.success('Link copied'); } catch { feedback.info(`Copy this link: ${url}`); }
  };
  const block = async () => {
    setMoreOpen(false);
    if (isGuest || !authUser) return;
    const ok = await (feedback as any).confirm({ title: `Block ${name}?`, message: "They won't be able to message you. You can unblock them in your message settings.", confirmLabel: 'Block', danger: true });
    if (!ok) return;
    try {
      await axiosInstance.post(`/v1/users/${userId}/block`);
      feedback.success(`${name} is blocked — they can't message you`);
    } catch (err) {
      feedback.error(errorMessage(err, `Couldn't block ${name}. Try again.`));
    }
  };
  const playBacked = async () => {
    const a = data?.supporting;
    if (!a) return;
    try {
      const res = await axiosInstance.get(`/v1/users/${a.userId}/default-song`);
      const s = res.data || {};
      const url = buildUrl(s.fileUrl);
      if (!url) throw new Error('no song');
      const art = buildUrl(s.artworkUrl) || buildUrl(a.photoUrl);
      requestPlay({ type: 'song', id: s.songId, songId: s.songId, url, fileUrl: url, title: s.title, artist: nameOf(a), artistId: a.userId, artwork: art, artworkUrl: art, source: 'listener-profile' } as any);
    } catch (err: any) {
      console.error('[ListenerScreen] backed artist play failed:', err?.message || err);
      feedback.error(`${nameOf(a)} has nothing to play right now.`);
    }
  };
  const saveFour = async (next: any[], message?: string) => {
    const prev = four;
    setFour(next);
    setSavingFour(true);
    try {
      const res = await axiosInstance.put('/v1/users/me/top-four', { songIds: next.map((s) => s.songId) });
      if (Array.isArray(res.data?.songs)) setFour(res.data.songs);
      if (message) feedback.success(message, { id: 'top-four' });
    } catch (err) {
      setFour(prev);
      feedback.error(errorMessage(err, "Your top four didn't save. Try again."), { id: 'top-four' });
    } finally {
      setSavingFour(false);
    }
  };
  const removeFromFour = (i: number) => saveFour(four.filter((_, k) => k !== i), `Removed “${four[i].title}” from your top four`);
  const moveInFour = (i: number, dir: number) => {
    const j = i + dir;
    if (j < 0 || j >= four.length) return;
    const next = [...four];
    [next[i], next[j]] = [next[j], next[i]];
    saveFour(next);
  };
  const toggleFourShown = async () => {
    const next = !fourShown;
    setFourShown(next);
    try {
      await axiosInstance.patch(`/v1/users/${userId}/preferences`, { showTopFour: next });
      feedback.success(next ? 'Your top four is on your profile' : 'Your top four is hidden. Only you can see it', { id: 'top-four-shown' });
    } catch (err) {
      setFourShown(!next);
      feedback.error(errorMessage(err, "That didn't save. Try again."), { id: 'top-four-shown' });
    }
  };
  const goBack = () => (nav.canGoBack() ? nav.goBack() : openScreen('HomeMain'));

  if (status === 'loading') return <View style={[styles.root, styles.center]}><UnisLoader label="Loading profile" /></View>;
  if (status !== 'ready' || !user || !data) {
    return (
      <View style={[styles.root, styles.center, { padding: 24, gap: 10 }]}>
        <View style={[styles.goneIcon, { backgroundColor: rgba(t.primary, 0.35) }]}><User size={24} color="#fff" /></View>
        <Text style={styles.goneTitle}>{status === 'missing' ? "This profile isn't here" : "This profile didn't load"}</Text>
        <Text style={styles.muted}>{status === 'missing' ? 'The account may have been deleted, or the link is wrong.' : 'Check your connection and try again.'}</Text>
        {status === 'missing'
          ? <Pressable onPress={() => openScreen('Discover')} style={styles.btn}><Text style={styles.btnText}>Go to Discover</Text></Pressable>
          : <Pressable onPress={() => setReload((n) => n + 1)} style={styles.btn}><Text style={styles.btnText}>Try again</Text></Pressable>}
      </View>
    );
  }

  const level = LEVELS.includes(String(user.level || '').toLowerCase()) ? String(user.level).toLowerCase() : 'silver';
  const visitor = isVisitor(user);
  const place = user.jurisdiction?.name || visitorPlace(user);
  const votesCast = Number(user.totalVotes) || 0;
  const since = monthYear(user.createdAt);
  const supporting = data.supporting;
  const calledIt: any[] = data.calledIt || [];
  const playlists: any[] = data.playlists || [];
  const votes: any[] = data.votes?.items || [];
  const votesShared = Boolean(data.votes?.shared);
  const showFour = data.topFour != null && (four.length > 0 || isSelf);
  const shownVotes = allVotes ? votes : votes.slice(0, VOTES_SHOWN);
  const socials = [
    user.instagramUrl && { label: 'Instagram', url: user.instagramUrl },
    user.twitterUrl && { label: 'X', url: user.twitterUrl },
    user.tiktokUrl && { label: 'TikTok', url: user.tiktokUrl },
    user.youtubeUrl && { label: 'YouTube', url: user.youtubeUrl },
  ].filter(Boolean) as { label: string; url: string }[];
  const aboutBits = [place, since && `On Unis since ${since}`, Number(user.score) > 0 && `${fmtCount(user.score)} points`].filter(Boolean) as string[];
  const nothingYet = !supporting && four.length === 0 && !calledIt.length && !playlists.length && !votes.length;
  const todo = isSelf ? [
    !supporting && { key: 'back', label: 'Back an artist', to: 'Profile' },
    four.length === 0 && { key: 'four', label: 'Pin your top four', hint: 'From any song’s ⋯ menu' },
    playlists.length === 0 && { key: 'playlist', label: 'Make a public playlist', to: 'Playlists' },
    (!user.bio || !photo) && { key: 'bio', label: 'Add a photo and bio', to: 'Profile' },
  ].filter(Boolean) as any[] : [];
  const glow = palette.ready ? palette.glow : t.primary;
  const deep = palette.ready ? palette.deep : '#0c1018';
  const ring = LEVEL_COLORS[level];
  const fourW = (width - 32 - 24) / 4;

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: lift + 120 }} refreshControl={<RefreshControl refreshing={refreshing} tintColor="#fff" onRefresh={() => { setRefreshing(true); setReload((n) => n + 1); }} />}>
        {/* HERO */}
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 18 }}>
          <LinearGradient colors={[rgba(glow, 0.55), rgba(deep, 0.85), '#07090f']} locations={[0, 0.6, 1]} style={StyleSheet.absoluteFill} />
          <Pressable onPress={goBack} style={styles.back} accessibilityLabel="Back"><ArrowLeft size={20} color="#fff" /></Pressable>
          {isSelf && (
            <View style={styles.selfbar}><Eye size={16} color="#fff" /><Text style={styles.selfText}>This is how other people see your profile.</Text></View>
          )}
          <View style={{ alignItems: 'center', marginTop: 8 }}>
            <LinearGradient colors={ring} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.ring}>
              <View style={styles.ringInner}><Cover src={user.photoUrl} label={name} size={118} round /></View>
            </LinearGradient>
            <LinearGradient colors={ring} style={styles.levelChip}><Text style={styles.levelText}>{level.toUpperCase()}</Text></LinearGradient>
            <Text style={styles.eyebrow}>Listener{place ? <> · <Text style={styles.em}>{place}</Text></> : null}{visitor ? '  ·  Visitor' : ''}</Text>
            <Text style={styles.name}>{name}</Text>
            {!!user.bio && <Text style={styles.bio}>{user.bio}</Text>}
            <Text style={styles.counts}>
              <Text style={styles.b}>{fmtCount(followers)}</Text> {followers === 1 ? 'follower' : 'followers'} · <Text style={styles.b}>{fmtCount(data.following)}</Text> following
              {!visitor ? <> · <Text style={styles.b}>{fmtCount(votesCast)}</Text> {votesCast === 1 ? 'vote' : 'votes'}</> : null}
            </Text>
          </View>
          <View style={styles.actions}>
            {isSelf ? (
              <Pressable onPress={() => openScreen('Profile')} style={[styles.actBtn, { flex: 1 }]}><Text style={styles.btnText}>Edit profile</Text></Pressable>
            ) : (
              <>
                <Pressable onPress={toggleFollow} style={[styles.actBtn, { flex: 1 }, !following && { backgroundColor: '#fff', borderColor: '#fff' }]} accessibilityState={{ selected: following }}>
                  <Text style={[styles.btnText, !following && { color: '#07090f' }]}>{following ? 'Following' : 'Follow'}</Text>
                </Pressable>
                <MessageButton iconOnly recipientId={userId} recipientName={name} recipientPhotoUrl={photo} />
              </>
            )}
            <Pressable onPress={share} style={styles.iconBtn} accessibilityLabel="Share profile">
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><Path d="M12 3v12M7 8l5-5 5 5M5 14v5h14v-5" /></Svg>
            </Pressable>
            {!isSelf && <Pressable onPress={() => setMoreOpen(true)} style={styles.iconBtn} accessibilityLabel="More"><MoreHorizontal size={20} color="#fff" /></Pressable>}
          </View>
        </View>

        <View style={{ paddingHorizontal: 16 }}>
          {supporting && (
            <View style={styles.backing}>
              <Pressable onPress={() => openScreen('Artist', { artistId: supporting.userId })} style={styles.backingOpen} accessibilityLabel={`Backing ${nameOf(supporting)}`}>
                <Cover src={supporting.photoUrl} label={nameOf(supporting)} size={56} round />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.backingEyebrow}>Backing</Text>
                  <Text style={styles.backingName} numberOfLines={1}>{nameOf(supporting)}</Text>
                  {!!supporting.place && <Text style={styles.muted}>{supporting.place}</Text>}
                </View>
              </Pressable>
              <Pressable onPress={playBacked} style={[styles.play, { backgroundColor: t.primary }]} accessibilityLabel={`Play ${nameOf(supporting)}`}>
                <Svg width={16} height={16} viewBox="0 0 24 24"><Path d="M8 5.5v13l11-6.5z" fill="#fff" /></Svg>
              </Pressable>
            </View>
          )}

          {todo.length > 0 && (
            <Section title="Make it yours">
              {todo.map((x) => (x.to ? (
                <Pressable key={x.key} onPress={() => openScreen(x.to)} style={styles.todoRow}><Text style={styles.todoText}>{x.label}</Text><ChevronRight size={16} color="rgba(255,255,255,0.7)" /></Pressable>
              ) : (
                <View key={x.key} style={styles.todoRow}><Text style={styles.todoText}>{x.label}</Text><Text style={styles.hint}>{x.hint}</Text></View>
              )))}
            </Section>
          )}

          {showFour && (
            <Section title="Top four" aside={isSelf && four.length > 0 ? <Pressable onPress={() => setEditingFour((e) => !e)} disabled={savingFour}><Text style={styles.link}>{editingFour ? 'Done' : 'Edit'}</Text></Pressable> : null}>
              {isSelf && (
                <View style={styles.fourShow}>
                  <Text style={[styles.muted, { flex: 1 }]}>{fourShown ? 'Everyone can see your top four.' : 'Hidden. Only you can see your top four.'}</Text>
                  <Switch value={fourShown} onValueChange={toggleFourShown} trackColor={{ true: t.primary, false: 'rgba(255,255,255,0.2)' }} accessibilityLabel="Show my top four on my profile" />
                </View>
              )}
              <View style={[styles.four, isSelf && !fourShown && { opacity: 0.5 }]}>
                {four.map((s, i) => (
                  <View key={s.songId} style={{ width: fourW }}>
                    <Pressable onPress={() => openScreen('Song', { songId: s.songId })} accessibilityLabel={`${s.title} by ${s.artistName || 'unknown artist'}`}>
                      <Cover src={s.artworkUrl} label={s.title} size={fourW} radius={8} />
                      <Text style={styles.fourTitle} numberOfLines={1}>{s.title}</Text>
                      <Text style={styles.fourArtist} numberOfLines={1}>{s.artistName}</Text>
                    </Pressable>
                    {editingFour && (
                      <View style={styles.fourTools}>
                        <Pressable onPress={() => moveInFour(i, -1)} disabled={i === 0 || savingFour} hitSlop={4} accessibilityLabel={`Move ${s.title} left`}><ChevronLeft size={15} color={i === 0 ? 'rgba(255,255,255,0.3)' : '#fff'} /></Pressable>
                        <Pressable onPress={() => removeFromFour(i)} disabled={savingFour} hitSlop={4} accessibilityLabel={`Remove ${s.title}`}><X size={15} color="#fff" /></Pressable>
                        <Pressable onPress={() => moveInFour(i, 1)} disabled={i === four.length - 1 || savingFour} hitSlop={4} accessibilityLabel={`Move ${s.title} right`}><ChevronRight size={15} color={i === four.length - 1 ? 'rgba(255,255,255,0.3)' : '#fff'} /></Pressable>
                      </View>
                    )}
                  </View>
                ))}
                {isSelf && Array.from({ length: TOP_FOUR - four.length }).map((_, i) => (
                  <View key={`empty-${i}`} style={{ width: fourW }}>
                    <View style={[styles.fourEmpty, { width: fourW, height: fourW }]}><Pin size={18} color="rgba(255,255,255,0.6)" /></View>
                    {i === 0 && <Text style={styles.fourArtist} numberOfLines={2}>Pin from any song’s ⋯ menu</Text>}
                  </View>
                ))}
              </View>
            </Section>
          )}

          {calledIt.length > 0 && (
            <Section title="Called it" aside={<Text style={styles.muted}>{plural(calledIt.length, 'winner', 'winners')}</Text>}>
              <Text style={[styles.muted, { marginBottom: 10 }]}>Songs {isSelf ? 'you were' : 'they were'} a First fan on, before they won.</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                {calledIt.map((c) => {
                  const period = periodWord(c.win?.interval);
                  const note = [period ? `Won the ${period}` : 'Won', c.win?.place].filter(Boolean).join(' · ');
                  return (
                    <Pressable key={c.songId} onPress={() => openScreen('Song', { songId: c.songId })} style={{ width: 130 }}>
                      <View>
                        <Cover src={c.artworkUrl} label={c.title} size={130} />
                        <View style={styles.stamp}><Text style={styles.stampText}>♛ Called it</Text></View>
                      </View>
                      <Text style={styles.cardTitle} numberOfLines={1}>{c.title}</Text>
                      <Text style={styles.cardSub} numberOfLines={1}>{note}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Section>
          )}

          {playlists.length > 0 && (
            <Section title="Playlists">
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                {playlists.map((p) => (
                  <Pressable key={p.playlistId} onPress={() => openScreen('Playlist', { playlistId: p.playlistId })} style={{ width: 130 }}>
                    <Mosaic playlist={p} size={130} />
                    <Text style={styles.cardTitle} numberOfLines={1}>{p.name}</Text>
                    <Text style={styles.cardSub}>{plural(p.songCount || 0, 'song', 'songs')}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </Section>
          )}

          {votes.length > 0 && (
            <Section title="Votes" aside={votes.length > VOTES_SHOWN ? <Pressable onPress={() => setAllVotes((a) => !a)}><Text style={styles.link}>{allVotes ? 'Show less' : 'Show all'}</Text></Pressable> : null}>
              {isSelf && (
                <Text style={[styles.muted, { marginBottom: 8 }]}>
                  {votesShared ? 'Everyone can see these. Change it in ' : 'Only you can see these. Turn on Show vote history in '}
                  <Text style={styles.link} onPress={() => openScreen('Profile')}>Settings</Text>.
                </Text>
              )}
              {shownVotes.map((v) => {
                const period = periodWord(v.interval);
                const what = v.targetType === 'artist' ? 'Artist' : 'Song';
                const race = [period ? `${what} of the ${period}` : what, v.place].filter(Boolean).join(' · ');
                return (
                  <Pressable key={v.voteId} onPress={() => openScreen(v.targetType === 'artist' ? 'Artist' : 'Song', v.targetType === 'artist' ? { artistId: v.targetId } : { songId: v.targetId })} style={styles.vote}>
                    <Cover src={v.image} label={v.name} size={44} round={v.targetType === 'artist'} radius={6} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.voteName} numberOfLines={1}>{v.name}</Text>
                      <Text style={styles.cardSub} numberOfLines={1}>{race}</Text>
                    </View>
                    <Text style={styles.cardSub}>{shortDay(v.date)}</Text>
                  </Pressable>
                );
              })}
            </Section>
          )}

          {!isSelf && nothingYet && <Text style={[styles.muted, { marginTop: 18, textAlign: 'center' }]}>{name} is just getting started. Their playlists and the artist they back will show here.</Text>}

          <View style={{ marginTop: 22 }}>
            <ProfilePhotos ownerId={userId} ownerName={name} ownerAvatar={photo} isSelf={isSelf} />
          </View>

          {(aboutBits.length > 0 || socials.length > 0) && (
            <Section title="About">
              {aboutBits.length > 0 && <Text style={styles.muted}>{aboutBits.join(' · ')}</Text>}
              {socials.length > 0 && (
                <View style={styles.socials}>
                  {socials.map((s) => (
                    <Pressable key={s.label} onPress={() => Linking.openURL(s.url).catch(() => {})} style={styles.social} accessibilityLabel={s.label}>
                      <Svg width={18} height={18} viewBox="0 0 24 24">{SOCIAL_PATHS[s.label]}</Svg>
                    </Pressable>
                  ))}
                </View>
              )}
            </Section>
          )}
        </View>
      </ScrollView>

      <Sheet visible={moreOpen} onClose={() => setMoreOpen(false)} title={name}>
        <View style={{ gap: 4 }}>
          <Pressable onPress={copyLink} style={styles.menuRow}><Text style={styles.menuText}>Copy link</Text></Pressable>
          <Pressable onPress={block} style={styles.menuRow}><Text style={[styles.menuText, { color: '#ff6b6b' }]}>Block {name}</Text></Pressable>
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  center: { alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#fff', fontWeight: '800' },
  b: { color: '#fff', fontWeight: '800' },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  muted: { color: 'rgba(255,255,255,0.65)', fontSize: 13.5, lineHeight: 19 },
  goneIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  goneTitle: { color: '#fff', fontSize: 19, fontWeight: '800', textAlign: 'center' },
  btn: { height: 46, paddingHorizontal: 18, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)', marginTop: 6 },
  btnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(7,9,15,0.45)' },
  selfbar: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)', marginTop: 10 },
  selfText: { color: '#fff', fontSize: 13, fontWeight: '600', flex: 1 },
  ring: { width: 132, height: 132, borderRadius: 66, padding: 4 },
  ringInner: { flex: 1, borderRadius: 64, padding: 3, backgroundColor: '#07090f', alignItems: 'center', justifyContent: 'center' },
  levelChip: { marginTop: -12, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  levelText: { color: '#07090f', fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  eyebrow: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '700', marginTop: 12 },
  name: { color: '#fff', fontSize: 32, fontWeight: '800', marginTop: 2, textAlign: 'center' },
  bio: { color: 'rgba(255,255,255,0.8)', fontSize: 14.5, lineHeight: 21, marginTop: 6, textAlign: 'center' },
  counts: { color: 'rgba(255,255,255,0.7)', fontSize: 13.5, marginTop: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  actBtn: { height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', backgroundColor: 'rgba(255,255,255,0.06)' },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  backing: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.06)', marginTop: 4 },
  backingOpen: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  backingEyebrow: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
  backingName: { color: '#fff', fontSize: 16.5, fontWeight: '800' },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingLeft: 2 },
  sec: { marginTop: 26 },
  secHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  h2: { color: '#fff', fontSize: 20, fontWeight: '800' },
  link: { color: '#fff', fontSize: 13.5, fontWeight: '700', textDecorationLine: 'underline' },
  todoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.12)' },
  todoText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  hint: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5 },
  fourShow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  four: { flexDirection: 'row', gap: 8 },
  fourTitle: { color: '#fff', fontSize: 12.5, fontWeight: '800', marginTop: 6 },
  fourArtist: { color: 'rgba(255,255,255,0.6)', fontSize: 11.5 },
  fourTools: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6, paddingHorizontal: 2 },
  fourEmpty: { borderRadius: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  stamp: { position: 'absolute', left: 6, bottom: 6, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: 'rgba(245,196,81,0.9)' },
  stampText: { color: '#1c1404', fontSize: 10.5, fontWeight: '900' },
  cardTitle: { color: '#fff', fontSize: 13.5, fontWeight: '800', marginTop: 8 },
  cardSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 2 },
  vote: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  voteName: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  socials: { flexDirection: 'row', gap: 10, marginTop: 12 },
  social: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  menuRow: { height: 50, borderRadius: 12, paddingHorizontal: 12, justifyContent: 'center' },
  menuText: { color: '#fff', fontSize: 15.5, fontWeight: '700' },
});
