// src/components/NewReleases.tsx — mobile port of web src/NewReleases.jsx.
// Release alerts in Messages.
//
//   NewReleasesRow   pinned above the chats: the newest covers, who dropped,
//                    how many you haven't seen. Hidden when there's nothing or
//                    when In Unis alerts are off (Settings).
//   NewReleasesView  the list: newest first, unseen ones tinted, the artist's
//                    note, one-tap play. Kept 90 days. Opening it marks
//                    everything seen (the badge clears).
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react-native';
import axiosInstance from '../services/axiosInstance';
import { usePlayer } from '../context/PlayerContext';
import { useFeedback } from '../context/FeedbackContext';
import { buildUrl } from '../utils/buildUrl';
import { nameOf } from '../utils/displayName';
import { onAppEvent } from '../utils/appEvents';
import { ALERTS_CHANGED, alertGroup, alertRowLine, alertTarget, alertVerb, alertWhen, fetchAlertSummary, fetchAlerts, markAlertsSeen, type AlertItem } from '../utils/releaseAlerts';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, rgba } from '../theme/unisTheme';
import { SERIF } from './ui/kit';

export const NewReleasesRow: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const t = useUnisTheme();
  const [summary, setSummary] = useState<any>(null);
  const load = useCallback(() => {
    fetchAlertSummary().then(setSummary).catch((err) => { console.error('Release alert summary failed:', err); setSummary(null); });
  }, []);
  useEffect(() => { load(); return onAppEvent(ALERTS_CHANGED, load); }, [load]);
  if (!summary?.inApp || !summary.preview?.length) return null;
  const unseen = Number(summary.unseen || 0);
  return (
    <Pressable onPress={onOpen} style={[styles.row, unseen > 0 && { borderColor: rgba(t.primary, 0.6), backgroundColor: rgba(t.primary, 0.14) }]} accessibilityLabel={`New releases${unseen ? `, ${unseen} new` : ''}`}>
      <View style={styles.covers}>
        {summary.preview.map((it: any, i: number) => {
          const art = buildUrl(it.coverUrl);
          return art
            ? <Image key={it.alertId} source={{ uri: art }} style={[styles.cover, { marginLeft: i ? -14 : 0, zIndex: 3 - i }]} />
            : <View key={it.alertId} style={[styles.cover, { marginLeft: i ? -14 : 0, backgroundColor: rgba(t.primary, 0.5) }]} />;
        })}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitle}>New releases</Text>
        <Text style={styles.rowSub} numberOfLines={1}>{alertRowLine(summary.names)}</Text>
      </View>
      {unseen > 0 && <View style={[styles.badge, { backgroundColor: t.primary }]}><Text style={styles.badgeText}>{unseen}</Text></View>}
      <ChevronRight size={18} color="rgba(255,255,255,0.7)" />
    </Pressable>
  );
};

const toTrack = (s: any, fallbackArtist: string, fallbackCover?: string | null) => {
  const id = s.songId || s.id;
  return {
    ...s, id, songId: id, playlistItemId: id, type: 'song', title: s.title || 'Untitled',
    artist: nameOf(s.artist) || fallbackArtist, artistName: nameOf(s.artist) || fallbackArtist, artistId: s.artist?.userId || s.artistId,
    artworkUrl: buildUrl(s.artworkUrl) || buildUrl(fallbackCover), artwork: buildUrl(s.artworkUrl) || buildUrl(fallbackCover),
    url: buildUrl(s.fileUrl), fileUrl: buildUrl(s.fileUrl), duration: s.duration || 0, explicit: !!s.explicit,
  };
};

export const NewReleasesView: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const t = useUnisTheme();
  const feedback = useFeedback();
  const { requestPlay, requestPlayCollection } = usePlayer();
  const [items, setItems] = useState<AlertItem[] | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchAlerts()
      .then((list) => {
        if (!active) return;
        setItems(list);
        if (list.some((i) => i.unseen)) markAlertsSeen().catch((err) => console.error('Marking alerts seen failed:', err));
      })
      .catch((err) => { console.error('Release alerts failed:', err); if (active) setError(true); });
    return () => { active = false; };
  }, []);

  const anyTinted = (items || []).some((i) => i.unseen);
  const play = async (it: AlertItem) => {
    setBusy(it.alertId);
    try {
      if (it.kind === 'RELEASE') {
        const res = await axiosInstance.get(`/v1/releases/${it.releaseId}`);
        const rel = res.data?.release;
        const tracks = (res.data?.tracks || []).map((s: any) => toTrack(s, it.artistName, rel?.coverUrl)).filter((x: any) => x.url);
        if (!tracks.length) throw new Error('nothing playable');
        requestPlayCollection({ tracks, playlist: { playlistId: it.releaseId, name: rel?.title || it.title, coverUrl: buildUrl(rel?.coverUrl) || tracks[0].artworkUrl } } as any);
      } else {
        const res = await axiosInstance.get(`/v1/media/song/${it.songId}`);
        const track = toTrack({ ...res.data, artistId: it.artistId }, it.artistName, it.coverUrl);
        if (!track.url) throw new Error('nothing playable');
        requestPlay(track as any);
      }
    } catch (err) {
      console.error('Playing from alerts failed:', err);
      feedback.error(`Couldn't play ${it.title}. Try again.`);
    } finally {
      setBusy(null);
    }
  };
  const open = (it: AlertItem) => { const target = alertTarget(it); openScreen(target.screen, target.params); };

  let lastGroup: string | null = null;
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.head}>
        <Pressable onPress={onBack} style={styles.round} accessibilityLabel="Back to messages"><ChevronLeft size={22} color="#fff" /></Pressable>
        <Text style={styles.title}>New releases</Text>
        {anyTinted && <Pressable onPress={() => setItems((list) => (list || []).map((i) => ({ ...i, unseen: false })))}><Text style={styles.seen}>Mark all seen</Text></Pressable>}
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 140 }}>
        <Text style={styles.lede}>From artists you follow. Kept for 90 days.</Text>
        {error ? <Text style={styles.empty}>Couldn’t load your new releases. Try again later.</Text>
          : items === null ? <Text style={styles.empty}>Loading…</Text>
            : items.length === 0 ? (
              <View style={styles.none}>
                <Text style={styles.noneTitle}>Nothing <Text style={styles.em}>new</Text> yet</Text>
                <Text style={styles.empty}>When an artist you follow drops a song, EP, mixtape or album, it shows up here.</Text>
                <Pressable onPress={() => openScreen('Find')} style={[styles.go, { backgroundColor: t.primary }]}><Text style={styles.goText}>Find artists near you</Text></Pressable>
              </View>
            ) : items.map((it) => {
              const group = alertGroup(it.at);
              const head = group !== lastGroup ? group : null;
              lastGroup = group;
              const art = buildUrl(it.coverUrl);
              return (
                <View key={it.alertId}>
                  {head && <Text style={styles.group}>{head}</Text>}
                  <View style={[styles.item, it.unseen && { backgroundColor: rgba(t.primary, 0.16) }]}>
                    <Pressable onPress={() => open(it)} style={styles.itemLink}>
                      {art ? <Image source={{ uri: art }} style={styles.art} /> : <View style={[styles.art, { backgroundColor: rgba(t.primary, 0.4) }]} />}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.who} numberOfLines={1}><Text style={styles.b}>{it.artistName}</Text> {alertVerb(it)} · {alertWhen(it.at)}</Text>
                        <Text style={styles.itemTitle} numberOfLines={1}>{it.title}</Text>
                        {!!it.note && <Text style={styles.note} numberOfLines={2}>“{it.note}”</Text>}
                      </View>
                    </Pressable>
                    <Pressable onPress={() => play(it)} disabled={busy === it.alertId} style={[styles.play, { backgroundColor: t.primary }, busy === it.alertId && { opacity: 0.5 }]} accessibilityLabel={`Play ${it.title}`}>
                      <Play size={16} color="#fff" fill="#fff" />
                    </Pressable>
                  </View>
                </View>
              );
            })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 18, marginTop: 12, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', backgroundColor: 'rgba(255,255,255,0.04)' },
  covers: { flexDirection: 'row' },
  cover: { width: 40, height: 40, borderRadius: 8, borderWidth: 2, borderColor: '#07090f' },
  rowTitle: { color: '#fff', fontSize: 15, fontWeight: '800' },
  rowSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 1 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 6 },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  title: { flex: 1, color: '#fff', fontSize: 24, fontWeight: '800' },
  seen: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, fontWeight: '700' },
  lede: { color: 'rgba(255,255,255,0.55)', fontSize: 13, marginVertical: 10 },
  empty: { color: 'rgba(255,255,255,0.65)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  none: { alignItems: 'center', gap: 10, paddingTop: 30 },
  noneTitle: { color: '#fff', fontSize: 22, fontWeight: '800' },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  go: { height: 44, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  goText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  group: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 14, marginBottom: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 14, marginBottom: 6 },
  itemLink: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  art: { width: 56, height: 56, borderRadius: 8 },
  who: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5 },
  b: { color: '#fff', fontWeight: '800' },
  itemTitle: { color: '#fff', fontSize: 15, fontWeight: '800', marginTop: 1 },
  note: { color: 'rgba(255,255,255,0.65)', fontSize: 12.5, fontStyle: 'italic', marginTop: 2 },
  play: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', paddingLeft: 2 },
});
