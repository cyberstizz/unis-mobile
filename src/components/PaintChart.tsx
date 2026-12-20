// src/components/PaintChart.tsx — mobile port of web components/PaintChart.jsx.
//
// One board of a place's chart, painted (Master Craftsmanship, Dec 2026).
//   • Every row is a stroke painted with its own cover. The stroke's length is
//     that entry's points against #1's, so the list is also a bar chart: #1 is
//     painted across the row, #10 barely past its cover. The end of each
//     stroke fades out like wet paint.
//   • Ranks are serif numerals; the top three are large and bright.
//   • Every row says how far it trails the row above ("24 behind"), or what
//     #1 leads by, because the gap is what people chase.
//   • Tap rule: cover or name opens the item; ▶ plays it; on songs, ⋮ (or a
//     long-press) opens the shared song menu.
//   • The song that's playing shows the equalizer in place of its rank, and
//     its ▶ pauses and resumes it.
//   • Nothing moves: the paint is drawn once.
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import RankMove from './RankMove';
import { KebabIcon, hasSongMenu, songMenuLongPress } from './SongMenu';
import { Eq } from './feed/FeedSections';
import { SERIF } from './ui/kit';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';

const fmt = (n: any) => (Number(n) || 0).toLocaleString('en-US');

export interface PaintEntry {
  id: string;
  rank: number;
  name: string;
  sub?: string;
  points: number;
  movement?: number | null;
  isNew?: boolean;
  artwork?: string | null;
  menuSong?: any;
  raw?: any;
}

const gapLine = (entries: PaintEntry[], i: number) => {
  const e = entries[i];
  if (i === 0) {
    const next = entries[1];
    if (!next) return null;
    const lead = e.points - next.points;
    return lead > 0 ? { text: `leads by ${fmt(lead)}`, lead: true } : { text: 'tied for #1', lead: true };
  }
  const behind = entries[i - 1].points - e.points;
  return { text: behind > 0 ? `${fmt(behind)} behind` : 'tied', lead: false };
};

const Row: React.FC<{
  entry: PaintEntry; index: number; entries: PaintEntry[]; kind: 'artist' | 'song'; leader: number;
  nowId?: string | null; isPlaying?: boolean; onOpen: (e: PaintEntry) => void; onPlay: (e: PaintEntry) => void; onMenu?: (song: any) => void;
}> = ({ entry, index, entries, kind, leader, nowId, isPlaying, onOpen, onPlay, onMenu }) => {
  const t = useUnisTheme();
  const isSong = kind === 'song';
  const isNow = isSong && !!nowId && nowId === entry.id;
  const pausing = isNow && !!isPlaying;
  const top = index < 3;
  const pct = leader > 0 ? Math.max(0, Math.min(1, entry.points / leader)) : 0;
  const gap = gapLine(entries, index);
  const canMenu = isSong && !!onMenu && hasSongMenu(entry.menuSong);
  // The stroke starts under the cover and runs to its share of the row.
  const width = `${Math.round((0.2 + pct * 0.8) * 1000) / 10}%` as const;
  const longPress = canMenu ? songMenuLongPress(entry.menuSong, onMenu) : {};
  return (
    <View style={styles.row}>
      <View style={[styles.paint, { width }]} pointerEvents="none">
        {entry.artwork ? <Image source={{ uri: entry.artwork }} style={StyleSheet.absoluteFill} blurRadius={2} /> : <View style={[StyleSheet.absoluteFill, { backgroundColor: t.primary }]} />}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: rgba('#07090f', top ? 0.42 : 0.55) }]} />
        <LinearGradient colors={['transparent', '#07090f']} start={{ x: 0.75, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      </View>
      <View style={styles.rank}>
        {isNow ? <Eq on={!!isPlaying} /> : (
          <>
            <Text style={[styles.rankN, top && styles.rankTop]}>{entry.rank}</Text>
            <RankMove movement={entry.movement} isNew={entry.isNew} />
          </>
        )}
      </View>
      <Pressable onPress={() => onOpen(entry)} {...longPress} style={styles.open} accessibilityLabel={`${entry.rank}. ${entry.name}${entry.sub ? `, ${entry.sub}` : ''}, ${fmt(entry.points)} points${isNow ? ', playing' : ''}`}>
        {entry.artwork
          ? <Image source={{ uri: entry.artwork }} style={[styles.cover, !isSong && { borderRadius: 22 }]} />
          : <View style={[styles.cover, { backgroundColor: mix(t.primary, '#07090f', 0.4) }, !isSong && { borderRadius: 22 }]} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.name, top && { fontSize: 15.5 }]} numberOfLines={1}>{entry.name}</Text>
          {!!entry.sub && <Text style={styles.sub} numberOfLines={1}>{entry.sub}</Text>}
        </View>
      </Pressable>
      <View style={styles.pts}>
        <Text style={styles.ptsB}>{fmt(entry.points)}</Text>
        {gap && <Text style={[styles.gap, gap.lead && { color: mix(t.primary, '#ffffff', 0.55) }]}>{gap.text}</Text>}
      </View>
      <Pressable onPress={() => onPlay(entry)} style={[styles.play, pausing && { backgroundColor: t.primary }]} accessibilityLabel={`${pausing ? 'Pause' : 'Play'} ${entry.name}`}>
        <Svg width={13} height={13} viewBox="0 0 24 24"><Path d={pausing ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5.5v13l10.5-6.5z'} fill="#fff" /></Svg>
      </Pressable>
      {canMenu && (
        <Pressable onPress={() => onMenu!(entry.menuSong)} hitSlop={6} style={styles.more} accessibilityLabel={`More options for ${entry.name}`}>
          <KebabIcon color="rgba(255,255,255,0.75)" size={16} />
        </Pressable>
      )}
    </View>
  );
};

interface Props {
  kind: 'artist' | 'song';
  title: React.ReactNode;
  label: string;
  entries: PaintEntry[];
  emptyText: string;
  nowId?: string | null;
  isPlaying?: boolean;
  onOpen: (e: PaintEntry) => void;
  onPlay: (e: PaintEntry) => void;
  onMenu?: (song: any) => void;
  moreLabel?: string;
  onMore?: () => void;
}

export default function PaintChart({ kind, title, label, entries, emptyText, nowId, isPlaying, onOpen, onPlay, onMenu, moreLabel, onMore }: Props) {
  const leader = entries[0]?.points || 0;
  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.h3}>{title}</Text>
        <Text style={styles.headSub}>Points this week</Text>
      </View>
      {entries.length > 0 ? (
        <View style={{ gap: 6 }} accessibilityLabel={label}>
          {entries.map((entry, i) => (
            <Row key={entry.id} entry={entry} index={i} entries={entries} kind={kind} leader={leader} nowId={nowId} isPlaying={isPlaying} onOpen={onOpen} onPlay={onPlay} onMenu={onMenu} />
          ))}
        </View>
      ) : <Text style={styles.empty}>{emptyText}</Text>}
      {onMore && (
        <Pressable onPress={onMore} style={styles.full}><Text style={styles.fullText}>{moreLabel}</Text></Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10 },
  h3: { color: '#fff', fontSize: 20, fontWeight: '800' },
  headSub: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingRight: 4, borderRadius: 14, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.03)' },
  paint: { position: 'absolute', left: 0, top: 0, bottom: 0, borderTopRightRadius: 30, borderBottomRightRadius: 30, overflow: 'hidden' },
  rank: { width: 34, alignItems: 'center', justifyContent: 'center', gap: 1 },
  rankN: { color: 'rgba(255,255,255,0.8)', fontSize: 18, fontFamily: SERIF, fontStyle: 'italic' },
  rankTop: { color: '#fff', fontSize: 28, lineHeight: 30 },
  open: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  cover: { width: 44, height: 44, borderRadius: 6 },
  name: { color: '#fff', fontSize: 14.5, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 },
  sub: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, marginTop: 1, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 },
  pts: { alignItems: 'flex-end' },
  ptsB: { color: '#fff', fontSize: 14, fontWeight: '800' },
  gap: { color: 'rgba(255,255,255,0.55)', fontSize: 11 },
  play: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  more: { width: 24, height: 40, alignItems: 'center', justifyContent: 'center' },
  empty: { color: 'rgba(255,255,255,0.65)', fontSize: 14, paddingVertical: 12 },
  full: { marginTop: 12, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  fullText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
});
