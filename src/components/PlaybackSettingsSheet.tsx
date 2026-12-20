// src/components/PlaybackSettingsSheet.tsx — mobile port of web
// src/PlaybackSettings.jsx (PlaybackControls).
//
// Volume levelling, song transitions (Off / Crossfade with its length / Unis
// Mix), mixing inside releases, light pulse and motion covers. Saved on this
// device (utils/playbackSettings), exactly like the web page. On the web this
// is Settings → Playback; the app opens it as a sheet from the player.
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Clapperboard, Minus, Plus, Sparkles } from 'lucide-react-native';
import Sheet from './ui/Sheet';
import { usePlaybackSettings, LEVEL_LABELS, LEVEL_TARGETS, type LevelKey, type TransitionKey } from '../utils/playbackSettings';
import { useFeedback } from '../context/FeedbackContext';
import { useUnisTheme } from '../theme/unisTheme';

const LEVEL_NOTES: Record<LevelKey, string> = {
  off: 'Songs play exactly as they were uploaded.',
  quiet: 'Quiet: −19 LUFS. Good for quiet rooms and late nights.',
  normal: 'Normal: −14 LUFS. Albums and EPs are levelled as a whole, so quiet songs stay quiet.',
  loud: 'Loud: −11 LUFS, with a limiter. Good for noisy places; it can squash a song’s dynamics a little.',
};

const TRANSITIONS: { k: TransitionKey; label: string; sub: string }[] = [
  { k: 'off', label: 'Off', sub: 'Songs play back to back.' },
  { k: 'crossfade', label: 'Crossfade', sub: 'A plain fade between songs.' },
  { k: 'mix', label: 'Unis Mix', sub: 'Beat-matched blends between songs, like a DJ. Playlist owners can fine-tune each one.' },
];

function Toggle({ on, onChange, label, color }: { on: boolean; onChange: (v: boolean) => void; label: string; color: string }) {
  return (
    <Pressable
      onPress={() => onChange(!on)}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      hitSlop={8}
      style={[styles.switch, on && { backgroundColor: color }]}
    >
      <View style={[styles.knob, on && { transform: [{ translateX: 18 }] }]} />
    </Pressable>
  );
}

export default function PlaybackSettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [s, set] = usePlaybackSettings();
  const feedback = useFeedback();
  const t = useUnisTheme();
  const save = (patch: Parameters<typeof set>[0], msg?: string) => {
    set(patch);
    if (msg) feedback.success(msg, { id: 'pbs-save' });
  };
  const setXf = (sec: number) => {
    const v = Math.min(12, Math.max(1, sec));
    save({ crossfadeSec: v }, `Crossfade: ${v} seconds`);
  };

  return (
    <Sheet visible={open} onClose={onClose} title="Playback" subtitle="Levelling and transitions" fullHeight>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          <Text style={styles.h2}>Volume levelling</Text>
          <Text style={styles.lead}>Every song plays at about the same volume, so you never reach for the volume between songs.</Text>
          <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel="Volume levelling">
            {(Object.keys(LEVEL_TARGETS) as LevelKey[]).map((k) => {
              const on = s.level === k;
              return (
                <Pressable
                  key={k}
                  onPress={() => save({ level: k }, k === 'off' ? 'Levelling off' : `Levelling: ${LEVEL_LABELS[k]}`)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={[styles.segBtn, on && { backgroundColor: t.primary }]}
                >
                  <Text style={[styles.segText, on && { color: '#fff' }]}>{LEVEL_LABELS[k]}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.note}>{LEVEL_NOTES[s.level]}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.h2}>Song transitions</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Song transitions" style={{ gap: 8 }}>
            {TRANSITIONS.map((tr) => {
              const on = s.transitions === tr.k;
              return (
                <View key={tr.k} style={[styles.radio, on && { borderColor: t.primary }]}>
                  <Pressable
                    onPress={() => save({ transitions: tr.k }, tr.k === 'off' ? 'Transitions off' : `${tr.label} on`)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    style={styles.radioRow}
                  >
                    <View style={[styles.dot, on && { borderColor: t.primary }]}>{on && <View style={[styles.dotIn, { backgroundColor: t.primary }]} />}</View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.strong}>{tr.label}</Text>
                      <Text style={styles.sub}>{tr.sub}</Text>
                    </View>
                  </Pressable>
                  {tr.k === 'crossfade' && (
                    <View style={[styles.stepper, !on && { opacity: 0.4 }]} pointerEvents={on ? 'auto' : 'none'}>
                      <Pressable onPress={() => setXf(s.crossfadeSec - 1)} style={styles.stepBtn} accessibilityLabel="Shorter crossfade">
                        <Minus size={18} color="#fff" />
                      </Pressable>
                      <Text style={styles.stepVal} accessibilityLabel={`Crossfade length ${s.crossfadeSec} seconds`}>{s.crossfadeSec} s</Text>
                      <Pressable onPress={() => setXf(s.crossfadeSec + 1)} style={styles.stepBtn} accessibilityLabel="Longer crossfade">
                        <Plus size={18} color="#fff" />
                      </Pressable>
                      <Text style={styles.stepHint}>1–12 s</Text>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
          <View style={styles.sep} />
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>Mix inside releases</Text>
              <Text style={styles.sub}>Albums, EPs and mixtapes play gapless, the way the artist made them.</Text>
            </View>
            <Toggle on={s.mixReleases} label="Mix inside releases" color={t.primary} onChange={(v) => save({ mixReleases: v }, v ? 'Releases will mix too' : 'Releases play gapless')} />
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.icon}><Sparkles size={22} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>Light pulse</Text>
              <Text style={styles.sub}>The glow around Now Playing, the song page and the app breathes with the drums: a swell on every kick and snare. It never flashes, and it’s off when your device asks for reduced motion.</Text>
            </View>
            <Toggle on={s.lightPulse} label="Light pulse" color={t.primary} onChange={(v) => save({ lightPulse: v }, v ? 'Light pulse on' : 'Light pulse off')} />
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.icon}><Clapperboard size={22} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>Motion covers</Text>
              <Text style={styles.sub}>Short loops some artists add in place of their cover art. They play only while that song plays and freeze when you pause. They turn off by themselves when your device asks to reduce motion.</Text>
            </View>
            <Toggle on={s.motionCovers} label="Motion covers" color={t.primary} onChange={(v) => save({ motionCovers: v }, v ? 'Motion covers on' : 'Motion covers off')} />
          </View>
        </View>

        <Text style={styles.foot}>Saved on this device, so your phone and your computer can sound different. The sleep timer is in the player’s ⋯ menu.</Text>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14, paddingBottom: 32 },
  card: { padding: 16, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.06)', gap: 10 },
  h2: { color: '#fff', fontSize: 18, fontWeight: '800' },
  lead: { color: 'rgba(255,255,255,0.72)', fontSize: 14, lineHeight: 20 },
  seg: { flexDirection: 'row', borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', padding: 3 },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: 11, alignItems: 'center' },
  segText: { color: 'rgba(255,255,255,0.8)', fontSize: 14, fontWeight: '700' },
  note: { color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 18 },
  radio: { borderRadius: 14, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.12)', padding: 12, gap: 10 },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center' },
  dotIn: { width: 10, height: 10, borderRadius: 5 },
  strong: { color: '#fff', fontSize: 15, fontWeight: '700' },
  sub: { color: 'rgba(255,255,255,0.62)', fontSize: 13, lineHeight: 18, marginTop: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 32 },
  stepBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  stepVal: { color: '#fff', fontSize: 15, fontWeight: '800', minWidth: 40, textAlign: 'center', fontVariant: ['tabular-nums'] },
  stepHint: { color: 'rgba(255,255,255,0.5)', fontSize: 12 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.15)', marginVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  switch: { width: 44, height: 26, borderRadius: 13, padding: 2, backgroundColor: 'rgba(255,255,255,0.22)' },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff' },
  foot: { color: 'rgba(255,255,255,0.5)', fontSize: 12.5, lineHeight: 18, textAlign: 'center', paddingHorizontal: 12 },
});
