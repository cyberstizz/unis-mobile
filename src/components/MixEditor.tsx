// src/components/MixEditor.tsx — mobile port of web src/MixEditor.jsx
// (the phone 'sheet' variant; web's desktop page has no phone equivalent).
//
// One transition between two songs of a playlist, drawn from the songs' real
// waveforms and beat grids (components/MixStrip).
//
//   Style   Auto · Fade · Rise · Bass swap · Echo out · Cut · None
//   Length  2 · 4 · 8 · 16 bars (lengths longer than the outro are off)
//   Start   1 bar earlier / later, never before the outro begins
//   Preview plays it exactly as the player will (utils/mixPreview, on its own
//           decks); Save keeps it for everyone with Unis Mix on; Reset goes
//           back to Auto. ‹ › step to the previous / next transition.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react-native';
import MixStrip, { LaneLabel } from './MixStrip';
import Sheet from './ui/Sheet';
import axiosInstance from '../services/axiosInstance';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { usePlayer } from '../context/PlayerContext';
import { emitAppEvent } from '../utils/appEvents';
import { loadAnalysis, getAnalysis, subscribeAnalysis, waveformOf } from '../utils/songAnalysis';
import { planTransition, STYLES, STYLE_NAMES, levelGain, type MixStyle } from '../utils/mixPlanner';
import { getPlaybackSettings, LEVEL_TARGETS } from '../utils/playbackSettings';
import { startPreview, stopPreview } from '../utils/mixPreview';
import { useUnisTheme, rgba } from '../theme/unisTheme';

const LENS = [2, 4, 8, 16];
const MIX_ON: any = { transitions: 'mix', mixReleases: true };
const idOf = (t: any) => t?.songId || t?.id;
const urlOf = (t: any) => t?.url || t?.fileUrl || null;
const mmss = (s: number) => { const v = Math.max(0, Math.floor(s || 0)); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
const bpmText = (a: any) => (a?.bpm ? `${Math.round(a.bpm)} BPM` : '— BPM');

function what(style: string, plan: any): [string, string] {
  const n = plan?.bars || 0;
  const half = Math.max(1, Math.round(n / 2));
  const bb = (x: number) => `${x} ${x === 1 ? 'bar' : 'bars'}`;
  switch (style) {
    case 'fade': return [`Fades out over ${bb(n || 1)}, following a smooth curve.`, `Fades in over the same ${bb(n || 1)}, equal-power, so the middle never dips.`];
    case 'rise': return ['A filter sweeps up and thins out its bass, then it fades in the last part.', `Comes in muffled and opens up to full brightness by bar ${Math.max(1, Math.round(n * 0.9))}.`];
    case 'echo': return [`Its last beat feeds an echo, it stops on bar ${half + 1}, and the echo dies away over 2 bars.`, 'Starts clean on that bar line, at its own speed.'];
    case 'cut': return [`Stops dead on bar ${half + 1}.`, 'Starts on the same beat. No overlap.'];
    case 'none': return ['Plays all the way to its end.', 'Starts right after, with no gap and no blend.'];
    default: return [`Plays at full volume, beat-locked. Loses its bass on bar ${half + 1}, then fades out.`, `Comes in without its bass, and gets it on bar ${half + 1} when the basslines swap.`];
  }
}

interface Props {
  playlistId: string;
  tracks: any[];
  index: number;
  mix: any;
  canEdit: boolean;
  ownerName?: string;
  onClose: () => void;
  onNavigatePair: (i: number) => void;
  onSaved: (mix: any) => void;
}

export default function MixEditor({ playlistId, tracks, index, mix, canEdit, ownerName, onClose, onNavigatePair, onSaved }: Props) {
  const t = useUnisTheme();
  const feedback = useFeedback();
  const { isPlaying, togglePlayPause } = usePlayer();
  const a = tracks[index];
  const b = tracks[index + 1];
  const [, bump] = useState(0);
  useEffect(() => subscribeAnalysis(() => bump((n) => n + 1)), []);
  useEffect(() => { if (a && b) loadAnalysis([a, b]); }, [a, b]);

  const saved = useMemo(() => (mix?.transitions || []).find((x: any) => x.fromSongId === idOf(a) && x.toSongId === idOf(b)) || null, [mix, a, b]);
  const [style, setStyle] = useState<MixStyle>('auto');
  const [bars, setBars] = useState<number | null>(null);
  const [shift, setShift] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [px, setPx] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStyle(saved?.style || 'auto');
    setBars(saved && saved.style !== 'auto' ? saved.bars : null);
    setShift(saved?.startShift || 0);
    setDirty(false);
    stopPreview();
    setPreviewing(false);
    setPx(null);
  }, [index, saved]);
  useEffect(() => () => stopPreview(), []);

  const anA: any = getAnalysis(a);
  const anB: any = getAnalysis(b);
  const durA = anA?.durationMs ? anA.durationMs / 1000 : (a?.duration > 1000 ? a.duration / 1000 : 200);
  const durB = anB?.durationMs ? anB.durationMs / 1000 : (b?.duration > 1000 ? b.duration / 1000 : 200);
  const autoPlan: any = useMemo(() => planTransition({ a: anA, b: anB, durA, durB, settings: MIX_ON } as any), [anA, anB, durA, durB]);
  const effStyle = style === 'auto' ? (autoPlan?.style || 'fade') : style;
  const plan: any = useMemo(() => {
    if (style === 'none') return null;
    const override = style === 'auto' && bars == null && shift === 0 ? null : { style: effStyle, bars: bars || autoPlan?.bars || 4, startShift: shift };
    return planTransition({ a: anA, b: anB, durA, durB, settings: MIX_ON, override } as any);
  }, [style, effStyle, bars, shift, anA, anB, durA, durB, autoPlan]);

  const outro = useMemo(() => {
    if (!anA?.bpm || anA.downbeatMs == null) return { bars: 0, start: null as number | null, bar: 2 };
    const bar = 240 / anA.bpm;
    const down = anA.downbeatMs / 1000;
    const tail = (anA.tailSilenceMs ?? durA * 1000) / 1000;
    const o = Math.max(anA.outroStartMs != null ? anA.outroStartMs / 1000 : tail, down);
    const start = down + Math.max(0, Math.ceil((o - down) / bar - 0.05)) * bar;
    return { bars: Math.max(0, Math.floor((tail - start) / bar + 0.05)), start, bar };
  }, [anA, durA]);

  const currentBars = plan?.bars || bars || autoPlan?.bars || 4;
  const maxShift = Math.max(0, outro.bars - currentBars);
  const target = (LEVEL_TARGETS as any)[getPlaybackSettings().level];
  const gA = levelGain({ analysis: anA, target } as any);
  const gB = levelGain({ analysis: anB, target } as any);
  const [wA, wB] = what(effStyle, plan);

  const pickStyle = (k: MixStyle) => {
    if (!canEdit) return;
    setDirty(true);
    if (k === 'auto') { setStyle('auto'); setBars(null); setShift(0); return; }
    setStyle(k);
  };
  const pickBars = (n: number) => {
    if (!canEdit) return;
    if (n > outro.bars && outro.bars > 0) { feedback.info(`${n} bars needs a ${Math.round(n * outro.bar)} s outro; this one is ${Math.round(outro.bars * outro.bar)} s`, { id: 'mx-len' }); return; }
    setDirty(true);
    if (style === 'auto') setStyle(effStyle as MixStyle);
    setBars(n);
    setShift((s) => Math.min(s, Math.max(0, outro.bars - n)));
  };
  const nudge = (d: number) => {
    if (!canEdit) return;
    if (d < 0 && shift <= 0) { feedback.info('It can’t start before the outro: it would talk over the last verse', { id: 'mx-start' }); return; }
    if (d > 0 && shift >= maxShift) { feedback.info('That’s as late as it goes: the song ends right after', { id: 'mx-start' }); return; }
    setDirty(true);
    if (style === 'auto') setStyle(effStyle as MixStyle);
    if (!bars) setBars(currentBars);
    setShift(shift + d);
  };

  const togglePreview = async () => {
    if (previewing) { stopPreview(); setPreviewing(false); return; }
    if (!plan || !urlOf(a) || !urlOf(b)) { feedback.info(style === 'none' ? 'With None, the songs just play back to back.' : 'This mix can’t be previewed yet.', { id: 'mx-prev' }); return; }
    if (isPlaying) togglePlayPause();
    setPreviewing(true);
    await startPreview({ urlA: urlOf(a), urlB: urlOf(b), plan, gainA: gA, gainB: gB, onTime: (x) => setPx(x), onEnd: () => setPreviewing(false), onError: (m) => feedback.error(m, { id: 'mx-prev' }) });
  };

  const changed = (data: any) => {
    onSaved(data);
    emitAppEvent('playlist-mix-changed', { playlistId });
  };
  const save = async () => {
    if (!canEdit || busy) return;
    setBusy(true);
    try {
      const res = await axiosInstance.put(`/v1/playlists/${playlistId}/mix/transition`, { fromSongId: idOf(a), toSongId: idOf(b), style, bars: style === 'auto' ? 4 : (bars || currentBars), startShift: shift });
      changed(res.data);
      setDirty(false);
      feedback.success('Transition saved · everyone with Unis Mix on hears it', { id: 'mx-save' });
    } catch (err) {
      feedback.error(errorMessage(err, 'Couldn’t save the transition. Try again.'), { id: 'mx-save' });
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    if (!canEdit || busy) return;
    setStyle('auto'); setBars(null); setShift(0);
    if (!saved) { setDirty(false); feedback.info('Back to Auto', { id: 'mx-save' }); return; }
    setBusy(true);
    try {
      const res = await axiosInstance.delete(`/v1/playlists/${playlistId}/mix/transition?from=${idOf(a)}&to=${idOf(b)}`);
      changed(res.data);
      setDirty(false);
      feedback.success('Back to Auto', { id: 'mx-save' });
    } catch (err) {
      feedback.error(errorMessage(err, 'Couldn’t reset the transition.'), { id: 'mx-save' });
    } finally {
      setBusy(false);
    }
  };
  const goPair = useCallback((d: number) => { stopPreview(); onNavigatePair(index + d); }, [index, onNavigatePair]);
  const close = () => { stopPreview(); onClose(); };

  if (!a || !b) return null;
  const total = tracks.length - 1;
  const autoNote = style === 'auto' && autoPlan
    ? `Auto picked ${STYLE_NAMES[autoPlan.style]}${autoPlan.bars ? ` · ${autoPlan.bars} bars` : ''}${autoPlan.reason ? `: ${autoPlan.reason}` : ''}.`
    : dirty ? 'Your edit. Reset to go back to Auto.' : saved ? `Set by ${ownerName || 'the playlist owner'}.` : '';
  const startText = plan && plan.bars
    ? (shift === 0 ? `Starts at ${mmss(plan.aStart)}, right where the outro begins` : `Starts at ${mmss(plan.aStart)}, ${shift} ${shift === 1 ? 'bar' : 'bars'} into the outro`)
    : 'Starts at the end of the song';
  const phase = px == null || !plan ? null : px < plan.aStart ? 'Before the mix' : px < plan.windowEnd ? `Mixing · bar ${Math.min(plan.bars || 1, Math.floor((px - plan.aStart) / plan.barSec) + 1)} of ${plan.bars || 1}` : 'After the mix';

  return (
    <Sheet visible onClose={close} kicker={`TRANSITION ${index + 1} OF ${total}`} title={`${a.title} → ${b.title}`} fullHeight>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 12 }}>
        {!!autoNote && <Text style={styles.auto}>{autoNote}</Text>}
        <View style={styles.panel}>
          {plan ? (
            <MixStrip
              plan={plan}
              wfA={waveformOf(anA)}
              wfB={waveformOf(anB)}
              durA={durA}
              durB={durB}
              now={px}
              columns={80}
              height={34}
              colorB={t.primary}
              labelA={<LaneLabel art={a.artworkUrl || a.artwork} text={`${a.title} · ${bpmText(anA)} · ${anA?.camelot || ''}`} right="out" />}
              labelB={<LaneLabel art={b.artworkUrl || b.artwork} text={`${b.title} · ${bpmText(anB)} · ${anB?.camelot || ''}`} right="in" />}
            />
          ) : <Text style={styles.none}>No mix: {a.title} plays to its end, then {b.title} starts right after.</Text>}
          {!!phase && <Text style={styles.phase}>{phase}</Text>}
        </View>

        <Text style={styles.lbl}>STYLE</Text>
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Transition style">
          {STYLES.map((k) => {
            const on = style === k;
            return (
              <Pressable key={k} onPress={() => pickStyle(k)} disabled={!canEdit && !on} style={[styles.chip, on && { backgroundColor: '#fff', borderColor: '#fff' }]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                <Text style={[styles.chipText, on && { color: '#07090f' }]}>{STYLE_NAMES[k]}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.lbl}>LENGTH (BARS)</Text>
            <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel="Length in bars">
              {LENS.map((n) => {
                const on = currentBars === n && style !== 'none';
                const dis = outro.bars > 0 && n > outro.bars;
                return (
                  <Pressable key={n} onPress={() => pickBars(n)} disabled={!canEdit} style={[styles.segBtn, on && { backgroundColor: '#fff' }, dis && { opacity: 0.35 }]} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: dis }}>
                    <Text style={[styles.segText, on && { color: '#07090f' }]}>{n}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View>
            <Text style={styles.lbl}>START</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Pressable onPress={() => nudge(-1)} disabled={!canEdit} style={styles.nudge} accessibilityLabel="1 bar earlier"><ChevronLeft size={16} color="#fff" /></Pressable>
              <Pressable onPress={() => nudge(1)} disabled={!canEdit} style={styles.nudge} accessibilityLabel="1 bar later"><ChevronRight size={16} color="#fff" /></Pressable>
            </View>
          </View>
        </View>
        <Text style={styles.start}>{startText}</Text>

        <View style={styles.what}>
          <Text style={styles.whatText}><Text style={styles.b}>{a.title}.</Text> {wA}</Text>
          <Text style={styles.whatText}><Text style={styles.b}>{b.title}.</Text> {wB}</Text>
        </View>

        <View style={styles.actions}>
          <Pressable onPress={togglePreview} style={[styles.preview, { borderColor: rgba(t.primary, 0.8) }]} accessibilityLabel={previewing ? 'Pause preview' : 'Preview'}>
            {previewing ? <Pause size={18} color="#fff" /> : <Play size={18} color="#fff" />}
            <Text style={styles.btnText}>{previewing ? 'Pause' : 'Preview'}</Text>
          </Pressable>
          {canEdit ? (
            <Pressable onPress={save} disabled={busy} style={[styles.save, { backgroundColor: t.primary }, busy && { opacity: 0.6 }]}>
              <Check size={18} color="#fff" /><Text style={styles.btnText}>Save</Text>
            </Pressable>
          ) : <Text style={styles.readonly}>Only {ownerName || 'the playlist’s owner'} can change this mix.</Text>}
        </View>
        {canEdit && <Pressable onPress={reset} disabled={busy} style={styles.reset}><Text style={styles.resetText}>Reset to Auto</Text></Pressable>}

        <View style={styles.pairNav}>
          <Pressable onPress={() => goPair(-1)} disabled={index <= 0} style={[styles.pairBtn, index <= 0 && { opacity: 0.35 }]}><ChevronLeft size={16} color="#fff" /><Text style={styles.pairText}>Previous</Text></Pressable>
          <Pressable onPress={() => goPair(1)} disabled={index >= total - 1} style={[styles.pairBtn, index >= total - 1 && { opacity: 0.35 }]}><Text style={styles.pairText}>Next transition</Text><ChevronRight size={16} color="#fff" /></Pressable>
        </View>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  auto: { color: 'rgba(255,255,255,0.7)', fontSize: 13, lineHeight: 18 },
  panel: { padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', gap: 8 },
  none: { color: 'rgba(255,255,255,0.75)', fontSize: 13.5, lineHeight: 19 },
  phase: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '700' },
  lbl: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '800', letterSpacing: 1, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 13, height: 34, borderRadius: 17, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  chipText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  seg: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  segBtn: { flex: 1, height: 32, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  segText: { color: '#fff', fontSize: 13.5, fontWeight: '800' },
  nudge: { width: 42, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  start: { color: 'rgba(255,255,255,0.65)', fontSize: 12.5 },
  what: { gap: 8, padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.04)' },
  whatText: { color: 'rgba(255,255,255,0.78)', fontSize: 13, lineHeight: 19 },
  b: { color: '#fff', fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  preview: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 24, borderWidth: 1.5 },
  save: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 24 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  readonly: { flex: 1, color: 'rgba(255,255,255,0.65)', fontSize: 13 },
  reset: { alignSelf: 'center', paddingVertical: 8 },
  resetText: { color: 'rgba(255,255,255,0.75)', fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
  pairNav: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  pairBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 38, paddingHorizontal: 12, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.06)' },
  pairText: { color: '#fff', fontSize: 13, fontWeight: '700' },
});
