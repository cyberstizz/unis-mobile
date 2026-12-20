// src/components/SleepTimerSheet.tsx — mobile port of web src/SleepTimerSheet.jsx.
//
// The sleep timer: 5, 10, 15, 30, 45 or 60 minutes, or "End of this song".
// The music fades out over the last 10 seconds, then stops. While it runs, a
// chip shows the time left with "Turn off" (SleepChip, on Now Playing).
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Sheet from './ui/Sheet';
import {
  useSleepTimer, startSleep, sleepAtEndOfSong, cancelSleep, sleepRemaining, formatSleep,
} from '../utils/sleepTimer';
import { useFeedback } from '../context/FeedbackContext';
import { useUnisTheme } from '../theme/unisTheme';

const MINUTES = [5, 10, 15, 30, 45, 60];

const Moon: React.FC<{ size?: number; color?: string; fill?: string }> = ({ size = 18, color = '#fff', fill = 'none' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z" stroke={color} fill={fill} strokeWidth={1.9} strokeLinejoin="round" />
  </Svg>
);

export default function SleepTimerSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const sleep = useSleepTimer();
  const feedback = useFeedback();
  const t = useUnisTheme();

  const pick = (m: number) => {
    startSleep(m);
    feedback.success(`Sleep timer: ${m} minutes`, { id: 'sleep-timer' });
    onClose();
  };
  const pickEnd = () => {
    sleepAtEndOfSong();
    feedback.success('Music stops after this song', { id: 'sleep-timer' });
    onClose();
  };
  const off = () => {
    cancelSleep();
    feedback.info('Sleep timer off', { id: 'sleep-timer' });
    onClose();
  };

  return (
    <Sheet visible={open} onClose={onClose} title="Sleep timer" subtitle="Fades out, then stops">
      <View style={styles.grid}>
        {MINUTES.map((m) => {
          const on = sleep.mode === 'time' && Math.abs(((sleep.endsAt as number) - Date.now()) / 60000 - m) < 0.02;
          return (
            <Pressable
              key={m}
              onPress={() => pick(m)}
              style={({ pressed }) => [styles.opt, on && { borderColor: t.primary, backgroundColor: t.soft }, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${m} minutes`}
            >
              <Text style={styles.optNum}>{m}</Text>
              <Text style={styles.optSub}>minutes</Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        onPress={pickEnd}
        style={({ pressed }) => [styles.end, sleep.mode === 'end' && { borderColor: t.primary, backgroundColor: t.soft }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityState={{ selected: sleep.mode === 'end' }}
      >
        <Moon size={17} />
        <Text style={styles.endText}>End of this song</Text>
      </Pressable>
      {sleep.mode && (
        <Pressable onPress={off} style={styles.off} accessibilityRole="button">
          <Text style={styles.offText}>Turn off timer</Text>
        </Pressable>
      )}
    </Sheet>
  );
}

/** "Stops in 29:41 · Turn off" — shown on Now Playing while a timer runs. */
export function SleepChip() {
  const sleep = useSleepTimer();
  const [, force] = useState(0);
  useEffect(() => {
    if (!sleep.mode) return undefined;
    const id = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [sleep.mode]);
  if (!sleep.mode) return null;
  const left = sleepRemaining();
  const text = sleep.mode === 'end' ? 'Stops after this song' : `Stops in ${formatSleep(left)}`;
  return (
    <View style={styles.chip} accessibilityRole="text" accessibilityLiveRegion="polite">
      <Moon size={15} fill="#fff" />
      <Text style={styles.chipText}>{text}</Text>
      <Pressable onPress={cancelSleep} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.chipOff}>Turn off</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 4 },
  opt: {
    width: '31%',
    flexGrow: 1,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  optNum: { color: '#fff', fontSize: 22, fontWeight: '800' },
  optSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 1 },
  end: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  endText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  off: { marginTop: 10, alignItems: 'center', paddingVertical: 12 },
  offText: { color: '#e07b7b', fontSize: 14.5, fontWeight: '700' },
  pressed: { opacity: 0.8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  chipText: { color: '#fff', fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chipOff: { color: '#fff', fontSize: 13, fontWeight: '800', textDecorationLine: 'underline' },
});
