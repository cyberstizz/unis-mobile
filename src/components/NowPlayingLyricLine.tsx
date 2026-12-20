// src/components/NowPlayingLyricLine.tsx — mobile port of web src/components/NowPlayingLyricLine.jsx.
// ─────────────────────────────────────────────────────────────
// The line being sung, under the cover on Now Playing (like Spotify's lyric
// preview), with the next line faded beneath it. Tap it and the Lyrics room
// opens.
//
//   • Only for songs with timed lyrics. Untimed or none: renders nothing, so
//     the cover keeps its full size.
//   • Intros and instrumental breaks show three soft dots with the line
//     that's coming next.
//   • Reads the player's clock only while Now Playing is open (`live`) and
//     re-renders only when the line (or the break) changes.
//   • On/off is a per-device setting (utils/lyricLinePref), switched from
//     Now Playing's ⋯ menu; the player simply doesn't render this when off.
// ─────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { fetchLyrics } from '../utils/lyricsCache';
import { parseLrc, LEAD_SECONDS, LrcLine } from '../utils/lrc';
import { useClock, PlayerClock } from '../utils/playerClock';

// A break: the next line is at least this far off, and the current one has
// been up this long.
const BREAK_GAP = 12;
const BREAK_AFTER = 7;
// After the last line, it stays up this long before the dots.
const END_HOLD = 8;

/** "index:rest" — the line being sung (-1 before the first) and whether it's a break. */
function lineKey(lines: LrcLine[], now: number): string {
  const t = now + LEAD_SECONDS;
  let i = -1;
  for (let k = 0; k < lines.length; k += 1) {
    if (lines[k].t <= t) i = k; else break;
  }
  if (i < 0) return '-1:1';
  const next = lines[i + 1];
  const shownFor = t - lines[i].t;
  const rest = next ? next.t - lines[i].t >= BREAK_GAP && shownFor >= BREAK_AFTER : shownFor >= END_HOLD;
  return `${i}:${rest ? 1 : 0}`;
}

const stillClock: PlayerClock = { get: () => 0, set: () => {}, subscribe: () => () => {} };

interface Props {
  media: any;
  clock: PlayerClock;
  onOpen: () => void;
  /** Only read the clock while Now Playing is open. */
  live?: boolean;
}

export default function NowPlayingLyricLine({ media, clock, onOpen, live = true }: Props) {
  const songId = media?.id || media?.songId;
  const [lines, setLines] = useState<LrcLine[]>([]);

  useEffect(() => {
    let alive = true;
    setLines([]);
    fetchLyrics(songId).then((d) => { if (alive) setLines(parseLrc(d?.syncedLyrics)); });
    return () => { alive = false; };
  }, [songId]);

  const pick = useCallback((t: number) => lineKey(lines, t), [lines]);
  const key = useClock(live && lines.length ? clock : stillClock, pick);

  const view = useMemo(() => {
    if (!lines.length) return null;
    const [is, rs] = key.split(':');
    const index = Number(is);
    const rest = rs === '1';
    const current = !rest && index >= 0 ? lines[index].text : '';
    const upcoming = lines[index + 1]?.text || '';
    return { index, rest, current, upcoming };
  }, [lines, key]);

  if (!view) return null;

  const label = view.rest
    ? `Lyrics. ${view.upcoming ? `Next: ${view.upcoming}. ` : ''}Open the full lyrics`
    : `Lyrics: ${view.current}. Open the full lyrics`;

  return (
    <Pressable onPress={onOpen} style={({ pressed }) => [styles.line, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.text}>
        {view.rest ? (
          <View style={styles.dots}>
            <View style={styles.dot} /><View style={styles.dot} /><View style={styles.dot} />
          </View>
        ) : (
          <Text key={view.index} style={styles.now} numberOfLines={2}>{view.current}</Text>
        )}
        <Text style={styles.next} numberOfLines={1}>{view.upcoming || ' '}</Text>
      </View>
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" stroke="rgba(255,255,255,0.7)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4, paddingVertical: 6 },
  text: { flex: 1, minWidth: 0 },
  now: { color: '#fff', fontSize: 18, lineHeight: 23, fontWeight: '800' },
  next: { color: 'rgba(255,255,255,0.5)', fontSize: 14.5, marginTop: 3, fontWeight: '600' },
  dots: { flexDirection: 'row', gap: 6, height: 23, alignItems: 'center' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.75)' },
});
