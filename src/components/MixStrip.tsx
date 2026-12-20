// src/components/MixStrip.tsx — mobile port of web src/MixStrip.jsx.
//
// The two-lane waveform view of a transition: the outgoing song on top, the
// incoming song below, lined up on the outgoing song's bar grid. Shows the
// mix window, each song's volume curve (solid) and filter or echo curve
// (dashed), bar numbers, and a playhead.
//
// Everything is drawn from the plan (utils/mixPlanner) and the songs'
// measured waveforms, so what you see is exactly what the engine plays.
import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Polyline, Rect } from 'react-native-svg';
import { peakBetween } from '../utils/songAnalysis';
import type { MixPlan } from '../utils/mixPlanner';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

interface Props {
  plan: MixPlan | null | undefined;
  wfA: Float32Array | null;
  wfB: Float32Array | null;
  durA: number | null;
  durB: number | null;
  /** A-time of the playhead, or null to hide it. */
  now?: number | null;
  columns?: number;
  height?: number;
  labelA?: React.ReactNode;
  labelB?: React.ReactNode;
  /** The incoming lane's colour (the listener's theme). */
  colorB: string;
}

export default function MixStrip({
  plan, wfA, wfB, durA, durB, now = null, columns = 60, height = 34, labelA = null, labelB = null, colorB,
}: Props) {
  const [w, setW] = useState(300);
  const view = useMemo(() => {
    if (!plan) return null;
    const bar = plan.barSec || 2;
    const pad = plan.bars ? 2 * bar : Math.max(2, plan.win * 0.6);
    const x0 = plan.aStart - pad;
    const x1 = Math.max(plan.windowEnd, plan.aEnd) + pad;
    const span = x1 - x0;
    const pct = (x: number) => ((x - x0) / span) * 100;
    const cv = plan.curves;
    const blended = plan.style === 'fade' || plan.style === 'rise' || plan.style === 'bass' || plan.kind === 'crossfade';
    const aStop = blended ? plan.windowEnd : plan.cutAt;
    const rate = plan.rate || 1;
    const bAt = (x: number) => plan.bStart + (x - plan.bStartAt) * rate;

    const colsA: { x: number; h: number; g: number }[] = [];
    const colsB: { x: number; h: number; g: number }[] = [];
    const dt = span / columns;
    for (let i = 0; i < columns; i += 1) {
      const x = x0 + (i + 0.5) * dt;
      let ha = 0; let hb = 0;
      if (x <= aStop + dt * 0.5 && x >= 0) {
        ha = wfA ? peakBetween(wfA, durA || 0, x - dt / 2, x + dt / 2) : 0.5 + 0.3 * Math.abs(Math.sin(i * 1.7));
      }
      if (x >= plan.bStartAt) {
        const bt = bAt(x);
        hb = wfB ? peakBetween(wfB, durB || 0, bt - (dt * rate) / 2, bt + (dt * rate) / 2) : 0.5 + 0.3 * Math.abs(Math.sin(i * 2.3));
      }
      colsA.push({ x, h: ha > 0 ? Math.max(2, Math.round(ha * height)) : 0, g: cv.gA(x) });
      colsB.push({ x, h: hb > 0 ? Math.max(2, Math.round(hb * height)) : 0, g: cv.gB(x) });
    }

    const pts = (f: ((x: number) => number) | null, a: number, b: number) => {
      if (!f || b <= a) return '';
      const out: string[] = [];
      for (let j = 0; j <= 80; j += 1) {
        const x = a + ((b - a) * j) / 80;
        out.push(`${pct(x).toFixed(2)},${(2 + (1 - clamp(f(x), 0, 1)) * (height - 4)).toFixed(1)}`);
      }
      return out.join(' ');
    };
    const curves = {
      ca: pts(cv.gA, x0, Math.min(x1, aStop + bar * 0.25)),
      cb: pts(cv.gB, Math.max(x0, plan.bStartAt - bar * 0.25), x1),
      fa: cv.fa ? pts(cv.fa, cv.echoEnd ? plan.cutAt - plan.beatSec * 1.5 : x0, cv.echoEnd ? Math.min(x1, cv.echoEnd) : aStop) : '',
      fb: cv.fb ? pts(cv.fb, Math.max(x0, plan.bStartAt), x1) : '',
    };

    const ticks: { x: number; l: string }[] = [];
    if (plan.bars) {
      for (let k = -2; k <= plan.bars + 2; k += 1) {
        const x = plan.aStart + k * bar;
        if (x < x0 - 0.01 || x > x1 + 0.01) continue;
        let l = '';
        if (k < 0) l = `−${-k}`; else if (k < plan.bars) l = String(k + 1); else if (k > plan.bars) l = `+${k - plan.bars}`;
        ticks.push({ x: pct(x), l });
      }
    }
    return {
      pct, colsA, colsB, curves, ticks,
      winL: pct(plan.aStart), winW: pct(plan.windowEnd) - pct(plan.aStart),
      showWin: blended, mark: !blended ? pct(plan.cutAt) : null,
    };
  }, [plan, wfA, wfB, durA, durB, columns, height]);

  if (!view) return null;
  const head = now == null ? null : clamp(view.pct(now), 0, 100);
  const colW = w / columns;

  const lane = (cols: typeof view.colsA, color: string, ca: string, fa: string) => (
    <View style={{ height }}>
      <Svg width={w} height={height} style={StyleSheet.absoluteFill}>
        {cols.map((c, i) => (c.h > 0 ? (
          <Rect
            key={i}
            x={i * colW + colW * 0.2}
            y={(height - c.h) / 2}
            width={Math.max(1, colW * 0.6)}
            height={c.h}
            rx={1}
            fill={color}
            opacity={(now != null && c.x <= now ? 1 : 0.42) * (0.28 + 0.72 * c.g)}
          />
        ) : null))}
      </Svg>
      <Svg width={w} height={height} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        {!!ca && <Polyline points={ca} fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth={3} vectorEffect="non-scaling-stroke" />}
        {!!ca && <Polyline points={ca} fill="none" stroke="#fff" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />}
        {!!fa && <Polyline points={fa} fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth={1.2} strokeDasharray="3,3" vectorEffect="non-scaling-stroke" />}
      </Svg>
    </View>
  );

  return (
    <View onLayout={(e) => setW(Math.max(100, e.nativeEvent.layout.width))}>
      <View>
        {view.showWin && <View pointerEvents="none" style={[styles.win, { left: `${view.winL}%`, width: `${view.winW}%` }]} />}
        {view.mark != null && <View pointerEvents="none" style={[styles.mark, { left: `${view.mark}%` }]} />}
        {view.ticks.map((t, i) => <View key={`g${i}`} pointerEvents="none" style={[styles.grid, { left: `${t.x}%` }]} />)}
        {labelA}
        {lane(view.colsA, '#d9dce4', view.curves.ca, view.curves.fa)}
        <View style={{ height: 6 }} />
        {labelB}
        {lane(view.colsB, colorB, view.curves.cb, view.curves.fb)}
        {head != null && (
          <Svg pointerEvents="none" width={w} height="100%" style={StyleSheet.absoluteFill}>
            <Line x1={(head / 100) * w} x2={(head / 100) * w} y1={0} y2="100%" stroke="#fff" strokeWidth={1.5} />
          </Svg>
        )}
      </View>
      {view.ticks.length > 0 && (
        <View style={styles.ticks}>
          {view.ticks.map((t, i) => (
            <Text key={`t${i}`} style={[styles.tick, { left: `${t.x}%` }]}>{t.l}</Text>
          ))}
        </View>
      )}
    </View>
  );
}

/** "Lenox After Dark · 92 BPM · 8A" label row above a lane. */
export function LaneLabel({ art, text, right }: { art?: string | null; text: string; right?: string | null }) {
  return (
    <View style={styles.label}>
      {art ? <Image source={{ uri: art }} style={styles.labelArt} /> : <View style={styles.labelDot} />}
      <Text style={styles.labelText} numberOfLines={1}>{text}</Text>
      {!!right && <Text style={styles.labelRight}>{right}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  win: { position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 6 },
  mark: { position: 'absolute', top: 0, bottom: 0, width: 1.5, backgroundColor: 'rgba(255,255,255,0.6)' },
  grid: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.14)' },
  ticks: { height: 14, marginTop: 3 },
  tick: { position: 'absolute', marginLeft: -6, width: 12, textAlign: 'center', color: 'rgba(255,255,255,0.5)', fontSize: 9.5, fontVariant: ['tabular-nums'] },
  label: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
  labelArt: { width: 14, height: 14, borderRadius: 3 },
  labelDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.5)' },
  labelText: { flex: 1, color: 'rgba(255,255,255,0.78)', fontSize: 11.5, fontWeight: '600' },
  labelRight: { color: 'rgba(255,255,255,0.5)', fontSize: 11, fontVariant: ['tabular-nums'] },
});
