// src/components/LyricsView.tsx — mobile port of web src/components/LyricsView.jsx.
// ─────────────────────────────────────────────────────────────
// The listener's lyrics view: Now Playing's Lyrics room (embedded, only the
// lines; Now Playing supplies the header and controls), or a full sheet with
// its own play / skip / progress (`full`).
//
//   • Timed lyrics move with the song (LyricsLines). Tap a line to jump.
//   • Words without timing show still, with a short note.
//   • No words: says so.
// The backdrop is the listener's theme colour with white lines (dark lines
// on the yellow theme).
// ─────────────────────────────────────────────────────────────
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { fetchLyrics, SongLyrics } from '../utils/lyricsCache';
import { parseLrc, wordsToLines, formatClock } from '../utils/lrc';
import { useClock, PlayerClock } from '../utils/playerClock';
import LyricsLines from './LyricsLines';

interface Props {
  media: any;
  clock: PlayerClock;
  isPlaying: boolean;
  /** Seconds. */
  duration: number;
  full?: boolean;
  embedded?: boolean;
  /** Theme colour behind the lines (not used when embedded: the host paints it). */
  stageColor?: string;
  tone?: 'light' | 'dark';
  onTogglePlay?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  /** Seconds. */
  onSeek?: (t: number) => void;
  onClose?: () => void;
}

const ProgressBar: React.FC<{ clock: PlayerClock; duration: number; color: string; onSeek?: (t: number) => void }> = ({ clock, duration, color, onSeek }) => {
  const t = useClock(clock, (s) => Math.floor(s * 2) / 2);
  const pct = duration > 0 ? Math.min(100, (t / duration) * 100) : 0;
  const [w, setW] = useState(1);
  return (
    <View>
      <Pressable
        onLayout={(e) => setW(e.nativeEvent.layout.width || 1)}
        onPress={(e) => { if (duration) onSeek?.((e.nativeEvent.locationX / w) * duration); }}
        style={styles.bar}
        accessibilityRole="adjustable"
        accessibilityLabel="Seek"
        accessibilityValue={{ text: `${formatClock(t)} of ${formatClock(duration)}` }}
      >
        <View style={[styles.barTrack, { backgroundColor: `${color}33` }]}>
          <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: color }]} />
        </View>
      </Pressable>
      <View style={styles.times}>
        <Text style={[styles.time, { color }]}>{formatClock(t)}</Text>
        <Text style={[styles.time, { color }]}>{formatClock(duration)}</Text>
      </View>
    </View>
  );
};

export default function LyricsView({
  media, clock, isPlaying, duration, full = false, embedded = false, stageColor = '#163387', tone = 'light',
  onTogglePlay, onPrev, onNext, onSeek, onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const songId = media?.id || media?.songId;
  const [data, setData] = useState<SongLyrics | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    fetchLyrics(songId).then((d) => { if (alive) setData(d || { lyrics: '', syncedLyrics: '' }); });
    return () => { alive = false; };
  }, [songId]);

  const timed = useMemo(() => parseLrc(data?.syncedLyrics), [data]);
  const plain = useMemo(() => wordsToLines(data?.lyrics).map((text) => ({ text, t: null })), [data]);
  const mode = !data ? 'loading' : timed.length ? 'timed' : plain.length ? 'plain' : 'none';
  const ink = tone === 'dark' ? '#0c1018' : '#ffffff';
  const soft = tone === 'dark' ? 'rgba(12,16,24,0.7)' : 'rgba(255,255,255,0.72)';

  return (
    <View
      style={[styles.stage, !embedded && { backgroundColor: stageColor, paddingTop: insets.top, paddingBottom: insets.bottom }]}
      accessibilityLabel={`Lyrics: ${media?.title || 'this song'}`}
    >
      {!embedded && (
        <View style={styles.head}>
          {media?.artwork ? <Image source={{ uri: media.artwork }} style={styles.art} /> : null}
          <View style={styles.who}>
            <Text style={[styles.title, { color: ink }]} numberOfLines={1}>{media?.title}</Text>
            <Text style={[styles.artist, { color: soft }]} numberOfLines={1}>{media?.artist}</Text>
          </View>
          <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close lyrics" hitSlop={8}>
            <Svg width={22} height={22} viewBox="0 0 24 24" fill="none"><Path d="M6 9l6 6 6-6" stroke={ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></Svg>
          </Pressable>
        </View>
      )}

      <View style={styles.body}>
        {mode === 'loading' && <Text style={[styles.msg, { color: soft }]}>Loading lyrics…</Text>}
        {mode === 'timed' && (
          <LyricsLines
            lines={timed}
            clock={clock}
            size="lg"
            playing={isPlaying}
            tone={tone}
            onSeek={(t) => { onSeek?.(t); if (!isPlaying) onTogglePlay?.(); }}
            label={`Lyrics for ${media?.title || 'this song'}`}
          />
        )}
        {mode === 'plain' && (
          <>
            <Text style={[styles.note, { color: soft }]}>These lyrics aren’t timed yet, so they don’t move with the song.</Text>
            <LyricsLines lines={plain} timed={false} size="lg" tone={tone} />
          </>
        )}
        {mode === 'none' && (
          <View style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: ink }]}>No lyrics for this song yet.</Text>
            <Text style={[styles.msg, { color: soft }]}>When the artist adds them, they’ll show here.</Text>
          </View>
        )}
      </View>

      {full && !embedded && (
        <View style={styles.foot}>
          <ProgressBar clock={clock} duration={duration} color={ink} onSeek={onSeek} />
          <View style={styles.controls}>
            <Pressable onPress={onPrev} accessibilityRole="button" accessibilityLabel="Previous" hitSlop={8}>
              <Svg width={28} height={28} viewBox="0 0 24 24"><Path d="M6 5h2v14H6zM20 5v14L9 12z" fill={ink} /></Svg>
            </Pressable>
            <Pressable onPress={onTogglePlay} style={[styles.play, { backgroundColor: ink }]} accessibilityRole="button" accessibilityLabel={isPlaying ? 'Pause' : 'Play'}>
              <Svg width={28} height={28} viewBox="0 0 24 24">
                <Path d={isPlaying ? 'M6 5h4v14H6zM14 5h4v14h-4z' : 'M8 5v14l11-7z'} fill={stageColor} />
              </Svg>
            </Pressable>
            <Pressable onPress={onNext} accessibilityRole="button" accessibilityLabel="Next" hitSlop={8}>
              <Svg width={28} height={28} viewBox="0 0 24 24"><Path d="M16 5h2v14h-2zM4 5v14l11-7z" fill={ink} /></Svg>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 12 },
  art: { width: 44, height: 44, borderRadius: 8 },
  who: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, fontWeight: '800' },
  artist: { fontSize: 13.5, marginTop: 2 },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minHeight: 0 },
  msg: { fontSize: 15, textAlign: 'center', marginTop: 24, paddingHorizontal: 24 },
  note: { fontSize: 13, textAlign: 'center', paddingHorizontal: 24, paddingTop: 10 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30 },
  emptyTitle: { fontSize: 19, fontWeight: '800', textAlign: 'center' },
  foot: { paddingHorizontal: 22, paddingBottom: 18, gap: 10 },
  bar: { height: 24, justifyContent: 'center' },
  barTrack: { height: 4, borderRadius: 2, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2 },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { fontSize: 12, fontVariant: ['tabular-nums'], opacity: 0.8 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 40, marginTop: 4 },
  play: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
});
