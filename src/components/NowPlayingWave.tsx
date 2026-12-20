// src/components/NowPlayingWave.tsx — mobile port of web src/components/NowPlayingWave.jsx.
// ─────────────────────────────────────────────────────────────
// Now Playing's seek bar, drawn as the song's own waveform.
//
//   • Bars come from the waveform the server measured for the song
//     (utils/songAnalysis). A song not measured yet shows low, even bars.
//   • The part already played is in the listener's theme colour; a white
//     playhead line marks where the song is. Both move with the player's
//     clock, so a tick redraws only this.
//   • Drag or tap anywhere on it to seek. While dragging, the bars follow
//     the finger and the song jumps on release. Screen readers hear
//     "1:12 of 3:19" and can step it.
//   • Moments (when the listener has them on): small faces above the bars at
//     the second each comment was written. Tap one to hear that moment.
//
// Also here, because they read the same clock:
//   <ClockText>     0:42, or -2:18 with `remaining`
//   <ProgressLine>  the thin line at the very bottom while the controls are
//                   tucked away (Lyrics, lean back)
//   <MomentSlot>    the comment that rises under the cover when the song
//                   reaches its moment; otherwise it shows its children
// ─────────────────────────────────────────────────────────────
import React, { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { GestureResponderEvent, Image, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useClock, PlayerClock } from '../utils/playerClock';
import { getAnalysis, subscribeAnalysis, waveformOf } from '../utils/songAnalysis';
import type { Moment } from '../hooks/useSongComments';

const BAR_STEP = 5.5;       // px per bar (3px bar + gap)
const MOMENT_SHOWS_FOR = 6; // seconds a moment stays up under the cover
const PIN_GAP_PCT = 2.6;    // pins closer than this share one spot
const MAX_PINS = 40;

const fmt = (s: number) => {
  const v = Math.max(0, Math.floor(Number(s) || 0));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};

const initials = (name: string) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

function Face({ name, photo, size = 20 }: { name: string; photo: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (photo && !broken) {
    return <Image source={{ uri: photo }} style={[styles.face, { width: size, height: size, borderRadius: size / 2 }]} onError={() => setBroken(true)} />;
  }
  return (
    <View style={[styles.face, styles.faceIni, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[styles.faceText, { fontSize: size * 0.42 }]}>{initials(name)}</Text>
    </View>
  );
}

export function ClockText({ clock, duration = 0, remaining = false, style }: { clock: PlayerClock; duration?: number; remaining?: boolean; style?: any }) {
  const left = useCallback((t: number) => Math.floor(Math.max(0, duration - t)), [duration]);
  const s = useClock(clock, remaining ? left : Math.floor);
  return <Text style={style}>{remaining ? `-${fmt(s)}` : fmt(s)}</Text>;
}

interface Props {
  clock: PlayerClock;
  /** Seconds. */
  duration: number;
  songId?: string | null;
  /** Seconds. */
  onSeek?: (t: number) => void;
  moments?: Moment[] | null;
  onMoment?: (m: Moment) => void;
  color: string;
}

export default function NowPlayingWave({ clock, duration = 0, songId, onSeek, moments = null, onMoment, color }: Props) {
  // The waveform, once the song's measurements are in.
  const wfKey = useSyncExternalStore(
    subscribeAnalysis,
    () => (songId && getAnalysis(songId)?.waveform ? songId : ''),
    () => '',
  );
  const peaks = useMemo(() => (wfKey ? waveformOf(getAnalysis(wfKey)) : null), [wfKey]);

  // As many bars as fit.
  const [width, setWidth] = useState(0);
  const count = width > 0 ? Math.max(24, Math.min(240, Math.floor(width / BAR_STEP))) : 64;

  const heights = useMemo(() => {
    const out = new Array(count);
    if (!peaks || !peaks.length) {
      for (let i = 0; i < count; i += 1) out[i] = 0.22;
      return out;
    }
    let max = 0;
    const per = peaks.length / count;
    for (let i = 0; i < count; i += 1) {
      let p = 0;
      const a = Math.floor(i * per);
      const b = Math.max(a + 1, Math.floor((i + 1) * per));
      for (let k = a; k < b && k < peaks.length; k += 1) p = Math.max(p, peaks[k]);
      out[i] = p;
      max = Math.max(max, p);
    }
    for (let i = 0; i < count; i += 1) out[i] = 0.14 + 0.86 * (max > 0 ? out[i] / max : 0.2);
    return out;
  }, [peaks, count]);

  // Progress, to a tenth of a percent; a finger on the bars wins.
  const select = useCallback((t: number) => (duration > 0 ? Math.min(1000, Math.round((t / duration) * 1000)) : 0), [duration]);
  const live = useClock(clock, select);
  const [drag, setDrag] = useState<number | null>(null);
  const permille = drag ?? live;
  const now = (permille / 1000) * duration;

  const widthRef = useRef(1);
  widthRef.current = width || 1;
  const durRef = useRef(duration);
  durRef.current = duration;
  const seekRef = useRef(onSeek);
  seekRef.current = onSeek;
  const at = (e: GestureResponderEvent) => Math.max(0, Math.min(1000, Math.round((e.nativeEvent.locationX / widthRef.current) * 1000)));
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => setDrag(at(e)),
    onPanResponderMove: (e) => setDrag(at(e)),
    onPanResponderRelease: (e) => {
      const p = at(e);
      setDrag(null);
      if (durRef.current > 0) seekRef.current?.((p / 1000) * durRef.current);
    },
    onPanResponderTerminate: () => setDrag(null),
  }), []);

  // Moment pins, thinned so faces never pile up.
  const pins = useMemo(() => {
    if (!moments || !moments.length || !(duration > 0)) return [];
    const kept: (Moment & { pct: number })[] = [];
    let lastPct = -100;
    for (const m of moments) {
      const pct = Math.min(100, (m.at / duration) * 100);
      if (pct - lastPct < PIN_GAP_PCT) continue;
      kept.push({ ...m, pct });
      lastPct = pct;
      if (kept.length >= MAX_PINS) break;
    }
    return kept;
  }, [moments, duration]);

  const playedTo = (permille / 1000) * count;
  const step = (dir: number) => { if (duration > 0) onSeek?.(Math.max(0, Math.min(duration, now + dir * 5))); };

  return (
    <View style={styles.wave}>
      {moments && (
        <View style={styles.pins}>
          {pins.map((m) => (
            <Pressable
              key={m.id}
              style={[styles.pin, { left: `${m.pct}%` }]}
              onPress={() => onMoment?.(m)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Moment by ${m.name} at ${fmt(m.at)}: ${m.text}`}
            >
              <Face name={m.name} photo={m.photo} />
            </Pressable>
          ))}
        </View>
      )}
      <View
        style={styles.track}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Seek"
        accessibilityValue={{ text: `${fmt(now)} of ${fmt(duration)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      >
        <View style={styles.bars} pointerEvents="none">
          {heights.map((h, i) => (
            <View
              key={i}
              style={[styles.bar, { height: `${Math.round(h * 100)}%`, backgroundColor: i < playedTo ? color : 'rgba(255,255,255,0.28)' }]}
            />
          ))}
        </View>
        <View pointerEvents="none" style={[styles.head, { left: `${permille / 10}%` }]} />
      </View>
      <View style={styles.times}>
        {drag != null ? <Text style={styles.time}>{fmt(now)}</Text> : <ClockText clock={clock} style={styles.time} />}
        <ClockText clock={clock} duration={duration} remaining style={styles.time} />
      </View>
    </View>
  );
}

export function ProgressLine({ clock, duration = 0, color }: { clock: PlayerClock; duration?: number; color: string }) {
  const select = useCallback((t: number) => (duration > 0 ? Math.min(1000, Math.round((t / duration) * 1000)) : 0), [duration]);
  const permille = useClock(clock, select);
  return <View pointerEvents="none" style={[styles.leanline, { width: `${permille / 10}%`, backgroundColor: color }]} />;
}

/** The comment whose moment the song is in right now, if any; otherwise the children. */
export function MomentSlot({ clock, moments, onOpen, children }: { clock: PlayerClock; moments: Moment[] | null; onOpen: () => void; children?: React.ReactNode }) {
  const second = useClock(clock, Math.floor);
  let active: Moment | null = null;
  if (moments && moments.length) {
    for (const m of moments) {
      if (m.at > second) break;
      if (second < m.at + MOMENT_SHOWS_FOR) active = m;
    }
  }
  if (!active) return <>{children}</>;
  return (
    <Pressable
      key={active.id}
      style={({ pressed }) => [styles.moment, pressed && { opacity: 0.85 }]}
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`Moment by ${active.name}: ${active.text}. Open comments`}
    >
      <Face name={active.name} photo={active.photo} size={26} />
      <Text style={styles.momentText} numberOfLines={2}>
        <Text style={styles.momentName}>{active.name} </Text>
        {active.text}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wave: { width: '100%' },
  pins: { height: 26, position: 'relative', marginBottom: 2 },
  pin: { position: 'absolute', top: 2, marginLeft: -10 },
  face: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)' },
  faceIni: { backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  faceText: { color: '#fff', fontWeight: '800' },
  track: { height: 44, justifyContent: 'center' },
  bars: { ...StyleSheet.absoluteFillObject, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bar: { width: 3, borderRadius: 1.5 },
  head: { position: 'absolute', top: 2, bottom: 2, width: 2, marginLeft: -1, borderRadius: 1, backgroundColor: '#fff' },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  time: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontVariant: ['tabular-nums'], fontWeight: '600' },
  leanline: { position: 'absolute', left: 0, bottom: 0, height: 3, borderRadius: 2 },
  moment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  momentText: { flex: 1, color: 'rgba(255,255,255,0.92)', fontSize: 14, lineHeight: 19 },
  momentName: { fontWeight: '800', color: '#fff' },
});
