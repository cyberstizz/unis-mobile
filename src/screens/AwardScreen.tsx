// src/screens/AwardScreen.tsx — mobile port of web src/AwardPage.jsx (Dec 2026).
//
// A winner's share page (the link in every winner email).
//
// ★ Foil: the award is a card that catches the light (components/FoilCard).
// Drag a finger across it and the shine follows. Its foil comes from the
// race: Chrome (Day), Prism (Week), Gold (Month, Quarter, Half-Year), Cosmos
// (Year). Reduce Motion paints one still shine. (Web also follows the phone's
// tilt; that needs expo-sensors, which this app doesn't ship yet.)
//
// Three actions: Share (the share sheet with the card image), Save image
// (the same sheet: Save Image / Files) and Copy link. The image is the foil
// card on a night background, captured with react-native-view-shot, as a
// Story (9:16, the default) or a Post (4:5).
// Below them, the winning song (or the artist) with a way to play or visit.
// Data: GET /v1/awards/{awardId}/card (public).
import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { useFeedback } from '../context/FeedbackContext';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { tierForInterval } from '../utils/foil';
import { openScreen } from '../navigation/navigationRef';
import useReducedMotion from '../hooks/useReducedMotion';
import { useBottomBarLift } from '../utils/bottomBar';
import FoilCard from '../components/FoilCard';
import UnisLoader from '../components/UnisLoader';
import UnisWordmark from '../components/UnisWordmark';
import { SERIF } from '../components/ui/kit';

const slug = (s: any) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const cardFileName = (card: any, format: string) => `unis-${slug(card.title)}-${slug(card.username)}-${format}`.replace(/-+/g, '-');

const ArrowLeft = () => <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><Path d="M15 6l-6 6 6 6" /></Svg>;
const ShareIcon = () => <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><Path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><Path d="M16 6l-4-4-4 4" /><Path d="M12 2v13" /></Svg>;
const PlayIcon = () => <Svg width={15} height={15} viewBox="0 0 24 24"><Path d="M8 5.5v13l11-6.5z" fill="#fff" /></Svg>;

export default function AwardScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const lift = useBottomBarLift();
  const { width } = useWindowDimensions();
  const still = useReducedMotion();
  const feedback = useFeedback();
  const awardId: string = route.params?.awardId;
  const [card, setCard] = useState<any>(null);
  const [error, setError] = useState('');
  const [format, setFormat] = useState<'story' | 'post'>('story');
  const [busy, setBusy] = useState(false);
  const shotRef = useRef<View>(null);

  useEffect(() => {
    let cancelled = false;
    setCard(null);
    setError('');
    axiosInstance.get(`/v1/awards/${encodeURIComponent(awardId)}/card`)
      .then((res) => { if (!cancelled) setCard(res.data); })
      .catch((err) => {
        console.error('[Award] load failed:', err?.message);
        if (!cancelled) setError(err?.response?.status === 404 ? 'This award isn’t available.' : 'This award couldn’t load. Try again in a minute.');
      });
    return () => { cancelled = true; };
  }, [awardId]);

  const flash = (text: string) => feedback.success(text, { id: 'award-share' });
  const goBack = () => (nav.canGoBack() ? nav.goBack() : openScreen('HomeMain'));

  const capture = async () => {
    const outW = 1080;
    const outH = format === 'story' ? 1920 : 1350;
    return captureRef(shotRef, { format: 'png', quality: 1, width: outW, height: outH, fileName: cardFileName(card, format) } as any);
  };

  const share = async () => {
    if (!card || busy) return;
    setBusy(true);
    const text = `${card.title}: ${card.targetType === 'song' ? `“${card.songTitle}” by ${card.username}` : card.username}`;
    try {
      const uri = await capture().catch(() => null);
      if (uri && (await Sharing.isAvailableAsync())) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: card.title, UTI: 'public.png' });
      } else {
        await Share.share({ message: `${text}\n${card.pageUrl}`, url: card.pageUrl, title: card.title });
      }
    } catch (err: any) {
      console.error('[Award] share failed:', err?.message);
      feedback.error("Couldn't open sharing. Use Copy link instead.");
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!card || busy) return;
    setBusy(true);
    try {
      const uri = await capture();
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Save image', UTI: 'public.png' });
      } else {
        feedback.error('Saving isn’t available on this phone.');
      }
    } catch (err: any) {
      console.error('[Award] save failed:', err?.message);
      feedback.error("Couldn't make the image. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try { await Clipboard.setStringAsync(card.pageUrl); flash('Link copied'); } catch { feedback.info(`Copy this link: ${card.pageUrl}`); }
  };

  if (error) {
    return (
      <View style={[styles.root, styles.center, { padding: 24 }]}>
        <Text style={styles.error}>{error}</Text>
        <Pressable onPress={goBack} style={[styles.btn, { marginTop: 14 }]}><Text style={styles.btnText}>Go back</Text></Pressable>
      </View>
    );
  }
  if (!card) return <View style={[styles.root, styles.center]}><UnisLoader label="Loading award…" /></View>;

  const isSong = card.targetType === 'song';
  const thumb = buildUrl(isSong ? card.artworkUrl : card.photoUrl);
  const initial = String((isSong ? card.songTitle : card.username) || '?').trim().charAt(0).toUpperCase();
  const award = `${isSong ? 'Song' : 'Artist'} of the ${card.unit || 'Day'}`;
  const winnerName = isSong ? card.songTitle : card.username;
  const period = card.periodLabel ? card.periodLabel.charAt(0).toUpperCase() + card.periodLabel.slice(1) : '';
  const where = [card.jurisdiction, card.genre, period].filter(Boolean).join(' · ');
  const edition = Number(card.edition) > 0 ? `№ ${String(card.edition).padStart(3, '0')}` : null;
  const tier = tierForInterval(card.interval);
  const openWinner = () => (isSong && card.songId ? openScreen('Song', { songId: card.songId }) : openScreen('Artist', { artistId: card.artistId }));
  const cardW = Math.min(width - 48, 340);

  // The share image: 360 wide, captured at 1080.
  const shotH = format === 'story' ? 640 : 450;
  const foil = (w: number, touch: boolean) => (
    <FoilCard
      tier={tier as any}
      kicker={award}
      art={thumb}
      initial={initial}
      title={winnerName}
      subtitle={isSong ? card.username : card.genre}
      footLeft={`Voted by ${card.jurisdiction}`}
      footRight={edition || undefined}
      size="hero"
      touch={touch}
      width={w}
      label={`${card.title} card: ${isSong ? `“${winnerName}” by ${card.username}` : winnerName}${edition ? `, ${edition}` : ''}`}
    />
  );

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: lift + 120, paddingHorizontal: 20 }}>
        <Pressable onPress={goBack} style={styles.back} accessibilityLabel="Back"><ArrowLeft /></Pressable>
        <Text style={styles.award} accessibilityLabel={`${award}: ${isSong ? `“${winnerName}” by ${card.username}` : winnerName}`}>{award}</Text>
        {!!where && <Text style={styles.where}>{where}</Text>}

        <View style={styles.stage}>
          {foil(cardW, !still)}
          {!still && <Text style={styles.hint}>Drag across the card to catch the light</Text>}
        </View>

        <Text style={styles.note}>{card.jurisdiction}’s votes, plays and likes decided it.</Text>

        <View style={styles.shape} accessibilityLabel="Share as">
          {(['story', 'post'] as const).map((f) => (
            <Pressable key={f} onPress={() => setFormat(f)} style={[styles.shapeBtn, format === f && styles.shapeOn]} accessibilityState={{ selected: format === f }}>
              <Text style={[styles.shapeText, format === f && { color: '#07090f' }]}>{f === 'story' ? 'Story' : 'Post'} <Text style={{ opacity: 0.6 }}>{f === 'story' ? '9:16' : '4:5'}</Text></Text>
            </Pressable>
          ))}
        </View>

        <View style={{ gap: 10 }}>
          <Pressable onPress={share} disabled={busy} style={[styles.btn, { flexDirection: 'row', gap: 8, backgroundColor: t.primary }, busy && { opacity: 0.6 }]}><ShareIcon /><Text style={styles.btnText}>{busy ? 'Making the card…' : 'Share card'}</Text></Pressable>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable onPress={save} disabled={busy} style={[styles.btn, { flex: 1 }]}><Text style={styles.btnText}>Save image</Text></Pressable>
            <Pressable onPress={copy} style={[styles.btn, { flex: 1 }]}><Text style={styles.btnText}>Copy link</Text></Pressable>
          </View>
        </View>

        <View style={styles.winner}>
          {thumb ? <Image source={{ uri: thumb }} style={[styles.winnerArt, !isSong && { borderRadius: 26 }]} />
            : <View style={[styles.winnerArt, styles.blank, { backgroundColor: mix(t.primary, '#07090f', 0.35) }, !isSong && { borderRadius: 26 }]}><Text style={styles.blankText}>{initial}</Text></View>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.winnerName} numberOfLines={1}>{winnerName}</Text>
            <Text style={styles.winnerSub} numberOfLines={1}>{isSong ? card.username : [card.jurisdiction, card.genre].filter(Boolean).join(' · ')}</Text>
          </View>
          <Pressable onPress={openWinner} style={[styles.go, { backgroundColor: rgba(t.primary, 0.5) }]}>
            {isSong && <PlayIcon />}<Text style={styles.goText}>{isSong ? 'Play the song' : 'See their page'}</Text>
          </Pressable>
        </View>
        <View style={styles.links}>
          {isSong && <Text style={styles.link} onPress={() => openScreen('Artist', { artistId: card.artistId })}>See {card.username}’s page</Text>}
          <Text style={styles.link} onPress={() => openScreen('Vote')}>Vote in today’s races</Text>
        </View>
      </ScrollView>

      {/* The share image, laid out off screen and captured on demand. */}
      <View style={styles.offscreen} pointerEvents="none">
        <View ref={shotRef} collapsable={false} style={[styles.shot, { height: shotH }]}>
          <LinearGradient colors={['#07080c', mix('#07080c', t.primary, 0.25)]} style={StyleSheet.absoluteFill} />
          {!!thumb && <Image source={{ uri: thumb }} blurRadius={45} style={[StyleSheet.absoluteFill, { opacity: 0.35 }]} />}
          <View style={styles.shotTop}><UnisWordmark height={18} /><Text style={styles.shotHost}>unismusic.com</Text></View>
          <View style={{ alignItems: 'center' }}>{foil(format === 'story' ? 280 : 230, false)}</View>
          <Text style={styles.shotFoot} numberOfLines={2}>{card.jurisdiction} voted. See it on Unis.</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  center: { alignItems: 'center', justifyContent: 'center' },
  error: { color: 'rgba(255,255,255,0.8)', fontSize: 15, textAlign: 'center' },
  back: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', marginBottom: 12 },
  award: { color: '#fff', fontSize: 30, fontFamily: SERIF, fontStyle: 'italic', textAlign: 'center' },
  where: { color: 'rgba(255,255,255,0.7)', fontSize: 14, textAlign: 'center', marginTop: 4 },
  stage: { alignItems: 'center', marginTop: 22, gap: 12 },
  hint: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5 },
  note: { color: 'rgba(255,255,255,0.75)', fontSize: 14, textAlign: 'center', marginTop: 20 },
  shape: { flexDirection: 'row', alignSelf: 'center', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', marginVertical: 16 },
  shapeBtn: { paddingHorizontal: 18, height: 34, borderRadius: 999, justifyContent: 'center' },
  shapeOn: { backgroundColor: '#fff' },
  shapeText: { color: '#fff', fontSize: 13.5, fontWeight: '800' },
  btn: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 18 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  winner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.06)', marginTop: 24 },
  winnerArt: { width: 52, height: 52, borderRadius: 8 },
  blank: { alignItems: 'center', justifyContent: 'center' },
  blankText: { color: '#fff', fontSize: 20, fontWeight: '800' },
  winnerName: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  winnerSub: { color: 'rgba(255,255,255,0.65)', fontSize: 13, marginTop: 1 },
  go: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 18 },
  goText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  links: { alignItems: 'center', gap: 10, marginTop: 18 },
  link: { color: '#fff', fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
  offscreen: { position: 'absolute', left: -10000, top: 0 },
  shot: { width: 360, overflow: 'hidden', justifyContent: 'space-between', paddingVertical: 36 },
  shotTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 28 },
  shotHost: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '700' },
  shotFoot: { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '700', textAlign: 'center', paddingHorizontal: 28 },
});
