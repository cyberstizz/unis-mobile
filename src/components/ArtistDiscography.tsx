// src/components/ArtistDiscography.tsx — mobile port of web src/ArtistDiscography.jsx.
//
// "Latest release" + "Discography" on the artist screen.
//   Latest release: the newest album/EP/mixtape/single, NEW for a week, with
//   Play (plays the whole release now; the queue picks up after).
//   Discography: filter chips (only for types the artist has) over a row of
//   covers. Songs on no release count as singles. "Show all songs" opens the
//   full Popular list.
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Disc3, Play } from 'lucide-react-native';
import axiosInstance from '../services/axiosInstance';
import { usePlayer } from '../context/PlayerContext';
import { useFeedback } from '../context/FeedbackContext';
import { buildUrl } from '../utils/buildUrl';
import { RELEASE_CHIPS, RELEASE_TYPE_LABEL, formatReleaseLength, isNewRelease } from '../utils/releases';
import { nameOf } from '../utils/displayName';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme } from '../theme/unisTheme';

const shortDate = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
};
const yearOf = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.getFullYear() : null;
};

interface Props { artistId: string; artistName: string; songs?: any[]; onShowAllSongs?: () => void }

export default function ArtistDiscography({ artistId, artistName, songs = [], onShowAllSongs }: Props) {
  const t = useUnisTheme();
  const { requestPlayCollection } = usePlayer();
  const feedback = useFeedback();
  const [releases, setReleases] = useState<any[]>([]);
  const [chip, setChip] = useState<string>('all');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!artistId) return undefined;
    let cancelled = false;
    setChip('all');
    axiosInstance.get(`/v1/releases/artist/${artistId}`)
      .then((res) => { if (!cancelled) setReleases(Array.isArray(res.data) ? res.data : []); })
      .catch((err) => { console.error('Releases failed to load:', artistId, err?.message); if (!cancelled) setReleases([]); });
    return () => { cancelled = true; };
  }, [artistId]);

  const items = useMemo(() => {
    const rel = releases.map((r) => ({ key: `r-${r.releaseId}`, type: r.type, title: r.title, cover: buildUrl(r.coverUrl), date: r.releasedAt, open: () => openScreen('Release', { releaseId: r.releaseId }) }));
    const loose = songs.filter((s) => !s.releaseId).map((s) => ({ key: `s-${s.songId}`, type: 'SINGLE', title: s.title, cover: buildUrl(s.artworkUrl), date: s.createdAt, open: () => openScreen('Song', { songId: s.songId }) }));
    return [...rel, ...loose].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  }, [releases, songs]);

  const present = useMemo(() => new Set(items.map((i) => i.type)), [items]);
  const chips = RELEASE_CHIPS.filter((c) => c.key === 'all' || present.has(c.key));
  const shown = chip === 'all' ? items : items.filter((i) => i.type === chip);
  if (items.length === 0) return null;
  const latest = releases[0] || null;

  const playLatest = async () => {
    if (!latest || starting) return;
    setStarting(true);
    try {
      const res = await axiosInstance.get(`/v1/releases/${latest.releaseId}`);
      const cover = buildUrl(latest.coverUrl);
      const tracks = (res.data?.tracks || []).map((s: any) => {
        const id = s.songId || s.id;
        return {
          ...s, id, songId: id, playlistItemId: id, title: s.title,
          artist: nameOf(s.artist) || artistName, artistName: nameOf(s.artist) || artistName, artistId: s.artist?.userId || artistId,
          artworkUrl: buildUrl(s.artworkUrl) || cover, artwork: buildUrl(s.artworkUrl) || cover,
          url: buildUrl(s.fileUrl), fileUrl: buildUrl(s.fileUrl),
        };
      }).filter((x: any) => x.url);
      if (!tracks.length) { feedback.info('This release has nothing to play right now'); return; }
      requestPlayCollection({ tracks, playlist: { playlistId: latest.releaseId, name: latest.title, coverUrl: cover } });
    } catch (err) {
      console.error('Could not start release:', err);
      feedback.error('Could not play this release');
    } finally {
      setStarting(false);
    }
  };

  const Cover: React.FC<{ uri?: string | null; size: number }> = ({ uri, size }) => (uri
    ? <Image source={{ uri }} style={{ width: size, height: size, borderRadius: 10 }} />
    : <View style={{ width: size, height: size, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' }}><Disc3 size={30} color="rgba(255,255,255,0.6)" /></View>);

  return (
    <View style={{ marginTop: 22 }} accessibilityLabel="Releases">
      {latest && (
        <>
          <Text style={styles.h} accessibilityRole="header">Latest release</Text>
          <View style={styles.latest}>
            <Pressable onPress={() => openScreen('Release', { releaseId: latest.releaseId })} style={styles.latestOpen}>
              <Cover uri={buildUrl(latest.coverUrl)} size={92} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.kickerRow}>
                  <Text style={styles.kicker}>{RELEASE_TYPE_LABEL[latest.type as keyof typeof RELEASE_TYPE_LABEL] || 'Release'}{latest.releasedAt ? ` · ${shortDate(latest.releasedAt)}` : ''}</Text>
                  {isNewRelease(latest.releasedAt) && <View style={[styles.newTag, { backgroundColor: t.primary }]}><Text style={styles.newText}>NEW</Text></View>}
                </View>
                <Text style={styles.latestTitle} numberOfLines={2}>{latest.title}</Text>
                <Text style={styles.latestMeta}>{latest.trackCount} song{latest.trackCount === 1 ? '' : 's'}{formatReleaseLength(latest.durationMs) ? ` · ${formatReleaseLength(latest.durationMs)}` : ''}</Text>
              </View>
            </Pressable>
            <Pressable onPress={playLatest} disabled={starting} style={[styles.play, { backgroundColor: t.primary }, starting && { opacity: 0.5 }]} accessibilityLabel={`Play ${latest.title}`}>
              <Play size={20} color="#fff" fill="#fff" />
            </Pressable>
          </View>
        </>
      )}
      <Text style={styles.h} accessibilityRole="header">Discography</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {chips.map((c) => (
          <Pressable key={c.key} onPress={() => setChip(c.key)} style={[styles.chip, chip === c.key && styles.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: chip === c.key }}>
            <Text style={[styles.chipText, chip === c.key && styles.chipTextOn]}>{c.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 12 }}>
        {shown.map((it) => (
          <Pressable key={it.key} onPress={it.open} style={{ width: 140 }}>
            <Cover uri={it.cover} size={140} />
            <Text style={styles.title} numberOfLines={1}>{it.title}</Text>
            <Text style={styles.sub}>{RELEASE_TYPE_LABEL[it.type as keyof typeof RELEASE_TYPE_LABEL] || 'Release'}{yearOf(it.date) ? ` · ${yearOf(it.date)}` : ''}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {onShowAllSongs && (
        <Pressable onPress={onShowAllSongs} style={styles.all}><Text style={styles.allText}>Show all songs</Text><ChevronRight size={15} color="#fff" /></Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  h: { color: '#fff', fontSize: 20, fontWeight: '800', marginBottom: 10, marginTop: 6 },
  latest: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', marginBottom: 18 },
  latestOpen: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kicker: { color: 'rgba(255,255,255,0.65)', fontSize: 11.5, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  newTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
  newText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  latestTitle: { color: '#fff', fontSize: 18, fontWeight: '800', marginTop: 3 },
  latestMeta: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 2 },
  play: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  chips: { gap: 8, paddingBottom: 12 },
  chip: { height: 32, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', justifyContent: 'center' },
  chipOn: { backgroundColor: '#fff', borderColor: 'transparent' },
  chipText: { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: '#07090f' },
  title: { color: '#fff', fontSize: 14, fontWeight: '700', marginTop: 8 },
  sub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 2 },
  all: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 14 },
  allText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
