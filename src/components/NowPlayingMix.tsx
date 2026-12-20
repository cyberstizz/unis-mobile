// src/components/NowPlayingMix.tsx — mobile port of web src/NowPlayingMix.jsx.
//
// Now Playing during a transition: a card that appears 20 seconds before a
// mix and stays until the incoming song is back at its own tempo.
//
//   UP NEXT · Bass swap in 12 s            [Auto · Bass swap]
//   ─ outgoing lane (waveform, volume curve, bass/filter/echo curve)
//   ─ incoming lane
//   bar numbers under the window
//   style chips (this transition only), then a line saying what's happening
//   Volume levelling, with how much each song is turned up or down
//
// Also exports MixFromLine (the "Mixing from …" line under the song title),
// MixArtFade (the outgoing artwork dissolving into the incoming one) and
// MixLine (the short line under the cover that opens this card).
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import MixStrip, { LaneLabel } from './MixStrip';
import playbackEngine, { useEngineSnapshot } from '../utils/playbackEngine';
import { usePlaybackSettings } from '../utils/playbackSettings';
import { waveformOf } from '../utils/songAnalysis';
import { STYLE_NAMES, STYLE_DESC } from '../utils/mixPlanner';
import { mixShowing } from '../hooks/useMixShowing';
import { useUnisTheme, mix } from '../theme/unisTheme';

const CHIPS = ['auto', 'fade', 'rise', 'bass', 'echo', 'cut'];

const fmtDb = (gain?: number) => {
  if (!gain || gain === 1) return '0 dB';
  const db = 20 * Math.log10(gain);
  return `${db > 0 ? '+' : '−'}${Math.abs(db).toFixed(1)} dB`;
};
const lufsText = (a: any) => (a?.lufs != null ? `${a.lufs.toFixed(1).replace('-', '−')} LUFS` : null);
const laneText = (item: any, a: any) => [item?.title, a?.bpm ? `${Math.round(a.bpm)} BPM` : null, a?.camelot].filter(Boolean).join(' · ');

function useLiveTime(active: boolean): number {
  const [t, setT] = useState(() => playbackEngine.liveTime());
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setT(playbackEngine.liveTime()), 200);
    return () => clearInterval(id);
  }, [active]);
  return t;
}

const visible = mixShowing;

/** live: Now Playing is open (the countdown clock only runs then). */
export default function NowPlayingMix({ onOpenSettings, live = true }: { onOpenSettings?: () => void; live?: boolean }) {
  const snap = useEngineSnapshot();
  const t = useUnisTheme();
  const [settings, setSettings] = usePlaybackSettings();
  const lastLevel = useRef(settings.level === 'off' ? 'normal' : settings.level);
  if (settings.level !== 'off') lastLevel.current = settings.level;
  const show = visible(snap);
  const now = useLiveTime(show && live);
  if (!show || !snap.plan) return null;

  const { plan, outgoing, incoming, a, b } = snap;
  const style = plan.style;
  const name = STYLE_NAMES[style] || 'Fade';
  const blended = style === 'fade' || style === 'rise' || style === 'bass';
  let kick = 'UP NEXT';
  let sub = `${name} in ${snap.countdown} s`;
  if (snap.phase === 'mixing') {
    kick = 'MIXING';
    if (blended && plan.bars) sub = `${plan.bars} bars · ${Math.round(plan.bpmA || 0)} → ${Math.round(plan.bpmB || 0)} BPM`;
    else if (style === 'echo') sub = 'Echo out on the bar line';
    else if (style === 'cut') sub = 'Cut on the bar line';
    else sub = `${name} · ${Math.round(plan.win)} s`;
  }
  if (snap.phase === 'easing') {
    kick = 'MIXED';
    sub = plan.rate && plan.rate !== 1 ? `Easing back to ${Math.round(plan.bpmB || 0)} BPM` : 'Now playing';
  }
  const badge = plan.auto ? `Auto · ${name}` : snap.owner ? `${name} · playlist` : name;
  let desc = plan.auto && plan.reason ? `Auto picked ${name}: ${plan.reason}` : STYLE_DESC[style] || '';
  if (snap.phase === 'mixing' && blended && plan.rate && Math.abs(plan.rate - 1) > 0.001) {
    desc = `${incoming?.title || 'The next song'} at ${(plan.rate * 100).toFixed(1)}% speed to lock the beat · pitch kept`;
  }
  const chosen = snap.session || (plan.auto ? 'auto' : null);
  const levelOn = settings.level !== 'off';
  const t2 = mix(t.primary, '#ffffff', 0.35);

  return (
    <View style={styles.card} accessibilityLabel="Transition to the next song">
      <View style={styles.head}>
        {snap.phase === 'mixing' && <View style={[styles.dot, { backgroundColor: t2 }]} />}
        <Text style={styles.kick}>{kick}</Text>
        <Text style={styles.sub} numberOfLines={1}>{sub}</Text>
        <View style={styles.badge}><Text style={styles.badgeText}>{badge}</Text></View>
      </View>
      <MixStrip
        plan={plan}
        wfA={waveformOf(a)}
        wfB={waveformOf(b)}
        durA={a?.durationMs ? a.durationMs / 1000 : null}
        durB={b?.durationMs ? b.durationMs / 1000 : null}
        now={now}
        colorB={t2}
        labelA={<LaneLabel art={outgoing?.artwork || outgoing?.artworkUrl} text={laneText(outgoing, a)} right={lufsText(a)} />}
        labelB={<LaneLabel art={incoming?.artwork || incoming?.artworkUrl} text={laneText(incoming, b)} right={lufsText(b)} />}
      />
      {snap.phase === 'armed' && (
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Mix style for this transition">
          {CHIPS.map((k) => {
            const on = (chosen || 'auto') === k;
            return (
              <Pressable
                key={k}
                onPress={() => playbackEngine.setSessionStyle(k)}
                style={[styles.chip, on && { backgroundColor: '#fff' }]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
              >
                <Text style={[styles.chipText, on && { color: '#0c1018' }]}>{STYLE_NAMES[k]}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <Text style={styles.desc}>{desc}</Text>
      <Pressable
        onPress={() => setSettings({ level: levelOn ? 'off' : lastLevel.current })}
        style={styles.level}
        accessibilityRole="switch"
        accessibilityState={{ checked: levelOn }}
      >
        <View style={styles.levelIcon}>
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
            <Path d="M11 5 6 9H3v6h3l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" stroke="#fff" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </View>
        <View style={styles.levelText}>
          <Text style={styles.levelTitle}>Volume levelling</Text>
          <Text style={styles.levelSub} numberOfLines={2}>
            {levelOn
              ? `${outgoing?.title || 'This song'} ${fmtDb(snap.levelA)} · ${incoming?.title || 'next'} ${fmtDb(snap.levelB)}`
              : 'Off · songs play as uploaded'}
          </Text>
        </View>
        <View style={[styles.switch, levelOn && { backgroundColor: t.primary }]}>
          <View style={[styles.knob, levelOn && { transform: [{ translateX: 16 }] }]} />
        </View>
      </Pressable>
      {onOpenSettings && (
        <Pressable onPress={onOpenSettings} style={styles.more} accessibilityRole="button">
          <Text style={styles.moreText}>Playback settings</Text>
        </Pressable>
      )}
    </View>
  );
}

const MixGlyph = ({ color = '#fff' }: { color?: string }) => (
  <Svg width={14} height={14} viewBox="0 0 24 24"><Path d="M19 12a5 5 0 11-10 0 5 5 0 0110 0zM15 12a5 5 0 11-10 0 5 5 0 0110 0z" fill="none" stroke={color} strokeWidth={2.2} /></Svg>
);

/** "Mixing from Lenox After Dark" / "Next · Sugar Hill Summer" under the title. */
export function MixFromLine() {
  const snap = useEngineSnapshot();
  if (!visible(snap)) return null;
  const text = snap.phase === 'armed'
    ? `Next · ${snap.incoming?.title || ''}`
    : snap.phase === 'mixing' ? `Mixing from ${snap.outgoing?.title || ''}` : null;
  if (!text) return null;
  return (
    <View style={styles.from}>
      <MixGlyph color="rgba(255,255,255,0.7)" />
      <Text style={styles.fromText} numberOfLines={1}>{text}</Text>
    </View>
  );
}

/** The outgoing song's artwork, dissolving over the length of the mix (drawn over the cover). */
export function MixArtFade({ size }: { size: number }) {
  const snap = useEngineSnapshot();
  const fade = useRef(new Animated.Value(1)).current;
  const key = snap.phase === 'mixing' ? snap.outgoing?.qid : null;
  const plan = snap.plan;
  useEffect(() => {
    if (!key || !plan) return undefined;
    fade.setValue(1);
    const secs = Math.max(0.6, (plan.windowEnd - Math.max(plan.bStartAt, plan.aStart)) * 0.8);
    const anim = Animated.timing(fade, { toValue: 0, duration: secs * 1000, easing: Easing.inOut(Easing.ease), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [key, plan, fade]);
  if (snap.phase !== 'mixing' || !snap.outgoing) return null;
  const src = snap.outgoing.artwork || snap.outgoing.artworkUrl;
  if (!src) return null;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: fade }]}>
      <Image source={{ uri: src }} style={{ width: size, height: size, borderRadius: 18 }} />
    </Animated.View>
  );
}

/** The short line under the cover during a mix; tapping it opens the card. */
export function MixLine({ onOpen }: { onOpen: () => void }) {
  const snap = useEngineSnapshot();
  if (!visible(snap) || !snap.plan) return null;
  const name = STYLE_NAMES[snap.plan.style] || 'Fade';
  const into = snap.incoming?.title || 'the next song';
  let text = `${name} into ${into}`;
  if (snap.phase === 'armed') text = `${name} into ${into} in ${snap.countdown} s`;
  if (snap.phase === 'easing') text = `Mixed from ${snap.outgoing?.title || 'the last song'}`;
  return (
    <Pressable onPress={onOpen} style={({ pressed }) => [styles.mixline, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={`Unis Mix: ${text}. Show the mix`}>
      <View style={styles.mixTag}><Text style={styles.mixTagText}>Unis Mix</Text></View>
      <Text style={styles.mixText} numberOfLines={1}>{text}</Text>
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none"><Path d="M9.5 6.5 15 12l-5.5 5.5" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  kick: { color: '#fff', fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  sub: { flex: 1, color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '600' },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' },
  badgeText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.1)' },
  chipText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  desc: { color: 'rgba(255,255,255,0.72)', fontSize: 13.5, lineHeight: 19 },
  level: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)' },
  levelIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  levelText: { flex: 1, minWidth: 0 },
  levelTitle: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  levelSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 2 },
  switch: { width: 40, height: 24, borderRadius: 12, padding: 2, backgroundColor: 'rgba(255,255,255,0.2)' },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' },
  more: { alignSelf: 'flex-start', paddingVertical: 6 },
  moreText: { color: '#fff', fontSize: 13.5, fontWeight: '700', textDecorationLine: 'underline' },
  from: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  fromText: { color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '600', flexShrink: 1 },
  mixline: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.28)' },
  mixTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.18)' },
  mixTagText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  mixText: { flex: 1, color: '#fff', fontSize: 13.5, fontWeight: '600' },
});
