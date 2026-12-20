// src/screens/RewindScreen.tsx — mobile port of web src/RewindPage.jsx.
// Rewind — route 'Rewind' { year }. The year-end recap: tap-through story
// cards, then one share card. Counts Jan 1 to Nov 30 and opens Dec 1
// (GET /v1/stats/rewind/:year).
//
// Full screen (a Modal over everything). Tap the right side for next, the left
// side to go back, ✕ to close. Real numbers only: no AI stories. Reduce
// Motion: no fade between cards.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { X } from 'lucide-react-native';
import axiosInstance from '../services/axiosInstance';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { buildUrl } from '../utils/buildUrl';
import { durationLabel, count, plural, MONTHS } from '../utils/statsFormat';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix } from '../theme/unisTheme';
import useReducedMotion from '../hooks/useReducedMotion';
import StatsShareCard, { type StatsShareHandle } from '../components/StatsShareCard';
import { SERIF } from '../components/ui/kit';

const ANGLES = [160, 200, 140, 180, 120, 220, 170];
const angleToPoints = (deg: number) => {
  const r = (deg * Math.PI) / 180;
  const x = Math.sin(r) / 2;
  const y = -Math.cos(r) / 2;
  return { start: { x: 0.5 - x, y: 0.5 - y }, end: { x: 0.5 + x, y: 0.5 + y } };
};

export default function RewindScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const year = Number(route.params?.year) || new Date().getFullYear();
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const feedback = useFeedback();
  const reduced = useReducedMotion();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [i, setI] = useState(0);
  const [sharing, setSharing] = useState(false);
  const fade = useRef(new Animated.Value(1)).current;
  const cardRef = useRef<StatsShareHandle>(null);

  useEffect(() => {
    let alive = true;
    axiosInstance.get(`/v1/stats/rewind/${year}`)
      .then((res) => { if (alive) setData(res.data); })
      .catch((err) => { if (alive) setError(errorMessage(err, 'Your Rewind didn’t load. Try again.')); });
    return () => { alive = false; };
  }, [year]);

  const close = useCallback(() => { if (nav.canGoBack()) nav.goBack(); else openScreen('Stats'); }, [nav]);

  const slides: { key: string; secs?: number }[] = [];
  if (data?.enough) {
    slides.push({ key: 'intro' });
    slides.push({ key: 'numbers', secs: data.listenedSeconds });
    if (data.topArtists?.length) slides.push({ key: 'artist' });
    if (data.topSongs?.length) slides.push({ key: 'songs' });
    if (data.local) slides.push({ key: 'local' });
    if (data.votes?.cast || data.dayOnes?.spots) slides.push({ key: 'votes' });
    slides.push({ key: 'share' });
  }
  const last = Math.max(0, slides.length - 1);
  const at = Math.min(i, last);
  const slide = slides[at];

  const go = (next: number) => {
    if (next === at) return;
    if (reduced) { setI(next); return; }
    Animated.timing(fade, { toValue: 0, duration: 120, useNativeDriver: true }).start(() => {
      setI(next);
      Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    });
  };
  const next = () => go(Math.min(last, at + 1));
  const prev = () => go(Math.max(0, at - 1));

  const share = async () => {
    if (!data || sharing) return;
    setSharing(true);
    try { await cardRef.current?.share(`unis-rewind-${year}.png`); } catch (err) { feedback.error(errorMessage(err, 'The card didn’t make it. Try again.')); } finally { setSharing(false); }
  };

  const top = data?.topArtists?.[0];
  const streak = data?.streak;
  const streakLine = streak && top && String(streak.artistId) === String(top.id) ? ` Your longest streak was ${streak.days} days in a row, in ${MONTHS[Number(String(streak.start).slice(5, 7)) - 1]}.` : '';

  let body: React.ReactNode = null;
  if (error) {
    body = <View style={styles.msg}><Text style={styles.p}>{error}</Text><Pressable onPress={close} style={styles.btn}><Text style={styles.btnText}>Close</Text></Pressable></View>;
  } else if (!data) {
    body = <View style={styles.msg}><Text style={styles.p}>Getting your year ready…</Text></View>;
  } else if (!data.enough) {
    body = (
      <View style={styles.msg}>
        <Text style={styles.k}>Rewind {year}</Text>
        <Text style={styles.p}>Rewind needs {data.minPlays} plays in the year. You had {plural(data.plays, 'play', 'plays')} from Jan 1 to Nov 30.</Text>
        <Pressable onPress={() => openScreen('Stats')} style={styles.btn}><Text style={styles.btnText}>See your stats</Text></Pressable>
      </View>
    );
  } else if (slide) {
    switch (slide.key) {
      case 'intro':
        body = <View><Text style={styles.k}>Your {year} on Unis</Text><Text style={styles.hero}>Rewind</Text><Text style={styles.p}>Jan 1 to Nov 30. Only you see this until you share it.</Text></View>;
        break;
      case 'numbers':
        body = slide.secs ? (
          <View><Text style={styles.k}>This year you listened for</Text><Text style={[styles.big, { fontSize: 60, lineHeight: 64 }]}>{durationLabel(slide.secs)}</Text><Text style={styles.p}>That’s {count(Math.round(slide.secs / 60))} minutes across {plural(data.plays, 'play', 'plays')} and {plural(data.artists, 'artist', 'artists')}.</Text></View>
        ) : (
          <View><Text style={styles.k}>This year you played</Text><Text style={[styles.big, { fontSize: 72, lineHeight: 76 }]}>{count(data.plays)}</Text><Text style={styles.p}>songs for 30 seconds or more, across {plural(data.artists, 'artist', 'artists')}.</Text></View>
        );
        break;
      case 'artist':
        body = (
          <View>
            <Text style={styles.k}>Your #1 artist</Text>
            <View style={styles.artist}>{top?.photoUrl ? <Image source={{ uri: buildUrl(top.photoUrl) || undefined }} style={StyleSheet.absoluteFill} /> : null}</View>
            <Text style={styles.big}>{top?.name}</Text>
            <Text style={styles.p}>{plural(top?.plays, 'play', 'plays')}.{streakLine}</Text>
          </View>
        );
        break;
      case 'songs':
        body = (
          <View>
            <Text style={styles.k}>Your top songs</Text>
            {data.topSongs.map((s: any, n: number) => (
              <View key={s.id} style={styles.songRow}>
                <Text style={styles.songN}>{n + 1}</Text>
                <View style={{ flex: 1 }}><Text style={styles.songT} numberOfLines={1}>{s.title}</Text><Text style={styles.songA} numberOfLines={1}>{s.artistName}</Text></View>
              </View>
            ))}
          </View>
        );
        break;
      case 'local':
        body = <View><Text style={styles.k}>Your {data.local.areaName}</Text><Text style={[styles.big, { fontSize: 96, lineHeight: 100 }]}>{data.local.percent}%</Text><Text style={styles.p}>of your year was artists from your own area. {count(data.local.localArtists)} of your {plural(data.artists, 'artist', 'artists')} are from {data.local.areaName}.</Text></View>;
        break;
      case 'votes':
        body = (
          <View>
            <Text style={styles.k}>Your votes</Text>
            {data.votes?.cast ? <Text style={styles.big}>{plural(data.votes.cast, 'vote', 'votes')}.{'\n'}{count(data.votes.won)} of your picks won their race.</Text> : <Text style={styles.big}>Day one, every time.</Text>}
            {data.dayOnes?.spots ? <Text style={styles.p}>You were a First fan on {plural(data.dayOnes.spots, 'song', 'songs')}{data.dayOnes.calledIt ? `, and called it on ${count(data.dayOnes.calledIt)} of them before they won.` : '.'}</Text> : null}
          </View>
        );
        break;
      default:
        body = (
          <View style={{ gap: 14 }}>
            <View style={styles.final}>
              <Text style={styles.finalT}>Rewind {year}</Text>
              <View style={styles.finalGrid}>
                {[
                  ['Top artist', top?.name || '—'],
                  ['Top song', data.topSongs?.[0]?.title || '—'],
                  [data.listenedSeconds ? 'Listened' : 'Plays', data.listenedSeconds ? durationLabel(data.listenedSeconds) : count(data.plays)],
                  ['Local', data.local ? `${data.local.percent}% ${data.local.areaName}` : '—'],
                ].map(([dt, dd]) => (
                  <View key={dt} style={styles.finalCell}><Text style={styles.dt}>{dt}</Text><Text style={styles.dd} numberOfLines={2}>{dd}</Text></View>
                ))}
              </View>
            </View>
            <Pressable onPress={share} disabled={sharing} style={[styles.btn, { backgroundColor: '#fff' }]}><Text style={[styles.btnText, { color: '#07090f' }]}>{sharing ? 'Making your card…' : 'Share my Rewind'}</Text></Pressable>
            <Pressable onPress={() => go(0)} style={styles.btn}><Text style={styles.btnText}>Watch again</Text></Pressable>
          </View>
        );
    }
  }

  const angle = ANGLES[at % ANGLES.length];
  const pts = angleToPoints(angle);
  const showNav = !!(data?.enough && slide);
  const card = data?.enough ? {
    title: `Rewind ${year}`,
    dates: `Jan 1 – Nov 30, ${year}`,
    artists: (data.topArtists || []).map((a: any) => a.name),
    song: data.topSongs?.[0]?.title || '',
    bigStat: data.listenedSeconds ? { value: durationLabel(data.listenedSeconds), label: 'listened' } : { value: count(data.plays), label: 'plays' },
    localStat: data.local ? { value: `${data.local.percent}%`, label: `${data.local.areaName} artists` } : null,
  } : null;

  return (
    <Modal visible animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={styles.root}>
        <LinearGradient colors={[mix(t.primary, '#ffffff', 0.15), mix(t.primary, '#07080c', 0.55), '#07080c']} start={pts.start} end={pts.end} style={StyleSheet.absoluteFill} />
        <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 16 }}>
          {showNav && <View style={styles.bars}>{slides.map((s, n) => <View key={s.key} style={[styles.barSeg, n <= at && { backgroundColor: '#fff' }]} />)}</View>}
          <View style={styles.top}>
            <Text style={styles.topT}>Rewind {year}</Text>
            <Pressable onPress={close} style={styles.close} accessibilityLabel="Close Rewind"><X size={18} color="#fff" /></Pressable>
          </View>
        </View>
        <Animated.View style={[styles.body, { opacity: fade }]} accessibilityLiveRegion="polite">{body}</Animated.View>
        {showNav && at < last && (
          <>
            <Pressable onPress={prev} disabled={at === 0} style={[styles.tap, { left: 0, width: '35%' }]} accessibilityLabel="Previous" />
            <Pressable onPress={next} style={[styles.tap, { right: 0, width: '65%' }]} accessibilityLabel="Next" />
            <Text style={[styles.hint, { bottom: insets.bottom + 24 }]}>{at === 0 ? 'Tap to start' : 'Tap the right side for next, left to go back'}</Text>
          </>
        )}
        {showNav && at === last && at > 0 && <Pressable onPress={prev} style={[styles.tap, { left: 0, width: 40 }]} accessibilityLabel="Previous" />}
        <StatsShareCard ref={cardRef} card={card} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07080c' },
  bars: { flexDirection: 'row', gap: 4, marginBottom: 12 },
  barSeg: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', zIndex: 5 },
  topT: { color: 'rgba(255,255,255,0.85)', fontSize: 14, fontWeight: '800' },
  close: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.3)' },
  body: { flex: 1, justifyContent: 'center', paddingHorizontal: 28 },
  msg: { gap: 14, alignItems: 'flex-start' },
  k: { color: 'rgba(255,255,255,0.8)', fontSize: 14, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1.2, marginBottom: 10 },
  hero: { color: '#fff', fontSize: 84, lineHeight: 90, fontFamily: SERIF, fontStyle: 'italic' },
  big: { color: '#fff', fontSize: 40, lineHeight: 46, fontWeight: '800' },
  p: { color: 'rgba(255,255,255,0.85)', fontSize: 17, lineHeight: 25, marginTop: 12 },
  artist: { width: 180, height: 180, borderRadius: 90, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.15)', marginBottom: 16 },
  songRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8 },
  songN: { width: 34, color: '#fff', fontSize: 34, fontFamily: SERIF, fontStyle: 'italic' },
  songT: { color: '#fff', fontSize: 19, fontWeight: '800' },
  songA: { color: 'rgba(255,255,255,0.7)', fontSize: 14 },
  final: { padding: 20, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.3)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  finalT: { color: '#fff', fontSize: 36, fontFamily: SERIF, fontStyle: 'italic', marginBottom: 12 },
  finalGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
  finalCell: { width: '50%', paddingRight: 8 },
  dt: { color: 'rgba(255,255,255,0.6)', fontSize: 11.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
  dd: { color: '#fff', fontSize: 16, fontWeight: '800', marginTop: 2 },
  btn: { height: 50, paddingHorizontal: 22, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)', alignSelf: 'stretch' },
  btnText: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  tap: { position: 'absolute', top: 110, bottom: 0 },
  hint: { position: 'absolute', left: 0, right: 0, color: 'rgba(255,255,255,0.6)', fontSize: 12.5, textAlign: 'center' },
});
