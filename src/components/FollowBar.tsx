// src/components/FollowBar.tsx — the bar that follows you down a page
// (mobile port of web src/components/FollowBar.jsx + hooks/useFollowBar.js).
//
// Song, artist, playlist and release screens fill it with their own content.
//   • Hand-off, not a pop-in: the bar fades in as the page's title scrolls
//     under the top of the screen.
//   • Play docks late: the bar's Play (FollowBarDock) only shows once the
//     page's own Play has scrolled away, so there are never two on screen.
//   • Solid enough to read: the artwork blurred under a theme tint.
//   • 56 pt tall. Hidden means hidden: no touches while it's off.
//
// Usage:
//   const bar = useFollowBar();
//   <Animated.ScrollView onScroll={bar.onScroll} scrollEventThrottle={16} ref={bar.scrollRef}>
//     <View onLayout={bar.titleLayout}>…poster with the title…</View>
//     <View onLayout={bar.playLayout}>…the page's own Play…</View>
//   </Animated.ScrollView>
//   <FollowBar bar={bar} backdrop={art}>…content…</FollowBar>
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Animated, Image, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useUnisTheme, rgba } from '../theme/unisTheme';

export const FOLLOW_BAR_H = 56;

export function useFollowBar() {
  const scrollY = useRef(new Animated.Value(0)).current;
  const titleBottom = useRef(260);
  const playBottom = useRef(320);
  const [shown, setShown] = useState(false);
  const [docked, setDocked] = useState(false);
  const scrollRef = useRef<any>(null);

  const onScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    {
      useNativeDriver: false,
      listener: (e: any) => {
        const y = e.nativeEvent.contentOffset.y;
        const s = y > titleBottom.current - FOLLOW_BAR_H - 40;
        const d = y > playBottom.current - FOLLOW_BAR_H;
        setShown((v) => (v === s ? v : s));
        setDocked((v) => (v === d ? v : d));
      },
    },
  ), [scrollY]);

  const titleLayout = useCallback((e: LayoutChangeEvent) => {
    titleBottom.current = e.nativeEvent.layout.y + e.nativeEvent.layout.height;
  }, []);
  const playLayout = useCallback((e: LayoutChangeEvent) => {
    playBottom.current = e.nativeEvent.layout.y + e.nativeEvent.layout.height;
  }, []);
  const scrollToTop = useCallback(() => {
    const n = scrollRef.current;
    if (n?.scrollTo) n.scrollTo({ y: 0, animated: true });
    else if (n?.scrollToOffset) n.scrollToOffset({ offset: 0, animated: true });
  }, []);

  // The bar fades in over the 70 pt of scroll the title takes to go under.
  const opacity = scrollY.interpolate({
    inputRange: [Math.max(0, titleBottom.current - FOLLOW_BAR_H - 100), Math.max(1, titleBottom.current - FOLLOW_BAR_H - 30)],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  return { scrollY, onScroll, titleLayout, playLayout, shown, docked, scrollRef, scrollToTop, opacity };
}

export type FollowBarState = ReturnType<typeof useFollowBar>;

export default function FollowBar({ bar, backdrop, children }: { bar: FollowBarState; backdrop?: string | null; children: React.ReactNode }) {
  const t = useUnisTheme();
  return (
    <Animated.View
      pointerEvents={bar.shown ? 'auto' : 'none'}
      accessibilityElementsHidden={!bar.shown}
      importantForAccessibility={bar.shown ? 'auto' : 'no-hide-descendants'}
      style={[styles.bar, { opacity: bar.opacity }]}
    >
      {!!backdrop && <Image source={{ uri: backdrop }} style={[StyleSheet.absoluteFill, { transform: [{ scale: 1.4 }] }]} blurRadius={30} />}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: rgba(t.primary, 0.28) }]} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(7,9,15,0.62)' }]} />
      <View style={styles.inner}>{children}</View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0, height: FOLLOW_BAR_H, overflow: 'hidden', zIndex: 20, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.12)' },
  inner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 },
});
