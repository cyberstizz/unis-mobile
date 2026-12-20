// src/components/VoteCard.tsx — the "My vote for …" share image (mobile port
// of web src/utils/voteCard.js, which draws it on a canvas).
//
// Drawn as a view at 360×640 and captured at 1080×1920 (an Instagram/TikTok
// story) with react-native-view-shot. Same family as the award card: night
// background, a serif name, the Unis equalizer skyline along the foot, in the
// voter's theme colour and built around the pick's artwork. Nothing important
// sits in the top or bottom ~83 pt, where Instagram puts its own buttons.
import React from 'react';
import { Image, ImageSourcePropType, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { mix, rgba } from '../theme/unisTheme';
import { SERIF } from './ui/kit';
import UnisWordmark from './UnisWordmark';

export const VOTE_CARD_W = 360;
export const VOTE_CARD_H = 640;

interface Props {
  kind: 'artist' | 'song';
  name: string;
  artistName?: string | null;
  award: string;
  place?: string;
  genre?: string;
  closes?: string;
  art?: ImageSourcePropType | null;
  themeColor: string;
}

const BARS = Array.from({ length: 36 }, (_, i) => (40 + ((Math.sin(i * 1.7) + 1) / 2) * 120 + ((i * 37) % 50)) / 3);

export default function VoteCard({ kind, name, artistName, award, place, genre, closes, art, themeColor }: Props) {
  const isSong = kind === 'song';
  const night = '#07080c';
  const light = mix(themeColor, '#ffffff', 0.62);
  const mid = mix(themeColor, '#ffffff', 0.3);
  const size = 200;
  const where = [place, genre].filter(Boolean).join(' · ');
  const nameSize = name.length > 22 ? 40 : name.length > 12 ? 52 : 68;
  return (
    <View style={[styles.card, { backgroundColor: night }]}>
      <LinearGradient colors={[night, mix(night, themeColor, 0.22)]} style={StyleSheet.absoluteFill} />
      {art && <Image source={art} blurRadius={40} style={[styles.blur]} />}
      <LinearGradient colors={[rgba(themeColor, 0.55), rgba(themeColor, 0)]} start={{ x: 0.8, y: 0 }} end={{ x: 0.3, y: 0.55 }} style={StyleSheet.absoluteFill} />
      <View style={styles.skyline}>
        {BARS.map((h, i) => <View key={i} style={{ flex: 1, height: h, marginHorizontal: 1, backgroundColor: rgba(mid, 0.3) }} />)}
      </View>

      <View style={styles.top}>
        <UnisWordmark height={20} />
        <Text style={styles.host}>unismusic.com</Text>
      </View>

      <View style={[styles.ring, { width: size + 14, height: size + 14, borderRadius: isSong ? 24 : (size + 14) / 2, borderColor: rgba(mid, 0.55) }]}>
        <View style={[styles.art, { width: size, height: size, borderRadius: isSong ? 19 : size / 2, backgroundColor: mix(night, themeColor, 0.35) }]}>
          {art && <Image source={art} style={StyleSheet.absoluteFill} />}
        </View>
        <View style={[styles.seal, { backgroundColor: themeColor }, isSong ? { right: -14, bottom: -14 } : { right: 4, bottom: 4 }]}>
          <Svg width={24} height={24} viewBox="0 0 24 24" fill="none"><Path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" /></Svg>
        </View>
      </View>

      <View style={styles.words}>
        <Text style={[styles.kicker, { color: light }]} numberOfLines={1}>MY VOTE FOR {award.toUpperCase()}</Text>
        <Text style={[styles.name, { fontSize: nameSize, lineHeight: nameSize * 1.02 }]} numberOfLines={2} adjustsFontSizeToFit>{name}</Text>
        {isSong && !!artistName && <Text style={styles.by} numberOfLines={1}>by {artistName}</Text>}
        {!!where && <Text style={styles.where} numberOfLines={1}>{where}</Text>}
        {!!closes && (
          <View style={[styles.closes, { borderColor: rgba(light, 0.5) }]}><Text style={styles.closesText} numberOfLines={1}>{closes}</Text></View>
        )}
        <Text style={styles.cta}>Cast yours on Unis</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: VOTE_CARD_W, height: VOTE_CARD_H, overflow: 'hidden', alignItems: 'center' },
  blur: { position: 'absolute', left: 46, top: 110, width: 268, height: 268, opacity: 0.5 },
  skyline: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'flex-end' },
  top: { position: 'absolute', top: 40, left: 32, right: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  host: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '700' },
  ring: { marginTop: 103, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  art: { overflow: 'hidden' },
  seal: { position: 'absolute', width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', borderWidth: 3.5, borderColor: '#0a0c14' },
  words: { alignItems: 'center', paddingHorizontal: 32, marginTop: 24, alignSelf: 'stretch' },
  kicker: { fontSize: 11.5, fontWeight: '700', letterSpacing: 2.3 },
  name: { color: '#fff', fontFamily: SERIF, fontStyle: 'italic', textAlign: 'center', marginTop: 10 },
  by: { color: 'rgba(255,255,255,0.88)', fontSize: 15, fontWeight: '600', marginTop: 8 },
  where: { color: 'rgba(255,255,255,0.78)', fontSize: 13.5, fontWeight: '600', marginTop: 8 },
  closes: { marginTop: 18, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  closesText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  cta: { color: '#fff', fontSize: 14, fontWeight: '800', marginTop: 16 },
});
