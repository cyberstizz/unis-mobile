// src/components/AudioDecks.tsx
//
// Mounts the player's two native <Audio> elements (plus the Mix editor's two
// preview decks) (react-native-audio-api)
// and binds each to its Deck (utils/audioDeck.ts). Rendered once, inside
// PlayerProvider; it draws nothing.
//
// Every prop except `source` stays fixed: the element reloads its song when
// any of them changes. Both elements share the app's one AudioContext, so
// their sound can be routed through the graph (utils/audioGraph.ts).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Audio } from 'react-native-audio-api';
import type { AudioTagHandle } from 'react-native-audio-api';
import { Deck, DECKS, PREVIEW_DECKS, DeckHandle } from '../utils/audioDeck';
import { getContext } from '../utils/audioGraph';

const DeckElement: React.FC<{ deck: Deck }> = ({ deck }) => {
  const [source, setSource] = useState<string | null>(null);
  const ref = useRef<AudioTagHandle | null>(null);
  const context = getContext() ?? undefined;

  useEffect(() => {
    deck.setSource = (src) => setSource(src);
    return () => { deck.setSource = null; };
  }, [deck]);

  const bindRef = useCallback((h: AudioTagHandle | null) => {
    ref.current = h;
    deck.handle = (h as DeckHandle) || null;
  }, [deck]);

  const onLoad = useCallback(() => deck._onLoad(), [deck]);
  const onError = useCallback((e: Error) => {
    console.warn(`[deck ${deck.name}] could not load:`, e?.message || e);
    deck._onError(e);
  }, [deck]);
  const onPositionChange = useCallback((s: number) => deck._onTime(s), [deck]);
  const onEnded = useCallback(() => deck._onEnded(), [deck]);
  const onPlay = useCallback(() => deck._onPlay(), [deck]);
  const onPause = useCallback(() => deck._onPause(), [deck]);
  const onWaiting = useCallback(() => deck._onWaiting(), [deck]);
  const onPlaying = useCallback(() => deck._onPlaying(), [deck]);

  if (!context) return null;
  return (
    <Audio
      ref={bindRef}
      source={source || ''}
      context={context}
      preload="auto"
      autoPlay={false}
      loop={false}
      controls={false}
      preservesPitch
      onLoad={onLoad}
      onError={onError}
      onPositionChange={onPositionChange}
      onEnded={onEnded}
      onPlay={onPlay}
      onPause={onPause}
      onWaiting={onWaiting}
      onPlaying={onPlaying}
    />
  );
};

const AudioDecks: React.FC = () => (
  <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <DeckElement deck={DECKS[0]} />
    <DeckElement deck={DECKS[1]} />
    {/* The Mix editor's Preview decks (utils/mixPreview.ts): idle until a preview runs. */}
    <DeckElement deck={PREVIEW_DECKS[0]} />
    <DeckElement deck={PREVIEW_DECKS[1]} />
  </View>
);

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 0, height: 0, overflow: 'hidden', opacity: 0 },
});

export default AudioDecks;
