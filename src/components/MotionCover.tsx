// src/components/MotionCover.tsx — mobile port of web src/components/MotionCover.jsx.
//
// A short muted loop some artists add in place of their cover art.
//   • It moves with the music: plays only while `active` (this song is the
//     one playing) and freezes on the current frame when paused.
//   • Off when Motion covers is off (Playback settings) or Reduce Motion is on.
//   • Never broken: the still cover stays until the loop is really playing,
//     and for good if the loop fails. No controls.
//   • Keeps time: the loop's speed is nudged (at most ±10%) so each pass lasts
//     a whole number of bars at the song's tempo.
//   • Pauses while the app is in the background.
//   • It never touches the music: muted, and mixing with other audio, so the
//     video player can't take the audio session from the player.
// onShow(true|false) tells the parent when the loop is on screen, so it can
// hide the still art. Uses expo-video (which also replaces expo-av for the
// app's other videos before the SDK 55 upgrade).
import React, { useEffect, useState } from 'react';
import { AppState, StyleSheet, type ViewStyle } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEvent } from 'expo';
import { buildUrl } from '../utils/buildUrl';
import { beatLockedRate, useMotionCover } from '../utils/motionCover';

interface Props {
  songId: string | null | undefined;
  active: boolean;
  style?: ViewStyle;
  onShow?: (shown: boolean) => void;
}

export default function MotionCover({ songId, active, style, onShow }: Props) {
  const { motion, allowed } = useMotionCover(songId);
  const src = motion && allowed ? buildUrl(motion.url) : null;
  const [blocked, setBlocked] = useState(false);
  const [started, setStarted] = useState(false);
  const [background, setBackground] = useState(AppState.currentState === 'background');

  const player = useVideoPlayer(src && !blocked ? src : null, (p) => {
    p.loop = true;
    p.muted = true;
    p.audioMixingMode = 'mixWithOthers';
    p.staysActiveInBackground = false;
    p.showNowPlayingNotification = false;
  });

  useEffect(() => { setBlocked(false); setStarted(false); }, [src]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setBackground(s === 'background'));
    return () => sub.remove();
  }, []);

  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  useEffect(() => { if (isPlaying) setStarted(true); }, [isPlaying]);
  useEffect(() => {
    if (status === 'error') {
      console.warn('[MotionCover] the loop failed to load; keeping the still cover', songId);
      setBlocked(true);
    }
  }, [status, songId]);

  const shouldRun = !!src && !blocked && active && !background;
  useEffect(() => {
    if (!src || blocked) return;
    try {
      player.playbackRate = beatLockedRate(motion?.durationMs, motion?.bpm);
      if (shouldRun) player.play(); else player.pause();
    } catch { /* player released */ }
  }, [player, shouldRun, src, blocked, motion?.durationMs, motion?.bpm]);

  // Once it has really started it stays shown while paused (a frozen frame).
  const shown = !!src && !blocked && started;
  useEffect(() => { onShow?.(shown); }, [shown, onShow]);
  useEffect(() => () => onShow?.(false), [onShow]);

  if (!src || blocked) return null;
  return (
    <VideoView
      player={player}
      style={[StyleSheet.absoluteFill, style, { opacity: shown ? 1 : 0 }]}
      contentFit="cover"
      nativeControls={false}
      allowsPictureInPicture={false}
      pointerEvents="none"
      accessible={false}
    />
  );
}
