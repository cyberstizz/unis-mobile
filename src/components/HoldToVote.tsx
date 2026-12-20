// src/components/HoldToVote.tsx — mobile port of web src/components/HoldToVote.jsx.
//
// Press and hold to vote (Dec 2026 vote sheet). A vote can't be undone, so it
// takes a deliberate one-second hold, with the fill showing how far along it
// is. Letting go early cancels and the fill falls back.
//
//   Touch: press and hold.
//   VoiceOver / TalkBack (their "activate" has no press) and Reduce Motion:
//     tap once, then tap again within a few seconds to confirm.
//
// onConfirm runs once per completed hold (with a short haptic). `busy` shows
// the sending state, with a check: the hold is done.
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { useUnisTheme } from '../theme/unisTheme';
import useReducedMotion from '../hooks/useReducedMotion';

const HOLD_MS = 1000;
const ARM_MS = 4000;

interface Props {
  label: string;
  name: string;
  onConfirm: () => void;
  disabled?: boolean;
  busy?: boolean;
  onArmedChange?: (armed: boolean) => void;
  /** The fill colour (defaults to the theme). */
  color?: string;
}

export default function HoldToVote({ label, name, onConfirm, disabled = false, busy = false, onArmedChange, color }: Props) {
  const t = useUnisTheme();
  const reducedMotion = useReducedMotion();
  const [screenReader, setScreenReader] = useState(false);
  const [holding, setHolding] = useState(false);
  const [armed, setArmed] = useState(false);
  const [filled, setFilled] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const anim = useRef<Animated.CompositeAnimation | null>(null);
  const doneRef = useRef(false);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapMode = reducedMotion || screenReader;

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isScreenReaderEnabled().then((v) => { if (alive) setScreenReader(!!v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (v) => setScreenReader(!!v));
    return () => { alive = false; sub.remove(); if (armTimer.current) clearTimeout(armTimer.current); anim.current?.stop(); };
  }, []);

  useEffect(() => { onArmedChange?.(armed); }, [armed, onArmedChange]);

  // A new vote (or a failed one) makes the button ready again.
  useEffect(() => {
    if (!busy) {
      doneRef.current = false;
      if (!armed) progress.setValue(0);
      setFilled(false);
    } else {
      progress.setValue(1);
    }
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const id = progress.addListener(({ value }) => setFilled(value > 0.55));
    return () => progress.removeListener(id);
  }, [progress]);

  const confirm = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setArmed(false);
    if (armTimer.current) clearTimeout(armTimer.current);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onConfirm?.();
  };

  const startHold = () => {
    if (tapMode || disabled || busy || doneRef.current) return;
    setHolding(true);
    Haptics.selectionAsync().catch(() => {});
    anim.current?.stop();
    progress.setValue(0);
    anim.current = Animated.timing(progress, { toValue: 1, duration: HOLD_MS, easing: Easing.linear, useNativeDriver: false });
    anim.current.start(({ finished }) => {
      if (finished) { setHolding(false); confirm(); }
    });
  };

  const endHold = () => {
    if (tapMode) return;
    setHolding(false);
    if (doneRef.current) return;
    anim.current?.stop();
    Animated.timing(progress, { toValue: 0, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: false }).start();
  };

  const tapToConfirm = () => {
    if (!tapMode || disabled || busy) return;
    if (armed) { confirm(); return; }
    setArmed(true);
    progress.setValue(1);
    if (armTimer.current) clearTimeout(armTimer.current);
    armTimer.current = setTimeout(() => { setArmed(false); progress.setValue(0); }, ARM_MS);
  };

  const text = busy ? 'Sending your vote…' : armed ? 'Tap again to vote' : holding ? 'Keep holding…' : label;
  const fill = color || t.primary;
  const lit = filled || armed || busy;

  return (
    <Pressable
      onPressIn={startHold}
      onPressOut={endHold}
      onPress={tapToConfirm}
      disabled={disabled}
      style={[styles.btn, { borderColor: fill }, disabled && { opacity: 0.45 }]}
      accessibilityRole="button"
      accessibilityLabel={armed ? `Tap again to vote for ${name}` : tapMode ? `Double-tap twice to vote for ${name}` : `Press and hold to vote for ${name}`}
      accessibilityState={{ disabled, busy }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'activate') tapToConfirm(); }}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.fill, { backgroundColor: fill, width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}
      />
      <View style={styles.label} pointerEvents="none">
        {busy && (
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
            <Path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        )}
        <Text style={[styles.text, !lit && { color: '#fff' }]}>{text}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { height: 58, borderRadius: 29, borderWidth: 1.5, overflow: 'hidden', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  label: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  text: { color: '#fff', fontSize: 16.5, fontWeight: '800', letterSpacing: 0.2 },
});
