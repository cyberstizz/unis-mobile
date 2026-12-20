// src/components/LyricsLines.tsx — mobile port of web src/components/LyricsLines.jsx.
// ─────────────────────────────────────────────────────────────
// The moving lyrics: the line being sung is lit, the ones ahead wait dimmed,
// and the list glides so the current line sits a little above the middle.
// Tap a line to jump the song there (when onSeek is given).
//
// The clock is the player's live clock (utils/playerClock), read ten times a
// second; the list only re-renders when the line changes.
//
// If the listener scrolls by hand, following stops and a "Back to the song"
// pill appears; tapping it snaps back.
//
// Colours: white lines on the theme colour (dark lines on the yellow theme),
// supplied by the host through `tone`.
// ─────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useClock, PlayerClock } from '../utils/playerClock';
import { activeIndex } from '../utils/lrc';

export interface LyricLine {
  t: number | null;
  text: string;
}

interface Props {
  lines: LyricLine[];
  clock?: PlayerClock | null;
  timed?: boolean;
  onSeek?: (t: number) => void;
  size?: 'lg' | 'md';
  label?: string;
  playing?: boolean;
  /** 'light' = white lines (default), 'dark' = dark lines (yellow theme). */
  tone?: 'light' | 'dark';
}

const noClock: PlayerClock = { get: () => 0, set: () => {}, subscribe: () => () => {} };

export default function LyricsLines({
  lines,
  clock,
  timed = true,
  onSeek,
  size = 'lg',
  label = 'Lyrics',
  playing = true,
  tone = 'light',
}: Props) {
  const box = useRef<ScrollView | null>(null);
  const tops = useRef<number[]>([]);
  const heights = useRef<number[]>([]);
  const [boxH, setBoxH] = useState(0);
  const [away, setAway] = useState(false);
  const [reduced, setReduced] = useState(false);
  const dragging = useRef(false);

  const pick = useCallback((t: number) => (timed ? activeIndex(lines, t) : -1), [lines, timed]);
  const index = useClock(clock || noClock, pick);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {});
  }, []);

  // Keep the current line in view, unless the listener scrolled away.
  useEffect(() => {
    if (!timed || away || !boxH) return;
    const i = Math.max(index, 0);
    const top = tops.current[i];
    if (top == null) return;
    const y = top - boxH * 0.36 + (heights.current[i] || 0) / 2;
    box.current?.scrollTo({ y: Math.max(0, y), animated: !reduced });
  }, [index, away, timed, reduced, boxH]);

  const onLineLayout = (i: number) => (e: LayoutChangeEvent) => {
    tops.current[i] = e.nativeEvent.layout.y;
    heights.current[i] = e.nativeEvent.layout.height;
  };

  const jump = (line: LyricLine) => {
    if (!onSeek || line.t == null) return;
    setAway(false);
    onSeek(line.t);
  };

  const base = tone === 'dark' ? '12,16,24' : '255,255,255';
  const big = size === 'lg';

  return (
    <View style={styles.wrap}>
      <ScrollView
        ref={box}
        style={styles.box}
        contentContainerStyle={{ paddingVertical: boxH * 0.36 }}
        onLayout={(e) => setBoxH(e.nativeEvent.layout.height)}
        showsVerticalScrollIndicator={false}
        // A finger on the list stops it following the song.
        onScrollBeginDrag={() => { dragging.current = true; if (timed) setAway(true); }}
        onScrollEndDrag={() => { dragging.current = false; }}
        accessibilityLabel={label}
      >
        {lines.map((line, i) => {
          const state = !timed ? 'static' : i === index ? 'now' : i < index ? 'past' : 'next';
          const opacity = state === 'now' || state === 'static' ? 1 : state === 'past' ? 0.5 : 0.38;
          const canJump = timed && !!onSeek && line.t != null;
          return (
            <Pressable
              key={`${i}-${line.text}`}
              onLayout={onLineLayout(i)}
              disabled={!canJump}
              onPress={() => jump(line)}
              accessibilityRole={canJump ? 'button' : 'text'}
              accessibilityState={{ selected: state === 'now' }}
              style={styles.linePress}
            >
              <Text
                style={[
                  big ? styles.lineLg : styles.lineMd,
                  { color: `rgba(${base},${opacity})` },
                  state === 'now' && styles.lineNow,
                ]}
              >
                {line.text || ' '}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {timed && away && playing && (
        <Pressable
          style={[styles.back, { backgroundColor: tone === 'dark' ? 'rgba(12,16,24,0.85)' : 'rgba(255,255,255,0.92)' }]}
          onPress={() => setAway(false)}
          accessibilityRole="button"
        >
          <Text style={[styles.backText, { color: tone === 'dark' ? '#fff' : '#0c1018' }]}>Back to the song</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, minHeight: 0 },
  box: { flex: 1 },
  linePress: { paddingHorizontal: 24, paddingVertical: 7 },
  lineLg: { fontSize: 26, lineHeight: 33, fontWeight: '700', letterSpacing: -0.2 },
  lineMd: { fontSize: 19, lineHeight: 25, fontWeight: '700' },
  lineNow: { fontWeight: '800' },
  back: {
    position: 'absolute',
    bottom: 14,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  backText: { fontSize: 13.5, fontWeight: '700' },
});
