// src/components/StatsShareCard.tsx — the share picture for Your stats and
// Rewind (mobile port of web src/utils/statsCard.js, which draws it on a
// canvas). A story-size card (360×640, captured at 1080×1920) laid out off
// screen and handed to the share sheet with react-native-view-shot.
//
// What's on it: the title, the dates, top 3 artists, top song, listening time
// (or plays) and the local share. Never usernames of fans, votes or anything
// about other people.
import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import UnisWordmark from './UnisWordmark';
import { SERIF } from './ui/kit';

export interface StatsCard {
  title: string;
  dates: string;
  artists: string[];
  song: string;
  bigStat: { value: string; label: string };
  localStat?: { value: string; label: string } | null;
}

export interface StatsShareHandle {
  /** Captures the card and opens the share sheet. Resolves 'shared' or throws. */
  share: (fileName: string) => Promise<'shared'>;
}

const StatsShareCard = forwardRef<StatsShareHandle, { card: StatsCard | null }>(({ card }, ref) => {
  const t = useUnisTheme();
  const viewRef = useRef<View>(null);
  useImperativeHandle(ref, () => ({
    share: async (fileName: string) => {
      const uri = await captureRef(viewRef, { format: 'png', quality: 1, width: 1080, height: 1920, fileName: fileName.replace(/\.png$/, '') } as any);
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this phone.');
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: card?.title || 'Unis', UTI: 'public.png' });
      return 'shared';
    },
  }), [card?.title]);

  if (!card) return null;
  return (
    <View style={styles.offscreen} pointerEvents="none">
      <View ref={viewRef} collapsable={false} style={styles.card}>
        <LinearGradient colors={[mix(t.primary, '#07080c', 0.25), '#07080c']} locations={[0, 0.75]} style={StyleSheet.absoluteFill} />
        <View style={styles.top}><UnisWordmark height={20} /></View>
        <View style={{ paddingHorizontal: 30 }}>
          <Text style={styles.title}>{card.title}</Text>
          <Text style={styles.dates}>{card.dates}</Text>
        </View>
        <View style={{ paddingHorizontal: 30, gap: 16 }}>
          <View>
            <Text style={styles.label}>TOP ARTISTS</Text>
            {card.artists.slice(0, 3).map((a, i) => (
              <Text key={`${a}-${i}`} style={styles.artist} numberOfLines={1}><Text style={[styles.rank, { color: mix(t.primary, '#ffffff', 0.5) }]}>{i + 1} </Text>{a}</Text>
            ))}
          </View>
          {!!card.song && (
            <View>
              <Text style={styles.label}>TOP SONG</Text>
              <Text style={styles.song} numberOfLines={2}>{card.song}</Text>
            </View>
          )}
          <View style={styles.stats}>
            <View style={[styles.stat, { backgroundColor: rgba(t.primary, 0.35) }]}>
              <Text style={styles.statValue}>{card.bigStat.value}</Text>
              <Text style={styles.statLabel}>{card.bigStat.label}</Text>
            </View>
            {card.localStat && (
              <View style={[styles.stat, { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
                <Text style={styles.statValue}>{card.localStat.value}</Text>
                <Text style={styles.statLabel} numberOfLines={2}>{card.localStat.label}</Text>
              </View>
            )}
          </View>
        </View>
        <Text style={styles.foot}>unismusic.com</Text>
      </View>
    </View>
  );
});

export default StatsShareCard;

const styles = StyleSheet.create({
  offscreen: { position: 'absolute', left: -10000, top: 0 },
  card: { width: 360, height: 640, overflow: 'hidden', justifyContent: 'space-between', paddingVertical: 80 },
  top: { paddingHorizontal: 30 },
  title: { color: '#fff', fontSize: 44, lineHeight: 48, fontFamily: SERIF, fontStyle: 'italic' },
  dates: { color: 'rgba(255,255,255,0.7)', fontSize: 14, fontWeight: '700', marginTop: 6 },
  label: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '800', letterSpacing: 1.6, marginBottom: 6 },
  artist: { color: '#fff', fontSize: 20, fontWeight: '800', marginBottom: 2 },
  rank: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  song: { color: '#fff', fontSize: 18, fontWeight: '700' },
  stats: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, padding: 14, borderRadius: 14 },
  statValue: { color: '#fff', fontSize: 24, fontWeight: '800' },
  statLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 2 },
  foot: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '700', textAlign: 'center' },
});
