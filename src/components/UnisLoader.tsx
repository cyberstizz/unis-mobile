// src/components/UnisLoader.tsx — mobile port of web src/components/UnisLoader.jsx.
// ─────────────────────────────────────────────────────────────
// The in-app loader: what shows where a screen's content is about to appear,
// while the header, bottom bar and player stay put.
//
// The look (same as web): the UNIS wordmark is written in by a band of light
// sweeping in from the right, holds for a beat, then a second band sweeps
// through and wipes it away, on a 2.8s loop. The light is the user's theme
// colour, lifted so dark themes still glow, cut to the letter shapes.
//
// How it's built here (web uses CSS masks, which React Native doesn't have):
// one long strip, five times the logo's width, slides right to left past it,
// with the same stops and timing as web's ul-sweep keyframes.
//   • a window over the strip's middle shows the real logo (the window
//     slides, the logo inside it slides back the same amount, so the logo
//     stays put and only the window's edges move across it)
//   • two narrow windows at the window's edges show the letters in light
//     (the bands)
// It fades in after a short pause, so a fast load never flashes it. With
// Reduce Motion on, it shows the still logo and the label.
//
// Props
//   label   the line under the logo, e.g. "Loading your feed..."
//   size    'page' (fills the content area) | 'section' (a shorter block)
// ─────────────────────────────────────────────────────────────
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { SvgXml } from 'react-native-svg';
import { useWordmarkTheme } from './UnisWordmark';
import { wordmarkSvg, CUTS } from '../utils/wordmarkArt';
import { getThemeHex, mix } from '../theme/unisTheme';

// The splash frame web's loader uses: the letters with a hair of room.
const FRAME_VIEWBOX = '-0.6 -1.7 931.2 207.2';
const FRAME_RATIO = 207.2 / 931.2;
const LOOP_MS = 2800;

const forNative = (svg: string): string =>
  svg.replace(' style="display:block"', '').replace(' aria-hidden="true" focusable="false"', '');

/** The letters alone, one colour (the light bands). */
const Letters: React.FC<{ width: number; height: number; color: string }> = ({ width, height, color }) => {
  const m = CUTS.master;
  return (
    <Svg width={width} height={height} viewBox={FRAME_VIEWBOX}>
      {[m.U, m.N, m.iStem, m.iDot, m.S].map((d, i) => <Path key={i} d={d} fill={color} />)}
    </Svg>
  );
};

interface Props {
  label?: string;
  size?: 'page' | 'section';
}

export default function UnisLoader({ label = 'Loading...', size = 'page' }: Props) {
  const theme = useWordmarkTheme();
  const W = size === 'section' ? 112 : 150;
  const H = W * FRAME_RATIO;

  const [reduced, setReduced] = useState(false);
  const appear = useRef(new Animated.Value(0)).current;
  const pos = useRef(new Animated.Value(0)).current;   // web's mask-position, 0..1
  const labelPulse = useRef(new Animated.Value(0.7)).current;

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((on) => { if (alive) setReduced(on); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Wait a beat before appearing so a fast load never flashes the loader.
  useEffect(() => {
    const a = Animated.timing(appear, { toValue: 1, duration: reduced ? 10 : 350, delay: 180, easing: Easing.out(Easing.ease), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [appear, reduced]);

  // The sweep: 0→31.25% writes the logo in, a slow drift holds it, 68.75→100%
  // wipes it out, then a short empty pause (web: ul-sweep-mask).
  useEffect(() => {
    if (reduced) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pos, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.timing(pos, { toValue: 0.3125, duration: LOOP_MS * 0.36, easing: Easing.bezier(0.3, 0.1, 0.25, 1), useNativeDriver: true }),
        Animated.timing(pos, { toValue: 0.6875, duration: LOOP_MS * 0.22, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(pos, { toValue: 1, duration: LOOP_MS * 0.32, easing: Easing.bezier(0.55, 0, 0.7, 0.9), useNativeDriver: true }),
        Animated.delay(LOOP_MS * 0.1),
      ]),
    );
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(labelPulse, { toValue: 1, duration: LOOP_MS / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(labelPulse, { toValue: 0.7, duration: LOOP_MS / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    pulse.start();
    return () => { loop.stop(); pulse.stop(); };
  }, [pos, labelPulse, reduced]);

  const logoXml = useMemo(() => forNative(wordmarkSvg({ theme, frame: 'splash', id: `ul${theme}` })), [theme]);
  const primary = getThemeHex(theme);
  const light = mix(primary, '#ffffff', 0.3);   // --ul-c

  // The strip's left edge in logo coordinates: background-position p% with a
  // 500% strip puts it at -4W·p.
  const stripLeft = (offset: number) => pos.interpolate({ inputRange: [0, 1], outputRange: [offset * W, (offset - 4) * W] });
  const counter = (offset: number) => pos.interpolate({ inputRange: [0, 1], outputRange: [-offset * W, -(offset - 4) * W] });

  // Window over the strip's 22.5%–77.5% (the mask's soft edges' middles).
  const WIN_AT = 1.125;
  const WIN_W = 2.75 * W;
  // Bands centred on 22.5% and 77.5%: an outer tinted band and a white core.
  const bands = [
    { at: 0.95, w: 0.35, color: light, opacity: 0.85 },
    { at: 1.075, w: 0.1, color: '#ffffff', opacity: 1 },
    { at: 3.7, w: 0.35, color: light, opacity: 0.85 },
    { at: 3.825, w: 0.1, color: '#ffffff', opacity: 1 },
  ];

  return (
    <Animated.View
      style={[
        styles.wrap,
        size === 'section' ? styles.section : styles.page,
        { opacity: appear, transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] },
      ]}
      accessibilityRole="progressbar"
      accessibilityLabel={label || 'Loading'}
    >
      <View style={{ width: W, height: H, overflow: 'hidden' }}>
        {reduced ? (
          <SvgXml xml={logoXml} width={W} height={H} />
        ) : (
          <>
            <Animated.View style={[styles.window, { width: WIN_W, height: H, transform: [{ translateX: stripLeft(WIN_AT) }] }]}>
              <Animated.View style={{ width: W, height: H, transform: [{ translateX: counter(WIN_AT) }] }}>
                <SvgXml xml={logoXml} width={W} height={H} />
              </Animated.View>
            </Animated.View>
            {bands.map((b, i) => (
              <Animated.View
                key={i}
                style={[styles.window, { width: b.w * W, height: H, opacity: b.opacity, transform: [{ translateX: stripLeft(b.at) }] }]}
              >
                <Animated.View style={{ width: W, height: H, transform: [{ translateX: counter(b.at) }] }}>
                  <View style={b.color !== '#ffffff' ? { shadowColor: light, shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } } : null}>
                    <Letters width={W} height={H} color={b.color} />
                  </View>
                </Animated.View>
              </Animated.View>
            ))}
          </>
        )}
      </View>
      {label ? (
        <Animated.Text style={[styles.label, size === 'section' && styles.labelSection, { opacity: reduced ? 1 : labelPulse }]}>
          {label}
        </Animated.Text>
      ) : (
        <Text style={styles.srOnly}>Loading</Text>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', alignItems: 'center', justifyContent: 'center', gap: 16 },
  page: { flex: 1, minHeight: 320, paddingVertical: 40, paddingHorizontal: 20 },
  section: { minHeight: 160, paddingVertical: 28, paddingHorizontal: 16, gap: 12 },
  window: { position: 'absolute', top: 0, left: 0, overflow: 'hidden' },
  label: { color: 'rgba(255,255,255,0.5)', fontSize: 13, fontWeight: '500', letterSpacing: 0.13, textAlign: 'center' },
  labelSection: { fontSize: 12 },
  srOnly: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
