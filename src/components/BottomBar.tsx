// src/components/BottomBar.tsx — mobile port of web src/components/BottomBar.jsx.
//
// The bottom bar (web: phones and tablets; the app is always a phone).
//
// Rules it follows (same as web):
//   • Five tabs, always labelled, in an order that never changes:
//     Home · Feed · Vote · Search · Library. Home bottom-left, Library
//     bottom-right.
//   • Vote is the one coloured tab: a pill in the listener's theme.
//   • It never shrinks, hides or moves while scrolling. It steps aside only
//     while the keyboard is up, while Now Playing is open, while a message
//     thread is open (setChromeImmersive) and while the menu is open (the
//     menu is drawn under it in the app).
//   • Tapping the tab you're on asks that screen to scroll back to the top
//     (app event 'scroll-to-top' with { route }).
//   • Search opens a small card with two choices: Search (the search
//     overlay) and Community (Discover). The tab still lights up on Discover.
//
// It tells the rest of the app it's there through utils/bottomBar.ts, so the
// mini player sits on top of it and screens pad their content.
//
// HOME: the Home tab opens the Home screen (stack route HomeMain, web
// homePage.jsx).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { openScreen } from '../navigation/navigationRef';
import { emitAppEvent } from '../utils/appEvents';
import { BOTTOM_BAR_HEIGHT, setBottomBarShown, useChromeImmersive } from '../utils/bottomBar';
import SearchOverlay from './SearchOverlay';

/** The stack screen the Home tab opens. */
const HOME_SCREEN = 'HomeMain';

type TabKey = 'home' | 'feed' | 'vote' | 'search' | 'library' | 'community';

const TabIcon: React.FC<{ name: TabKey; color: string; fill: string; size?: number; stroke?: number }> = ({ name, color, fill, size = 24, stroke = 1.8 }) => {
  const line = { fill: 'none', stroke: color };
  const fs = { fill, stroke: color };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      {name === 'home' && (<><Path d="M4 10.5 12 4l8 6.5V19a1.4 1.4 0 0 1-1.4 1.4H5.4A1.4 1.4 0 0 1 4 19z" {...fs} /><Path d="M9.5 20.4v-5h5v5" {...line} /></>)}
      {name === 'feed' && (<><Rect x="4" y="4" width="16" height="9" rx="2.4" {...fs} /><Path d="M4.5 16.6h15M4.5 20h9.5" {...line} /></>)}
      {name === 'vote' && (<><Rect x="4" y="4.5" width="16" height="15" rx="3.4" {...line} /><Path d="M8.4 12l2.4 2.4L15.6 9.4" {...line} /></>)}
      {name === 'search' && (<><Circle cx="10.8" cy="10.8" r="6.6" {...fs} /><Path d="M15.8 15.8L20.4 20.4" {...line} /></>)}
      {name === 'library' && (<><Rect x="4" y="4" width="4" height="16" rx="1.2" {...fs} /><Rect x="10" y="4" width="4" height="16" rx="1.2" {...fs} /><Path d="M16.4 5.2l3.5 14.4" {...line} /></>)}
      {name === 'community' && (<><Circle cx="9.5" cy="8.5" r="3.4" {...fs} /><Path d="M3.6 19c.7-3 3-4.8 5.9-4.8s5.2 1.8 5.9 4.8M15.6 5.4a3.3 3.3 0 0 1 0 6.3M17.4 14.6c1.6.6 2.6 2.2 3 4.4" {...line} /></>)}
    </Svg>
  );
};

interface Tab {
  key: TabKey;
  label: string;
  match: (route: string) => boolean;
  open?: () => void;
}

const TABS: Tab[] = [
  { key: 'home', label: 'Home', match: (r) => r === HOME_SCREEN, open: () => openScreen(HOME_SCREEN) },
  { key: 'feed', label: 'Feed', match: (r) => r === 'Feed', open: () => openScreen('Feed') },
  { key: 'vote', label: 'Vote', match: (r) => r === 'Vote', open: () => openScreen('Vote') },
  { key: 'search', label: 'Search', match: (r) => r === 'Discover' || r === 'BrowseTag' },
  { key: 'library', label: 'Library', match: (r) => r === 'Playlists', open: () => openScreen('Playlists') },
];

interface Props {
  /** The focused screen's route name (AppNavigator works it out). */
  activeRoute: string;
  /** The menu (drawer) is open: the bar steps aside so it can't cover it. */
  drawerOpen: boolean;
}

export default function BottomBar({ activeRoute, drawerOpen }: Props) {
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  const t = useUnisTheme();
  const { theme } = useAuth();
  const { isExpanded } = usePlayer();
  const immersive = useChromeImmersive();

  const [typing, setTyping] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);     // Search / Community
  const [searchOpen, setSearchOpen] = useState(false); // the search overlay

  // Keyboard up.
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEvt, () => setTyping(true));
    const b = Keyboard.addListener(hideEvt, () => setTyping(false));
    return () => { a.remove(); b.remove(); };
  }, []);

  const shown = !typing && !isExpanded && !immersive && !drawerOpen;

  // Tell the player and the screens the bar is there.
  useEffect(() => { setBottomBarShown(shown); }, [shown]);
  useEffect(() => () => setBottomBarShown(false), []);

  // Step aside with a slide (never while scrolling — only for the cases above).
  const away = useRef(new Animated.Value(shown ? 0 : 1)).current;
  useEffect(() => {
    Animated.timing(away, { toValue: shown ? 0 : 1, duration: 220, useNativeDriver: true }).start();
  }, [shown, away]);

  // Any screen change closes the card and the search; so does stepping aside.
  useEffect(() => { setCardOpen(false); setSearchOpen(false); }, [activeRoute]);
  useEffect(() => { if (!shown) setCardOpen(false); }, [shown]);

  const closeSearch = useCallback(() => setSearchOpen(false), []);

  const goSearchResult = useCallback((screen: string, params: any) => {
    setSearchOpen(false);
    openScreen(screen, params);
  }, []);

  const openCommunity = () => {
    setCardOpen(false);
    if (activeRoute === 'Discover') { emitAppEvent('scroll-to-top', { route: 'Discover' }); return; }
    openScreen('Discover');
  };

  const go = (tab: Tab) => {
    if (tab.key === 'search') { setCardOpen((o) => !o); return; }
    if (tab.match(activeRoute)) { emitAppEvent('scroll-to-top', { route: activeRoute }); return; }
    tab.open?.();
  };

  const barH = BOTTOM_BAR_HEIGHT + insets.bottom;
  const idle = 'rgba(255,255,255,0.62)';
  const onColor = mix(t.primary, '#ffffff', 0.42);
  const onFill = rgba(t.primary, 0.3);

  return (
    <>
      <Animated.View
        pointerEvents={shown ? 'auto' : 'none'}
        accessibilityElementsHidden={!shown}
        importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
        style={[
          styles.bar,
          {
            height: barH,
            paddingBottom: insets.bottom,
            opacity: away.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
            transform: [{ translateY: away.interpolate({ inputRange: [0, 1], outputRange: [0, barH] }) }],
          },
        ]}
      >
        {TABS.map((tab) => {
          const active = tab.match(activeRoute) || (tab.key === 'search' && cardOpen);
          if (tab.key === 'vote') {
            return (
              <Pressable
                key={tab.key}
                style={styles.tab}
                onPress={() => go(tab)}
                accessibilityRole="button"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: active }}
              >
                {({ pressed }) => (
                  <>
                    <LinearGradient
                      colors={[t.primary2, t.primary]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={[styles.pill, { shadowColor: t.primary, transform: [{ scale: pressed ? 0.92 : 1 }] }]}
                    >
                      <TabIcon name="vote" color={theme === 'yellow' ? '#111624' : '#fff'} fill="none" size={21} stroke={2.1} />
                    </LinearGradient>
                    <Text style={[styles.label, { color: active ? '#fff' : onColor }]} numberOfLines={1}>{tab.label}</Text>
                  </>
                )}
              </Pressable>
            );
          }
          return (
            <Pressable
              key={tab.key}
              style={styles.tab}
              onPress={() => go(tab)}
              accessibilityRole="button"
              accessibilityLabel={tab.label}
              accessibilityState={tab.key === 'search' ? { selected: active, expanded: cardOpen } : { selected: active }}
            >
              {({ pressed }) => (
                <>
                  <View style={{ transform: [{ scale: pressed ? 0.9 : 1 }] }}>
                    <TabIcon name={tab.key} color={active ? onColor : idle} fill={active ? onFill : 'none'} />
                  </View>
                  <Text style={[styles.label, { color: active ? '#fff' : idle }]} numberOfLines={1}>{tab.label}</Text>
                </>
              )}
            </Pressable>
          );
        })}
      </Animated.View>

      {/* Search tab: Search or Community */}
      {cardOpen && (
        <>
          <Pressable style={styles.scrim} onPress={() => setCardOpen(false)} accessibilityLabel="Close" />
          <View style={[styles.pop, { bottom: barH + 12 }]} accessibilityLabel="Search or Community">
            <Pressable
              style={({ pressed }) => [styles.popItem, pressed && styles.popItemPressed]}
              onPress={() => { setCardOpen(false); setSearchOpen(true); }}
              accessibilityRole="button"
            >
              <View style={[styles.popIcon, { backgroundColor: t.soft }]}><TabIcon name="search" color={onColor} fill={onFill} size={20} /></View>
              <View style={styles.popText}>
                <Text style={styles.popTitle}>Search</Text>
                <Text style={styles.popSub}>Songs, artists, places, lyrics</Text>
              </View>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.popItem, pressed && styles.popItemPressed]}
              onPress={openCommunity}
              accessibilityRole="button"
            >
              <View style={[styles.popIcon, { backgroundColor: t.soft }]}><TabIcon name="community" color={onColor} fill={onFill} size={20} /></View>
              <View style={styles.popText}>
                <Text style={styles.popTitle}>Community</Text>
                <Text style={styles.popSub}>People and playlists near you</Text>
              </View>
            </Pressable>
            {/* The point sits over the Search tab, 70% across the screen. */}
            <View style={[styles.popPoint, { right: Math.max(16, screenW * 0.3 - 16) }]} />
          </View>
        </>
      )}

      <SearchOverlay visible={searchOpen} onClose={closeSearch} onNavigate={goSearchResult} />
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1001,
    elevation: 12,
    flexDirection: 'row',
    paddingHorizontal: 2,
    backgroundColor: 'rgba(9, 11, 18, 0.96)',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.07)',
  },
  tab: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'flex-start', gap: 3, paddingTop: 7 },
  label: { fontSize: 11, fontWeight: '600', letterSpacing: 0.1 },
  pill: {
    width: 46,
    height: 30,
    marginTop: -1,
    marginBottom: -2,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 6 },
  },
  scrim: { ...StyleSheet.absoluteFillObject, zIndex: 1003, backgroundColor: 'rgba(3, 4, 8, 0.42)' },
  pop: {
    position: 'absolute',
    zIndex: 1004,
    elevation: 16,
    right: 10,
    width: 280,
    maxWidth: '94%',
    padding: 6,
    borderRadius: 22,
    backgroundColor: '#111624',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    shadowColor: '#000',
    shadowOpacity: 0.55,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 18 },
  },
  popItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 16 },
  popItemPressed: { backgroundColor: 'rgba(255,255,255,0.06)' },
  popIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  popText: { flex: 1, minWidth: 0 },
  popTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  popSub: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, marginTop: 1 },
  popPoint: {
    position: 'absolute',
    bottom: -6,
    width: 12,
    height: 12,
    backgroundColor: '#111624',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    transform: [{ rotate: '45deg' }],
  },
});
