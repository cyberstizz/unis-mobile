// src/components/Header.tsx — mobile port of web header.jsx (Dec 2026 redesign).
//
// The phone header, 56px:
//   • Left: the logo in a pill with a two-line menu mark. It opens the menu
//     (your account, the links the bottom bar doesn't have, Settings, Help,
//     Log out). A dot on the mark means something new is inside.
//   • Right: Messages with its unread count.
// No profile picture: the logo is the one constant, so every user's header
// looks the same. Search lives in the bottom bar's Search tab.
//
// The logo is the remastered wordmark (components/UnisWordmark) in the
// user's theme. It stretches once when the app opens (web: the "breath"),
// and presses in on tap. While music plays it pops on every kick and
// (a little smaller) every snare (utils/bassReactor + utils/logoMotion), and
// it reacts to the player (utils/logoGestures): sway on a song change (left
// for previous), hop on resume, squash on pause, shake when a song fails.
// The pops stop while Now Playing covers the header, with Reduce Motion, and
// while a gesture plays.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useAuth } from '../context/AuthContext';
import { useUnisTheme, mix } from '../theme/unisTheme';
import { MessagesIcon } from '../icons/UnisIcons';
import { openDrawer, openScreen } from '../navigation/navigationRef';
import useUnreadMessages from '../hooks/useUnreadMessages';
import UnisWordmark from './UnisWordmark';
import { usePlayer } from '../context/PlayerContext';
import { attachDeck, ensureRunning, isPulseEnabled, subscribeBeat } from '../utils/bassReactor';
import { createLogoMotionState, logoScale, stepLogoMotion } from '../utils/logoMotion';
import { createGesturePlayer, createPlaybackGestureTracker, GESTURE_CONFIG, type GestureName } from '../utils/logoGestures';
import { onAppEvent } from '../utils/appEvents';
import useReducedMotion from '../hooks/useReducedMotion';

export const HEADER_HEIGHT = 56;

const TEXT = '#f3f5fa';

// The stretch plays once per app launch (web: once per browser session).
let breathed = false;

const Header: React.FC = () => {
  const insets = useSafeAreaInsets();
  const t = useUnisTheme();
  const { user, isGuest, theme } = useAuth();
  const signedIn = !!user && !isGuest;
  const unread = useUnreadMessages(signedIn);

  const press = useRef(new Animated.Value(1)).current;
  const breath = useRef(new Animated.Value(breathed ? 1 : 0)).current;
  const beat = useRef(new Animated.Value(1)).current;
  const reduced = useReducedMotion();
  const { currentMedia, isPlaying, isExpanded, activeDeckRef, navDirectionRef } = usePlayer();
  const mediaId: string | null = currentMedia ? (currentMedia.qid || currentMedia.id || currentMedia.songId || null) : null;

  // ── Gestures ──
  const [gestureTransform, setGestureTransform] = useState<any[]>([]);
  const gestureRef = useRef<ReturnType<typeof createGesturePlayer> | null>(null);
  if (!gestureRef.current) gestureRef.current = createGesturePlayer(setGestureTransform);
  const trackerRef = useRef<ReturnType<typeof createPlaybackGestureTracker> | null>(null);
  if (!trackerRef.current) trackerRef.current = createPlaybackGestureTracker();
  const prevMediaIdRef = useRef(mediaId);   // the restored song on launch isn't a change
  const prevPlayingRef = useRef(isPlaying);
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasPlayedRef = useRef(false);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const runGesture = useCallback((name: GestureName, opts?: { direction?: number }) => {
    if (reduced) return;
    gestureRef.current?.play(name, opts);
  }, [reduced]);

  // Song change → sway; resume → hop; pause → squash.
  useEffect(() => {
    const now = Date.now();
    const tracker = trackerRef.current!;
    const clearPause = () => { if (pauseTimerRef.current) { clearTimeout(pauseTimerRef.current); pauseTimerRef.current = null; } };

    if (mediaId !== prevMediaIdRef.current) {
      const hadPrevious = prevMediaIdRef.current != null;
      prevMediaIdRef.current = mediaId;
      if (mediaId != null) {
        clearPause();
        const result = tracker.songChanged({ hadPrevious, navMarker: navDirectionRef.current, nowMs: now });
        navDirectionRef.current = null;
        if (result) runGesture('sway', { direction: result.direction });
      }
    }

    if (isPlaying !== prevPlayingRef.current) {
      prevPlayingRef.current = isPlaying;
      if (isPlaying) {
        hasPlayedRef.current = true;
        clearPause();
        if (tracker.playStarted({ nowMs: now }) === 'hop') runGesture('hop');
      } else if (tracker.playStopped({ ended: false, nowMs: now })) {
        clearPause();
        pauseTimerRef.current = setTimeout(() => {
          pauseTimerRef.current = null;
          if (isPlayingRef.current) return; // a blip, not a pause
          tracker.pauseConfirmed();
          runGesture('squash');
        }, GESTURE_CONFIG.pauseConfirmMs);
      }
    }
  }, [mediaId, isPlaying, navDirectionRef, runGesture]);

  // A song that fails to play → shake (not before anything has played).
  useEffect(() => onAppEvent('playback-failed', () => {
    if (hasPlayedRef.current) runGesture('shake');
  }), [runGesture]);

  useEffect(() => () => {
    if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
    gestureRef.current?.stop();
  }, []);

  // ── Beat pops ── (no React state per frame: the Animated.Value is set directly)
  useEffect(() => {
    if (reduced || !isPulseEnabled() || !isPlaying || isExpanded) { beat.setValue(1); return undefined; }
    let unsubscribe: (() => void) | null = null;
    const start = () => {
      if (!attachDeck(activeDeckRef.current)) return false;
      const m = createLogoMotionState();
      unsubscribe = subscribeBeat((frame) => {
        const deck = activeDeckRef.current;
        attachDeck(deck);
        if (!deck || deck.muted || deck.volume === 0 || gestureRef.current?.running()) {
          m.pulse = 0;
          beat.setValue(1);
          return;
        }
        beat.setValue(logoScale(stepLogoMotion(m, frame)));
      });
      ensureRunning();
      return true;
    };
    // The graph can still be waking up on the first play: try once more.
    const retry = start() ? null : setTimeout(start, 800);
    return () => {
      if (retry) clearTimeout(retry);
      unsubscribe?.();
      beat.setValue(1);
    };
  }, [reduced, isPlaying, isExpanded, activeDeckRef, beat]);

  useEffect(() => {
    if (breathed) return undefined;
    breathed = true;
    let anim: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduced) => {
        if (reduced) { breath.setValue(1); return; }
        anim = Animated.timing(breath, { toValue: 1, duration: 1500, delay: 400, easing: Easing.linear, useNativeDriver: true });
        anim.start();
      });
    return () => anim?.stop();
  }, [breath]);

  // web @keyframes logoStretch
  const STEPS = [0, 0.18, 0.36, 0.52, 0.65, 0.76, 0.86, 1];
  const scaleX = breath.interpolate({ inputRange: STEPS, outputRange: [1, 1.15, 0.92, 1.08, 0.97, 1.03, 0.99, 1] });
  const scaleY = breath.interpolate({ inputRange: STEPS, outputRange: [1, 0.91, 1.06, 0.96, 1.02, 0.99, 1.01, 1] });

  const pressIn = () => Animated.timing(press, { toValue: 0.93, duration: 80, useNativeDriver: true }).start();
  const pressOut = () => Animated.timing(press, { toValue: 1, duration: 160, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();

  const badge = unread > 99 ? '99+' : String(unread);

  return (
    <View style={[styles.header, { paddingTop: insets.top }]}>
      <View style={styles.inner}>
        <Animated.View style={{ transform: [{ scale: press }] }}>
          <Pressable
            onPress={openDrawer}
            onPressIn={pressIn}
            onPressOut={pressOut}
            style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
            accessibilityRole="button"
            accessibilityLabel={unread > 0 ? 'Open menu, something new inside' : 'Open menu'}
          >
            <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
              <Path d="M4 8h16M4 16h10" stroke={TEXT} strokeWidth={2.2} strokeLinecap="round" />
            </Svg>
            <Animated.View style={{ transform: [{ scaleX }, { scaleY }] }}>
              <Animated.View style={{ transform: [...gestureTransform, { scale: beat }] }}>
                <UnisWordmark height={15} decorative />
              </Animated.View>
            </Animated.View>
            {unread > 0 && <View style={[styles.menuDot, { backgroundColor: mix(t.primary, '#ffffff', 0.45) }]} />}
          </Pressable>
        </Animated.View>

        {signedIn && (
          <View style={styles.right}>
            <Pressable
              onPress={() => openScreen('Messages')}
              style={({ pressed }) => [styles.round, pressed && styles.roundPressed]}
              accessibilityRole="button"
              accessibilityLabel={unread > 0 ? `Messages, ${unread} unread` : 'Messages'}
            >
              <MessagesIcon size={20} color={TEXT} />
              {unread > 0 && (
                <View style={[styles.count, { backgroundColor: t.primary }]}>
                  <Text style={[styles.countText, theme === 'yellow' && { color: '#0c1018' }]}>{badge}</Text>
                </View>
              )}
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: { width: '100%', backgroundColor: 'rgba(9, 12, 19, 0.97)', zIndex: 10 },
  inner: { height: HEADER_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, gap: 12 },
  pill: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 11,
    paddingRight: 13,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  pillPressed: { backgroundColor: 'rgba(255,255,255,0.09)' },
  menuDot: { position: 'absolute', top: 7, left: 9, width: 8, height: 8, borderRadius: 4, borderWidth: 2, borderColor: '#07090f' },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 'auto' },
  round: {
    width: 40,
    height: 40,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  roundPressed: { backgroundColor: 'rgba(255,255,255,0.1)', transform: [{ scale: 0.94 }] },
  count: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#07090f',
  },
  countText: { color: '#fff', fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
});

export default Header;
