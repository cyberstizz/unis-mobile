// src/screens/LastWonNotification.tsx — mobile port of web
// src/LastWonNotification.jsx (redesigned Nov 2026).
//
// Shows the latest winner in the listener's area (Song of the Day, Song of
// the Week or Artist of the Day) at most once a day, when they land on Home
// or the Feed. A winner they haven't seen yet goes first; when every winner
// has been seen, the newest one shows again (once that day).
//
//   • A results moment earns a ceremony, so the staged reveal stays:
//     badge → date → title and actions.
//   • It never blocks the screen (no modal, no dimmed backdrop) and waits its
//     turn: not while Now Playing is open. It shows at most once a day, and
//     once per app session even though Home and the Feed both mount it.
//   • The auto-close timer pauses while a finger is on the card.
//   • It docks above the bottom bar and the mini player.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Polyline } from 'react-native-svg';
import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { INTERVAL_IDS } from '../utils/IdMappings';
import { nameOf } from '../utils/displayName';
import deviceStore from '../utils/deviceStore';
import { openScreen } from '../navigation/navigationRef';
import { useBottomBarLift } from '../utils/bottomBar';
import { useUnisTheme, rgba } from '../theme/unisTheme';
import { SERIF } from '../components/ui/kit';

const DISPLAY_DURATION = 12000;
const MINI_PLAYER_SPACE = 76;

const CATEGORIES = [
  { key: 'song-daily', type: 'song', intervalId: INTERVAL_IDS.daily, badge: 'Song of the Day', secondaryLabel: 'Listen' },
  { key: 'song-weekly', type: 'song', intervalId: INTERVAL_IDS.weekly, badge: 'Song of the Week', secondaryLabel: 'Listen' },
  { key: 'artist-daily', type: 'artist', intervalId: INTERVAL_IDS.daily, badge: 'Artist of the Day', secondaryLabel: 'View Profile' },
] as const;
type Cat = (typeof CATEGORIES)[number];

interface Note {
  category: Cat;
  title: string;
  artist: string | null;
  jurisdiction: string;
  dateLabel: string;
  date: string;
  awardDate: string;
  targetId: string;
  image: string | null;
  songData?: any;
  route: { name: string; params: any };
}

const toApiDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// "Today" in America/New_York (the platform's timezone). Awards dated after it
// are skipped: the backend cron runs at UTC midnight and can write tomorrow.
const todayInEst = () => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()); } catch { return toApiDate(new Date()); }
};
const toDisplayDate = (s?: string) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '');
const toWeeklyRange = (s?: string) => {
  if (!s) return '';
  const end = new Date(`${s}T00:00:00`);
  const start = new Date(end);
  start.setDate(start.getDate() - 6);
  const a = start.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  if (start.getMonth() === end.getMonth()) return `${a} – ${end.getDate()}, ${end.getFullYear()}`;
  return `${a} – ${end.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}, ${end.getFullYear()}`;
};
const daysAgo = (s?: string) => {
  if (!s) return null;
  return Math.round((new Date(`${todayInEst()}T00:00:00`).getTime() - new Date(`${s}T00:00:00`).getTime()) / 86400000);
};
const dateLabelFor = (key: string, s?: string) => {
  const n = daysAgo(s);
  if (key === 'song-weekly') return n != null && n <= 7 ? 'LAST WEEK' : 'RECENT WIN';
  if (n === 0) return 'TODAY';
  if (n === 1) return 'YESTERDAY';
  if (n != null && n < 7) return `${n} DAYS AGO`;
  return 'RECENT WIN';
};

const seenKeyOf = (n: Note) => `unis-lwn-seen2:${n.category.key}:${n.awardDate || ''}:${n.targetId || n.title}`;
const wasSeen = (n: Note) => !!deviceStore.getItem(seenKeyOf(n));
const markSeen = (n: Note) => deviceStore.setItem(seenKeyOf(n), '1');
const DAY_KEY = 'unis-lwn-day';
const shownToday = () => deviceStore.getItem(DAY_KEY) === todayInEst();
const markShownToday = () => deviceStore.setItem(DAY_KEY, todayInEst());
const LOOKBACK_DAYS = [30, 365];
let fetchedThisSession = false;

const pickNewest = (list: Note[]) => {
  const newest = list.reduce((d, n) => ((n.awardDate || '') > d ? n.awardDate || '' : d), '');
  const top = list.filter((n) => (n.awardDate || '') === newest);
  return top[Math.floor(Math.random() * top.length)];
};

const CrownIcon: React.FC<{ color?: string }> = ({ color = '#f5c451' }) => <Svg width={15} height={15} viewBox="0 0 24 24"><Path d="M3 7.5l4.6 3.7L12 4l4.4 7.2L21 7.5l-1.8 10.2a1 1 0 0 1-1 .8H5.8a1 1 0 0 1-1-.8L3 7.5z" fill={color} /></Svg>;

export default function LastWonNotification() {
  const t = useUnisTheme();
  const lift = useBottomBarLift();
  const { requestPlay, isExpanded, currentMedia } = usePlayer();
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [stage, setStage] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progress = useRef(new Animated.Value(1)).current;
  const progressAnim = useRef<Animated.CompositeAnimation | null>(null);
  const remaining = useRef(DISPLAY_DURATION);
  const runStart = useRef(0);
  const slide = useRef(new Animated.Value(0)).current;
  const badgeA = useRef(new Animated.Value(0)).current;
  const dateA = useRef(new Animated.Value(0)).current;
  const titleA = useRef(new Animated.Value(0)).current;
  const [queued, setQueued] = useState<Note | null>(null);
  const jurisdictionId = (user as any)?.jurisdiction?.jurisdictionId;

  const stopClock = useCallback(() => {
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
    dismissTimer.current = null;
    progressAnim.current?.stop();
  }, []);

  const dismiss = useCallback(() => {
    stopClock();
    timers.current.forEach(clearTimeout);
    timers.current = [];
    Animated.timing(slide, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => { setVisible(false); setStage(0); });
  }, [stopClock, slide]);

  const reveal = useCallback((picked: Note) => {
    markSeen(picked);
    markShownToday();
    setVisible(true);
    Animated.timing(slide, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    timers.current.push(
      setTimeout(() => { setStage(1); Animated.timing(badgeA, { toValue: 1, duration: 400, useNativeDriver: true }).start(); }, 400),
      setTimeout(() => { setStage(2); Animated.timing(dateA, { toValue: 1, duration: 400, useNativeDriver: true }).start(); }, 1900),
      setTimeout(() => { setStage(3); Animated.timing(titleA, { toValue: 1, duration: 450, useNativeDriver: true }).start(); }, 2600),
    );
  }, [slide, badgeA, dateA, titleA]);

  useEffect(() => {
    if (!jurisdictionId || fetchedThisSession) return;
    fetchedThisSession = true;
    if (shownToday()) return;
    (async () => {
      const today = new Date();
      const endDate = toApiDate(today);
      const cutoff = todayInEst();
      const results = await Promise.all(CATEGORIES.map(async (cat): Promise<Note | null> => {
        try {
          let awards: any[] = [];
          for (const days of LOOKBACK_DAYS) {
            const from = new Date(today);
            from.setDate(from.getDate() - days);
            const res = await axiosInstance.get(`/v1/awards/past?type=${cat.type}&startDate=${toApiDate(from)}&endDate=${endDate}&jurisdictionId=${jurisdictionId}&intervalId=${cat.intervalId}`);
            awards = (res.data || []).filter((a: any) => !a?.awardDate || a.awardDate <= cutoff);
            if (awards.length > 0) break;
          }
          if (!awards.length) return null;
          const award = awards[0];
          if ((award.song && (award.song.removed || award.song.deletedAt)) || (award.user && (award.user.deleted || award.user.deletedAt))) return null;
          if (cat.type === 'song' && award.song) {
            const id = award.song.songId || award.targetId;
            return {
              category: cat, title: award.song.title || 'Unknown Song', artist: nameOf(award.song.artist) || 'Unknown Artist',
              jurisdiction: award.jurisdiction?.name || 'Unknown', dateLabel: dateLabelFor(cat.key, award.awardDate),
              date: cat.key === 'song-weekly' ? toWeeklyRange(award.awardDate) : toDisplayDate(award.awardDate), awardDate: award.awardDate,
              targetId: id, image: buildUrl(award.song.artworkUrl) || buildUrl(award.song.artist?.photoUrl), songData: award.song,
              route: { name: 'Song', params: { songId: id } },
            };
          }
          if (cat.type === 'artist' && award.user) {
            const id = award.user.userId || award.targetId;
            return {
              category: cat, title: nameOf(award.user) || award.user.username || 'Unknown Artist', artist: null,
              jurisdiction: award.jurisdiction?.name || 'Unknown', dateLabel: dateLabelFor(cat.key, award.awardDate),
              date: toDisplayDate(award.awardDate), awardDate: award.awardDate, targetId: id, image: buildUrl(award.user.photoUrl),
              route: { name: 'Artist', params: { artistId: id } },
            };
          }
          return null;
        } catch { return null; }
      }));
      const valid = results.filter(Boolean) as Note[];
      if (!valid.length) return;
      const unseen = valid.filter((n) => !wasSeen(n));
      const picked = pickNewest(unseen.length ? unseen : valid);
      setNote(picked);
      // Let the screen settle first.
      timers.current.push(setTimeout(() => setQueued(picked), 1200));
    })().catch((err) => console.error('LastWonNotification: Failed to fetch awards', err));
  }, [jurisdictionId]);

  // Wait its turn: reveal once Now Playing is closed.
  useEffect(() => {
    if (!queued || visible || isExpanded) return;
    setQueued(null);
    reveal(queued);
  }, [queued, isExpanded, visible, reveal]);

  const runClock = useCallback(() => {
    stopClock();
    runStart.current = Date.now();
    const left = remaining.current;
    progressAnim.current = Animated.timing(progress, { toValue: 0, duration: left, easing: Easing.linear, useNativeDriver: false });
    progressAnim.current.start();
    dismissTimer.current = setTimeout(dismiss, left);
  }, [dismiss, stopClock, progress]);

  useEffect(() => {
    if (stage < 3) return undefined;
    remaining.current = DISPLAY_DURATION;
    progress.setValue(1);
    runClock();
    return stopClock;
  }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { timers.current.forEach(clearTimeout); stopClock(); }, [stopClock]);

  const pause = () => {
    if (stage < 3) return;
    remaining.current = Math.max(0, remaining.current - (Date.now() - runStart.current));
    stopClock();
  };
  const resume = () => { if (stage >= 3) runClock(); };

  if (!note || !visible) return null;
  const cat = note.category;
  const isArtist = cat.type === 'artist';

  const vote = () => { dismiss(); openScreen('Vote'); };
  const secondary = () => {
    dismiss();
    if (note.songData) {
      const s = note.songData;
      requestPlay({ type: 'song', id: s.songId, songId: s.songId, url: buildUrl(s.fileUrl), fileUrl: buildUrl(s.fileUrl), title: s.title, artist: nameOf(s.artist) || 'Unknown', artwork: buildUrl(s.artworkUrl), artworkUrl: buildUrl(s.artworkUrl) } as any);
    } else {
      openScreen(note.route.name, note.route.params);
    }
  };
  const openDetail = () => { dismiss(); openScreen(note.route.name, note.route.params); };
  const bottom = lift + (currentMedia ? MINI_PLAYER_SPACE : 0) + 10;
  const fade = (a: Animated.Value) => ({ opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] });

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.wrap, { bottom, opacity: slide, transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] }]}
    >
      <Pressable onPressIn={pause} onPressOut={resume} style={styles.card} accessibilityLabel={`${cat.badge}: ${note.title}`} accessibilityLiveRegion="polite">
        {!!note.image && <Image source={{ uri: note.image }} blurRadius={30} style={[StyleSheet.absoluteFill, { opacity: 0.55 }]} />}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(7,9,15,0.55)' }]} />
        <View style={styles.progressTrack}>
          <Animated.View style={[styles.progressFill, { backgroundColor: t.primary, width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
        </View>
        <Pressable onPress={dismiss} style={styles.close} hitSlop={8} accessibilityLabel="Dismiss">
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round"><Line x1={18} y1={6} x2={6} y2={18} /><Line x1={6} y1={6} x2={18} y2={18} /></Svg>
        </Pressable>
        <View style={styles.body}>
          <Pressable onPress={openDetail} accessibilityLabel={`Open ${note.title}`}>
            {note.image ? <Image source={{ uri: note.image }} style={[styles.hero, isArtist && { borderRadius: 44 }]} />
              : <View style={[styles.hero, styles.heroPh, isArtist && { borderRadius: 44 }]}><CrownIcon /></View>}
          </Pressable>
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Animated.View style={[styles.tag, fade(badgeA)]}><CrownIcon /><Text style={styles.tagText}>{cat.badge}</Text></Animated.View>
            <Animated.View style={fade(dateA)}>
              <Text style={[styles.dateLabel, { color: rgba('#ffffff', 0.7) }]}>{note.dateLabel}</Text>
              <Text style={styles.date}>{note.date}</Text>
            </Animated.View>
            <Animated.View style={fade(titleA)}>
              <Text style={styles.title} numberOfLines={1}>{note.title}</Text>
              {!!note.artist && <Text style={styles.artist} numberOfLines={1}>{note.artist}</Text>}
              <Text style={styles.jur}>● {note.jurisdiction.toUpperCase()}</Text>
            </Animated.View>
          </View>
        </View>
        <Animated.View style={[styles.actions, fade(titleA)]} pointerEvents={stage >= 3 ? 'auto' : 'none'}>
          <Pressable onPress={vote} style={[styles.primary, { backgroundColor: t.primary }]}>
            <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><Path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><Polyline points="22 4 12 14.01 9 11.01" /></Svg>
            <Text style={styles.btnText}>Vote Now</Text>
          </Pressable>
          <Pressable onPress={secondary} style={styles.secondary}>
            {isArtist
              ? <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round"><Circle cx={12} cy={8} r={4} /><Path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></Svg>
              : <Svg width={15} height={15} viewBox="0 0 24 24"><Path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" fill="#fff" /></Svg>}
            <Text style={styles.btnText}>{cat.secondaryLabel}</Text>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 50 },
  card: { borderRadius: 22, overflow: 'hidden', backgroundColor: '#11141f', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', padding: 14, gap: 12, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 12 },
  progressTrack: { position: 'absolute', top: 0, left: 0, right: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.1)' },
  progressFill: { height: '100%' },
  close: { position: 'absolute', top: 10, right: 10, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)', zIndex: 2 },
  body: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingRight: 28 },
  hero: { width: 88, height: 88, borderRadius: 14 },
  heroPh: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tagText: { color: '#f5c451', fontSize: 12.5, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' },
  dateLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 1 },
  date: { color: '#fff', fontSize: 12.5, fontWeight: '600' },
  title: { color: '#fff', fontSize: 22, fontFamily: SERIF, fontStyle: 'italic' },
  artist: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5 },
  jur: { color: 'rgba(255,255,255,0.6)', fontSize: 10.5, fontWeight: '800', letterSpacing: 1, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 10 },
  primary: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 44, borderRadius: 22 },
  secondary: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.12)' },
  btnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
});
