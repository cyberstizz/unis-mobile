// src/components/FoilCard.tsx — an award as a card that catches the light
// (mobile port of web src/components/FoilCard.jsx + the light from utils/foil.js).
//
// Used full size on the award screen and small in trophy cases and the
// feed's winners. Drag a finger across a `touch` card and the shine follows,
// the card leans toward the finger, and it settles back when you let go.
// Words never sit on the moving foil: the shine is on the art, the title on
// a solid panel. Reduce Motion: one still shine, no lean.
import React, { useMemo, useRef, useState } from 'react';
import { Animated, Image, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import { FOIL_TIERS, REST, type FoilTier } from '../utils/foil';
import { useUnisTheme, mix } from '../theme/unisTheme';
import useReducedMotion from '../hooks/useReducedMotion';

const RAINBOW = ['hsl(355,95%,68%)', 'hsl(45,95%,66%)', 'hsl(140,85%,62%)', 'hsl(195,95%,64%)', 'hsl(275,90%,70%)', 'hsl(355,95%,68%)'];
const SHINES: Record<FoilTier, { colors: string[]; locations?: number[]; op: number }> = {
  chrome: { colors: ['transparent', 'rgba(255,255,255,0.8)', 'rgba(190,205,230,0.55)', 'transparent'], locations: [0.32, 0.46, 0.52, 0.66], op: 0.55 },
  prism: { colors: RAINBOW, op: 0.35 },
  gold: { colors: ['transparent', '#fff1c2', '#d6a23a', '#fff6d6', 'transparent'], locations: [0.26, 0.42, 0.5, 0.56, 0.72], op: 0.5 },
  cosmos: { colors: RAINBOW, op: 0.38 },
};

const Gem: React.FC<{ color: string }> = ({ color }) => (
  <Svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round">
    <Path d="M6 3h12l4 6-10 12L2 9z" /><Path d="M2 9h20" />
  </Svg>
);

export interface FoilCardProps {
  tier?: FoilTier;
  kicker: string;
  art?: string | null;
  initial?: string;
  title: string;
  subtitle?: string | null;
  footLeft?: string | null;
  footRight?: string | null;
  size?: 'hero' | 'case';
  /** The shine follows a finger (award screen). */
  touch?: boolean;
  /** Won more than once: two cards behind it. */
  stacked?: boolean;
  /** A race still to win: dimmed, no shine. */
  locked?: boolean;
  onPress?: () => void;
  label?: string;
  width?: number;
}

export default function FoilCard({
  tier = 'chrome', kicker, art, initial = '?', title, subtitle, footLeft, footRight,
  size = 'hero', touch = false, stacked = false, locked = false, onPress, label, width,
}: FoilCardProps) {
  const t = useUnisTheme();
  const reduced = useReducedMotion();
  const info = FOIL_TIERS[tier] || FOIL_TIERS.chrome;
  const shine = SHINES[tier] || SHINES.chrome;
  const hero = size === 'hero';
  const [box, setBox] = useState({ w: width || (hero ? 300 : 160), h: 1 });
  const mx = useRef(new Animated.Value(REST.x)).current;
  const my = useRef(new Animated.Value(REST.y)).current;
  const lit = useRef(new Animated.Value(0)).current;
  const pressed = useRef(new Animated.Value(0)).current;

  const pan = useMemo(() => {
    if (!touch || reduced || locked) return null;
    const set = (x: number, y: number) => {
      mx.setValue(Math.max(0, Math.min(1, x / Math.max(1, box.w))));
      my.setValue(Math.max(0, Math.min(1, y / Math.max(1, box.h))));
    };
    const settle = () => Animated.parallel([
      Animated.spring(mx, { toValue: REST.x, useNativeDriver: false, speed: 6, bounciness: 2 }),
      Animated.spring(my, { toValue: REST.y, useNativeDriver: false, speed: 6, bounciness: 2 }),
      Animated.timing(lit, { toValue: 0, duration: 380, useNativeDriver: false }),
    ]).start();
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => { set(e.nativeEvent.locationX, e.nativeEvent.locationY); Animated.timing(lit, { toValue: 1, duration: 120, useNativeDriver: false }).start(); },
      onPanResponderMove: (e) => set(e.nativeEvent.locationX, e.nativeEvent.locationY),
      onPanResponderRelease: (_e, g) => {
        settle();
        if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) onPress?.();
      },
      onPanResponderTerminate: settle,
    });
  }, [touch, reduced, locked, box.w, box.h, mx, my, lit, onPress]);

  const k = hero ? 1 : 0.9;
  const rotateY = Animated.multiply(Animated.subtract(mx, 0.5), lit).interpolate({ inputRange: [-0.5, 0.5], outputRange: [`${-12 * k}deg`, `${12 * k}deg`] });
  const rotateX = Animated.multiply(Animated.subtract(my, 0.5), lit).interpolate({ inputRange: [-0.5, 0.5], outputRange: [`${10 * k}deg`, `${-10 * k}deg`] });
  const lift = pressed.interpolate({ inputRange: [0, 1], outputRange: [1, 0.97] });
  const artW = box.w - (hero ? 18 : 16);
  const shineX = mx.interpolate({ inputRange: [0, 1], outputRange: [-artW * 1.6, 0] });
  const shineOp = lit.interpolate({ inputRange: [0, 1], outputRange: [shine.op * (hero ? 0.8 : 0.7), shine.op] });

  const face = (
    <Animated.View
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={[
        styles.card, hero ? styles.cardHero : styles.cardCase,
        { width, shadowColor: hero ? t.primary : '#000', opacity: locked ? 0.55 : 1 },
        { transform: [{ perspective: hero ? 900 : 800 }, { rotateX }, { rotateY }, { scale: lift }] },
      ]}
      {...(pan ? pan.panHandlers : {})}
    >
      <LinearGradient colors={[t.primary, '#0c1018']} locations={[0, 0.62]} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.head}>
        <Text style={[styles.kicker, !hero && { fontSize: 10 }]} numberOfLines={1}>{kicker}</Text>
        <View style={styles.tier}>
          <Gem color={info.ink} />
          {(hero || (width || box.w) >= 205) && <Text style={[styles.tierName, { color: info.ink }]}>{info.name}</Text>}
        </View>
      </View>
      <View style={[styles.art, { borderRadius: hero ? 14 : 9 }]}>
        {art
          ? <Image source={{ uri: art }} style={StyleSheet.absoluteFill} />
          : <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: '#141a28' }]}><Text style={[styles.initial, !hero && { fontSize: 44 }]}>{initial}</Text></View>}
        {!locked && (
          <Animated.View pointerEvents="none" style={[styles.shine, { width: artW * 2.6, opacity: shineOp, transform: [{ translateX: reduced ? -artW * 0.6 : shineX }] }]}>
            <LinearGradient colors={shine.colors as any} locations={shine.locations as any} start={{ x: 0, y: 0.15 }} end={{ x: 1, y: 0.85 }} style={StyleSheet.absoluteFill} />
          </Animated.View>
        )}
      </View>
      <View style={[styles.panel, !hero && styles.panelCase]}>
        <Text style={[styles.title, !hero && styles.titleCase]} numberOfLines={2}>{title}</Text>
        {!!subtitle && <Text style={[styles.sub, !hero && { fontSize: 12 }]} numberOfLines={1}>{subtitle}</Text>}
        {(!!footLeft || !!footRight) && (
          <View style={styles.foot}>
            <Text style={styles.footText} numberOfLines={1}>{footLeft}</Text>
            {!!footRight && <Text style={[styles.footText, { fontVariant: ['tabular-nums'] }]}>{footRight}</Text>}
          </View>
        )}
      </View>
    </Animated.View>
  );

  return (
    <View style={[stacked && { paddingBottom: 12 }]} accessible={!!label} accessibilityRole={onPress ? 'button' : 'image'} accessibilityLabel={label}>
      {stacked && (
        <>
          <View style={[styles.stack, { backgroundColor: '#181e2d', transform: [{ translateY: 12 }, { scale: 0.92 }] }]} />
          <View style={[styles.stack, { backgroundColor: mix(t.primary, '#0c1018', 0.5), transform: [{ translateY: 6 }, { scale: 0.96 }] }]} />
        </>
      )}
      {onPress && !pan ? (
        <Pressable
          onPress={onPress}
          onPressIn={() => Animated.timing(pressed, { toValue: 1, duration: 90, useNativeDriver: false }).start()}
          onPressOut={() => Animated.timing(pressed, { toValue: 0, duration: 160, useNativeDriver: false }).start()}
        >
          {face}
        </Pressable>
      ) : face}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  card: { overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', shadowOpacity: 0.55, shadowRadius: 24, shadowOffset: { width: 0, height: 18 }, elevation: 10 },
  cardHero: { padding: 9, borderRadius: 22 },
  cardCase: { padding: 8, borderRadius: 14 },
  stack: { ...StyleSheet.absoluteFillObject, borderRadius: 16 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, paddingBottom: 8, paddingTop: 2, gap: 8 },
  kicker: { flex: 1, color: '#fff', fontSize: 11.5, fontWeight: '800', letterSpacing: 0.9, textTransform: 'uppercase' },
  tier: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.28)' },
  tierName: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.5 },
  art: { width: '100%', aspectRatio: 1, overflow: 'hidden', backgroundColor: '#141a28' },
  initial: { color: 'rgba(255,255,255,0.85)', fontSize: 90, fontWeight: '800' },
  shine: { position: 'absolute', top: -20, bottom: -20, left: 0 },
  panel: { marginTop: 9, padding: 12, borderRadius: 12, backgroundColor: '#0c1018' },
  panelCase: { marginTop: 7, padding: 9, borderRadius: 9 },
  title: { color: '#fff', fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  titleCase: { fontSize: 14.5, letterSpacing: 0 },
  sub: { color: 'rgba(255,255,255,0.72)', fontSize: 14, marginTop: 2 },
  foot: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 8, paddingTop: 7, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' },
  footText: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '600' },
});


