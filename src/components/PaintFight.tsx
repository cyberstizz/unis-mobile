// src/components/PaintFight.tsx — mobile port of web src/components/PaintFight.jsx.
//
// A race between the top two as two paints fighting for a card:
//   • Each entry's picture is its paint; the share of the card each covers is
//     its share of the top two's points.
//   • The border is a wet paint edge: it bulges, drips and splashes, and each
//     side throws drops onto the other.
//   • When points change the paint creeps to the new split.
//   • The closer the race, the harder the edge churns.
//   • Still for Reduce Motion, for a final ("the paint is dry"), and while the
//     app is in the background.
//   • Only one entry scored: its paint covers most of the card, and an
//     unpainted "Open spot" is left for second place.
// The meter and lead line stay outside, so the numbers never live only in the art.
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient as LG } from 'expo-linear-gradient';
import Svg, { ClipPath, Defs, G, Image as SvgImage, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useUnisTheme, mix } from '../theme/unisTheme';
import { SERIF } from './ui/kit';
import useReducedMotion from '../hooks/useReducedMotion';

const FRAME_MS = 33;
const EASE = 0.06;
const SOLO_SHARE = 0.8;

const f1 = (n: number) => n.toFixed(1);
const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  ` M${f1(cx - rx)},${f1(cy)} a${f1(rx)},${f1(ry)} 0 1,1 ${f1(rx * 2)},0 a${f1(rx)},${f1(ry)} 0 1,1 ${f1(-rx * 2)},0 Z`;

/** The two paint shapes for a W × H card with the leader holding `pct`, at time `t` (web, unchanged). */
export function spill(W: number, H: number, pct: number, t: number) {
  const close = 1 - Math.min(1, Math.abs(pct - 0.5) * 2.4);
  const amp = W * (0.035 + 0.05 * close);
  const x0 = pct * W;
  const xAt = (y: number) => {
    const u = (y / H) * Math.PI * 2;
    return x0 + amp * (0.55 * Math.sin(u * 1.3 + t * 0.7 + 0.4)
      + 0.3 * Math.sin(u * 2.9 - t * 1.1 + 2.1)
      + 0.15 * Math.sin(u * 6.1 + t * 1.9));
  };
  const pts: [number, number][] = [];
  for (let y = -4; y <= H + 4; y += 6) pts.push([xAt(y), y]);
  const edge = pts.map((p, i) => `${i ? 'L' : 'M'}${f1(p[0])},${f1(p[1])}`).join(' ');
  let clipA = `M-4,-4 L${pts.map((p) => `${f1(p[0])},${f1(p[1])}`).join(' L')} L-4,${H + 4} Z`;
  let clipB = '';
  const k = 0.6 + 0.4 * close;
  const scale = H / 210;
  [0.2, 0.52, 0.84].forEach((v, i) => {
    const y = H * v + 6 * Math.sin(t * 0.8 + i);
    const r = ((20 + 10 * Math.sin(t * 0.9 + i * 2)) * k + 8) * scale;
    clipA += ellipse(xAt(y) + r * 0.45, y, r, r * 0.78);
  });
  [0.36, 0.7].forEach((v, i) => {
    const y = H * v + 6 * Math.cos(t * 0.7 + i);
    const r = ((18 + 9 * Math.cos(t * 1.1 + i)) * k + 7) * scale;
    clipB += ellipse(xAt(y) - r * 0.45, y, r, r * 0.8);
  });
  [[0.08, 26, 4.2], [0.2, 54, 2.4], [0.31, 38, 3.2], [0.46, 20, 5.6], [0.58, 66, 2.0],
    [0.66, 44, 3.6], [0.77, 30, 4.4], [0.88, 58, 2.6], [0.95, 22, 3.8]].forEach((s, i) => {
    const y = H * s[0];
    const wob = (1 + 0.25 * Math.sin(t * 1.3 + i)) * scale;
    clipA += ellipse(xAt(y) + s[1] * scale * (0.7 + 0.5 * close), y + 3 * Math.sin(t + i), s[2] * wob, s[2] * wob);
    clipB += ellipse(xAt(H - y) - s[1] * scale * (0.6 + 0.5 * close), H - y, s[2] * 0.9 * wob, s[2] * 0.9 * wob);
  });
  [[0.28, 1], [0.6, -1], [0.74, 1]].forEach((d, i) => {
    const y = H * d[0];
    const len = (10 + 6 * Math.sin(t * 0.6 + i)) * scale;
    if (d[1] > 0) clipA += ellipse(xAt(y) + 6 * scale, y + len, 3.2 * scale, len);
    else clipB += ellipse(xAt(y) - 6 * scale, y + len, 3.2 * scale, len);
  });
  return { clipA, clipB: clipB || 'M0,0 Z', edge, vsX: Math.max(26, Math.min(W - 26, xAt(H * 0.5))) };
}

interface Side { name: string; points: number; photo?: string | null }

interface Props {
  first: Side;
  second?: Side | null;
  /** A final: the paint holds still. */
  dry?: boolean;
  formatPoints?: (n: number) => string;
  onOpenFirst?: () => void;
  onOpenSecond?: () => void;
  height?: number;
}

export default function PaintFight({ first, second, dry = false, formatPoints = (n) => String(n), onOpenFirst, onOpenSecond, height = 210 }: Props) {
  const t = useUnisTheme();
  const reduced = useReducedMotion();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ids = { clipA: `pfa${uid}`, clipB: `pfb${uid}`, gradA: `pfga${uid}`, gradB: `pfgb${uid}` };

  const share = second ? (first.points + second.points > 0 ? first.points / (first.points + second.points) : 0.5) : SOLO_SHARE;
  const pctA = second ? Math.round(share * 100) : 100;

  const [w, setW] = useState(358);
  const [fg, setFg] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setFg(s === 'active'));
    return () => sub.remove();
  }, []);

  const still = dry || reduced;
  const [shown, setShown] = useState(share);
  const [tick, setTick] = useState(0);
  const targetRef = useRef(share);
  targetRef.current = share;

  useEffect(() => {
    if (still) { setShown(share); return undefined; }
    if (!fg) return undefined;
    let raf = 0;
    let last = 0;
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      if (now - last < FRAME_MS) return;
      last = now;
      setTick((v) => v + 0.05);
      setShown((v) => {
        const next = v + (targetRef.current - v) * EASE;
        return Math.abs(next - targetRef.current) < 0.0005 ? targetRef.current : next;
      });
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [still, fg, share]);

  const h = height;
  const paint = useMemo(() => spill(w, h, still ? share : shown, still ? 0 : tick), [w, h, shown, tick, share, still]);

  const paintOf = (side: Side, grad: string) => (side.photo
    ? <SvgImage href={{ uri: side.photo }} x={0} y={0} width={w} height={h} preserveAspectRatio="xMidYMid slice" />
    : <Rect width={w} height={h} fill={`url(#${grad})`} />);

  const label = second
    ? `${first.name} ${pctA} percent, ${second.name} ${100 - pctA} percent of the top two’s points`
    : `${first.name} is the only one with points`;

  return (
    <View style={[styles.pf, { height }]} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width) || 358)} accessible accessibilityLabel={label}>
      <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={ids.gradA} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={mix(t.primary, '#ffffff', 0.4)} />
            <Stop offset="1" stopColor={mix(t.primary, '#000000', 0.55)} />
          </LinearGradient>
          <LinearGradient id={ids.gradB} x1="1" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#6fd0ff" />
            <Stop offset="1" stopColor="#0d1f4d" />
          </LinearGradient>
          <ClipPath id={ids.clipA}><Path d={paint.clipA} /></ClipPath>
          <ClipPath id={ids.clipB}><Path d={paint.clipB} /></ClipPath>
        </Defs>
        {second ? paintOf(second, ids.gradB) : <Rect width={w} height={h} fill="#0c1018" />}
        <G clipPath={`url(#${ids.clipA})`}>{paintOf(first, ids.gradA)}</G>
        {second && <G clipPath={`url(#${ids.clipB})`}>{paintOf(second, ids.gradB)}</G>}
        <Path d={paint.edge} fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth={9} />
        <Path d={paint.edge} fill="none" stroke="rgba(0,0,0,0.5)" strokeWidth={5} />
        <Path d={paint.edge} fill="none" stroke="rgba(255,255,255,0.32)" strokeWidth={1.2} transform="translate(-1.5,-1)" />
      </Svg>
      <LG colors={['rgba(7,9,15,0)', 'rgba(7,9,15,0.84)']} style={styles.fade} pointerEvents="none" />

      <Text style={[styles.pct, { left: 14 }]}>{pctA}%</Text>
      {second && <Text style={[styles.pct, { right: 14 }]}>{100 - pctA}%</Text>}
      {second && (
        <View style={[styles.vs, { left: paint.vsX - 17 }]} pointerEvents="none">
          <Text style={styles.vsText}>vs</Text>
        </View>
      )}

      <Pressable onPress={onOpenFirst} style={[styles.who, { left: 12, alignItems: 'flex-start' }]} accessibilityLabel={`Open ${first.name}, first with ${formatPoints(first.points)} points`}>
        <Text style={styles.rank}>01</Text>
        <Text style={styles.name} numberOfLines={1}>{first.name}</Text>
        <Text style={styles.pts}>{formatPoints(first.points)} pts</Text>
      </Pressable>
      {second ? (
        <Pressable onPress={onOpenSecond} style={[styles.who, { right: 12, alignItems: 'flex-end' }]} accessibilityLabel={`Open ${second.name}, second with ${formatPoints(second.points)} points`}>
          <Text style={styles.rank}>02</Text>
          <Text style={[styles.name, { textAlign: 'right' }]} numberOfLines={1}>{second.name}</Text>
          <Text style={styles.pts}>{formatPoints(second.points)} pts</Text>
        </Pressable>
      ) : (
        <View style={[styles.who, { right: 12, alignItems: 'flex-end' }]}>
          <View style={styles.openSlot}><Text style={styles.openQ}>?</Text></View>
          <Text style={styles.rank}>02</Text>
          <Text style={[styles.name, styles.openName]}>Open spot</Text>
        </View>
      )}
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.65)', textShadowRadius: 10, textShadowOffset: { width: 0, height: 2 } };
const styles = StyleSheet.create({
  pf: { borderRadius: 14, overflow: 'hidden', backgroundColor: '#0c1018' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 92 },
  pct: { position: 'absolute', top: 12, color: '#fff', fontSize: 28, lineHeight: 30, fontWeight: '800', letterSpacing: -0.5, fontVariant: ['tabular-nums'], ...shadow },
  vs: { position: 'absolute', top: '50%', marginTop: -17, width: 34, height: 34, borderRadius: 17, backgroundColor: '#07090f', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  vsText: { color: '#f3f5fa', fontFamily: SERIF, fontStyle: 'italic', fontSize: 15 },
  who: { position: 'absolute', bottom: 10, maxWidth: '44%', gap: 1 },
  rank: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: '700', letterSpacing: 0.9, fontVariant: ['tabular-nums'] },
  name: { color: '#fff', fontSize: 17, lineHeight: 22, fontWeight: '800', ...shadow },
  pts: { color: 'rgba(255,255,255,0.82)', fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  openSlot: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#262d3d', alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  openQ: { color: '#8b93a6', fontWeight: '700' },
  openName: { fontSize: 15, fontWeight: '600', color: '#a3abbd' },
});
