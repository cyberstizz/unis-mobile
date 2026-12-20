// src/components/LightPulse.tsx — runs Pulse while something that pulses is
// on screen (mobile port of web src/components/LightPulse.jsx).
//
// Mounted once inside the Player. While music plays and Now Playing is open
// (or a page asked with usePulseSpot), it follows the drums
// (utils/lightPulse) and moves pulseValue. Anywhere else it does no work.
import { useEffect, useRef } from 'react';
import { usePlayer } from '../context/PlayerContext';
import { usePlaybackSettings } from '../utils/playbackSettings';
import { startLightPulse, usePulseSpotsOn } from '../utils/lightPulse';
import useReducedMotion from '../hooks/useReducedMotion';

export default function LightPulse() {
  const { isPlaying, isExpanded, activeDeckRef, currentMedia } = usePlayer();
  const [settings] = usePlaybackSettings();
  const reduced = useReducedMotion();
  const spotsOn = usePulseSpotsOn();
  const on = settings.lightPulse && !reduced;
  const needed = !!isExpanded || spotsOn;
  const songKey = currentMedia?.qid || null;
  const deckRef = useRef(activeDeckRef);
  deckRef.current = activeDeckRef;

  useEffect(() => {
    if (!on || !needed || !isPlaying) return undefined;
    // The graph may still be waking up on the very first play: try again shortly.
    let stop = startLightPulse(() => deckRef.current.current);
    const retry = setTimeout(() => { stop(); stop = startLightPulse(() => deckRef.current.current); }, 800);
    return () => { clearTimeout(retry); stop(); };
  }, [on, needed, isPlaying, songKey]);

  return null;
}
