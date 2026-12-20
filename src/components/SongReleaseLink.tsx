// src/components/SongReleaseLink.tsx — mobile port of web src/SongReleaseLink.jsx.
// "From the mixtape · Uptown Static · track 2" on the song screen. Shown only
// when the song is on a release; one tap opens the release.
import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Disc3 } from 'lucide-react-native';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { openScreen } from '../navigation/navigationRef';

const FROM: Record<string, string> = { ALBUM: 'From the album', EP: 'From the EP', MIXTAPE: 'From the mixtape', SINGLE: 'From the single' };

export default function SongReleaseLink({ releaseId, trackNumber }: { releaseId: string; trackNumber?: number | null }) {
  const [release, setRelease] = useState<any>(null);
  useEffect(() => {
    if (!releaseId) { setRelease(null); return undefined; }
    let cancelled = false;
    axiosInstance.get(`/v1/releases/${releaseId}`)
      .then((res) => { if (!cancelled) setRelease(res.data?.release || null); })
      .catch((err) => { console.error('Release link failed to load:', releaseId, err?.message); if (!cancelled) setRelease(null); });
    return () => { cancelled = true; };
  }, [releaseId]);
  if (!release) return null;
  const cover = buildUrl(release.coverUrl);
  return (
    <Pressable onPress={() => openScreen('Release', { releaseId: release.releaseId })} style={({ pressed }) => [styles.link, pressed && { opacity: 0.85 }]} accessibilityRole="button">
      {cover ? <Image source={{ uri: cover }} style={styles.art} /> : <View style={[styles.art, styles.empty]}><Disc3 size={20} color="#fff" /></View>}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.from}>{FROM[release.type] || 'From'}</Text>
        <Text style={styles.title} numberOfLines={1}>{release.title}{trackNumber ? ` · track ${trackNumber}` : ''}</Text>
      </View>
      <ChevronRight size={18} color="rgba(255,255,255,0.7)" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.07)', marginBottom: 14 },
  art: { width: 48, height: 48, borderRadius: 8 },
  empty: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  from: { color: 'rgba(255,255,255,0.6)', fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  title: { color: '#fff', fontSize: 15, fontWeight: '700', marginTop: 2 },
});
