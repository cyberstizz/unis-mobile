// src/components/LyricMatches.tsx — mobile port of web components/LyricMatches.jsx.
//
// Lyric matches ("find a song by a line"), shared by the search overlay and
// Discover.
//   <LyricLine match />      the matched line in quotes, the typed words
//                            underlined in the theme colour
//   <LyricMatchesSection />  Discover's "From the lyrics in {place}": fetches
//                            its own matches, reports how many it found (so
//                            Discover doesn't say "Nothing here" when only
//                            lyrics matched), and opens the song on tap.
import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { buildUrl } from '../utils/buildUrl';
import { fetchLyricMatches, canSearchLyrics, type LyricMatch } from '../utils/lyricSearch';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { SERIF } from './ui/kit';

export const MicGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 14, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round"><Path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM19 11a7 7 0 0 1-14 0M12 18v3" /></Svg>
);

export const LyricLine: React.FC<{ match: Partial<LyricMatch> | any; numberOfLines?: number; style?: any }> = ({ match, numberOfLines = 2, style }) => {
  const t = useUnisTheme();
  const line: string = match?.line || '';
  const s = Math.max(0, Math.min(line.length, match?.matchStart ?? 0));
  const e = Math.max(s, Math.min(line.length, match?.matchEnd ?? 0));
  return (
    <Text style={[styles.line, style]} numberOfLines={numberOfLines}>
      “{line.slice(0, s)}
      {e > s && <Text style={[styles.mark, { textDecorationColor: mix(t.primary, '#ffffff', 0.4), color: '#fff' }]}>{line.slice(s, e)}</Text>}
      {line.slice(e)}”
    </Text>
  );
};

export function LyricMatchesSection({ query, jurisdictionId = null, placeName = '', onCount }: { query: string; jurisdictionId?: string | null; placeName?: string; onCount?: (n: number) => void }) {
  const t = useUnisTheme();
  const [items, setItems] = useState<LyricMatch[]>([]);
  useEffect(() => {
    let alive = true;
    if (!canSearchLyrics(query)) { setItems([]); onCount?.(0); return undefined; }
    fetchLyricMatches(query, { jurisdictionId, limit: 9 }).then((list) => {
      if (!alive) return;
      setItems(list);
      onCount?.(list.length);
    });
    return () => { alive = false; };
  }, [query, jurisdictionId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!items.length) return null;
  return (
    <View style={{ marginTop: 22 }}>
      <View style={styles.head}>
        <MicGlyph size={18} />
        <Text style={styles.title}>From the lyrics{placeName ? <> in <Text style={styles.em}>{placeName}</Text></> : null}</Text>
      </View>
      <View style={{ gap: 8 }}>
        {items.map((m) => {
          const art = buildUrl(m.artworkUrl);
          return (
            <Pressable key={m.songId} onPress={() => openScreen('Song', { songId: m.songId })} style={styles.card} accessibilityLabel={`${m.title} by ${m.artistName}. Lyrics match: ${m.line}`}>
              {art ? <Image source={{ uri: art }} style={styles.art} /> : <View style={[styles.art, { backgroundColor: rgba(t.primary, 0.4) }]} />}
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={styles.cardTitle} numberOfLines={1}>{m.title}</Text>
                <Text style={styles.artist} numberOfLines={1}>{m.artistName}</Text>
                <LyricLine match={m} />
                <View style={[styles.badge, { backgroundColor: rgba(t.primary, 0.35) }]}><Text style={styles.badgeText}>Lyrics match</Text></View>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default LyricMatchesSection;

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  title: { color: '#fff', fontSize: 19, fontWeight: '800' },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  card: { flexDirection: 'row', gap: 12, padding: 10, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)' },
  art: { width: 56, height: 56, borderRadius: 8 },
  cardTitle: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  artist: { color: 'rgba(255,255,255,0.65)', fontSize: 12.5 },
  line: { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontStyle: 'italic', lineHeight: 18 },
  mark: { textDecorationLine: 'underline', fontWeight: '700' },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, marginTop: 2 },
  badgeText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },
});
