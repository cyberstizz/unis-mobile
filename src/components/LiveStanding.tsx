// src/components/LiveStanding.tsx — mobile port of web src/LiveStanding.jsx.
// Where the artist is in today's Artist of the Day race, read from the same
// board as Charts and the vote pages (GET /v1/awards/standings).
//
//   variant="card"  dashboard Home: "#3 in Harlem today", opens Races
//   variant="hero"  Races tab: the big live number
//
// Also exports PlaybackSettingsCard, the Settings card that opens the
// Playback sheet (web: PlaybackSettingsLink).
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, RefreshCw, Trophy } from 'lucide-react-native';
import { fetchStandings, formatCloseTime, type Board } from '../utils/standings';
import { useUnisTheme } from '../theme/unisTheme';
import { usePlaybackSettings, LEVEL_LABELS } from '../utils/playbackSettings';
import PlaybackSettingsSheet from './PlaybackSettingsSheet';
import { SERIF } from './ui/kit';

const fmt = (n: any) => Number(n || 0).toLocaleString('en-US');

function useLiveStanding(artistId?: string | null, jurisdictionId?: string | null) {
  const [state, setState] = useState<{ loading: boolean; error: boolean; board: Board | null }>({ loading: Boolean(artistId && jurisdictionId), error: false, board: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!artistId || !jurisdictionId) return undefined;
    let active = true;
    setState((s) => ({ ...s, loading: true, error: false }));
    fetchStandings({ type: 'artist', jurisdictionId, genre: 'all', period: 'daily', limit: 50 })
      .then((board) => { if (active) setState({ loading: false, error: false, board }); })
      .catch(() => { if (active) setState({ loading: false, error: true, board: null }); });
    return () => { active = false; };
  }, [artistId, jurisdictionId, tick]);
  const retry = useCallback(() => setTick((n) => n + 1), []);

  const entries = state.board?.entries || [];
  const index = entries.findIndex((e) => String(e.id) === String(artistId) || String(e.artistId) === String(artistId));
  const entry = index >= 0 ? entries[index] : null;
  const above = index > 0 ? entries[index - 1] : null;
  const live = (state.board?.state || 'LIVE') === 'LIVE';
  return {
    ...state,
    retry,
    live,
    rank: entry?.rank ?? null,
    points: entry?.points ?? 0,
    gap: entry && above ? Math.max(0, above.points - entry.points) : null,
    aboveRank: above?.rank ?? null,
    closes: state.board?.closesAt ? formatCloseTime(state.board.closesAt) : '',
  };
}

export default function LiveStanding({ artistId, jurisdictionId, placeName, variant = 'card', latestWin, onOpen }: {
  artistId?: string | null; jurisdictionId?: string | null; placeName?: string | null; variant?: 'card' | 'hero'; latestWin?: string | null; onOpen?: () => void;
}) {
  const t = useUnisTheme();
  const s = useLiveStanding(artistId, jurisdictionId);
  const place = placeName || 'your area';
  const when = s.live ? 'today' : 'yesterday';
  if (!jurisdictionId) return null;

  if (variant === 'hero') {
    return (
      <View style={[styles.card, styles.hero, { borderColor: t.border, backgroundColor: t.soft }]}>
        <View style={styles.kickerRow}>
          {s.live && <View style={styles.dot} />}
          <Text style={[styles.kicker, { color: t.textAccent }]}>{s.live ? 'LIVE · ARTIST OF THE DAY' : 'FINAL · ARTIST OF THE DAY'}</Text>
        </View>
        {s.loading ? <Text style={styles.muted}>Checking today’s race…</Text>
          : s.error ? <Text style={styles.muted}>Couldn’t load today’s race.</Text>
            : s.rank ? <Text style={styles.big}><Text style={styles.num}>#{fmt(s.rank)}</Text> in {place}</Text>
              : <Text style={styles.where}>Not in {place}’s top 50 {when} yet</Text>}
        {s.error ? (
          <Pressable onPress={s.retry} style={styles.retry}><RefreshCw size={13} color={t.textAccent} /><Text style={[styles.retryText, { color: t.textAccent }]}>Try again</Text></Pressable>
        ) : !s.loading && (
          <Text style={styles.detail}>
            {s.rank
              ? [
                `${fmt(s.points)} points`,
                s.gap != null && s.aboveRank ? `${fmt(s.gap)} behind #${s.aboveRank}` : s.rank === 1 ? 'in the lead' : null,
                s.live && s.closes ? `results final at ${s.closes}` : null,
              ].filter(Boolean).join(' · ')
              : 'Every play, like and vote today counts toward Artist of the Day.'}
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Pressable onPress={onOpen} style={styles.row} accessibilityRole="button" accessibilityLabel="Today’s race">
        <Text style={[styles.rowNum, { color: t.textAccent }]}>{s.rank ? `#${fmt(s.rank)}` : '—'}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.strong}>{s.loading ? 'Checking today’s race…' : s.rank ? `in ${place} ${when}` : `Not in the top 50 ${when}`}</Text>
          <Text style={styles.sub}>
            {s.error ? 'Couldn’t load today’s race.'
              : s.rank ? ['Artist of the day', `${fmt(s.points)} points`, s.live && s.closes ? `final at ${s.closes}` : null].filter(Boolean).join(' · ')
                : 'Plays, likes and votes today count toward Artist of the Day.'}
          </Text>
        </View>
        <ChevronRight size={18} color="rgba(255,255,255,0.6)" />
      </Pressable>
      {!!latestWin && (
        <View style={styles.win}><Trophy size={16} color={t.textAccent} /><Text style={styles.winText}>Latest win: {latestWin}</Text></View>
      )}
    </View>
  );
}

/** Settings card: levelling and transitions summary; opens the Playback sheet. */
export function PlaybackSettingsCard() {
  const [s] = usePlaybackSettings();
  const [open, setOpen] = useState(false);
  const tr = s.transitions === 'mix' ? 'Unis Mix' : s.transitions === 'crossfade' ? `Crossfade ${s.crossfadeSec} s` : 'No transitions';
  const summary = `Levelling ${LEVEL_LABELS[s.level].toLowerCase()} · ${tr}`;
  return (
    <View style={[styles.card, { padding: 16 }]}>
      <Text style={styles.h}>Play<Text style={styles.em}>back</Text></Text>
      <Pressable onPress={() => setOpen(true)} style={styles.linkRow} accessibilityRole="button" accessibilityLabel={`Playback settings. ${summary}`}>
        <View style={{ flex: 1 }}>
          <Text style={styles.strong}>Levelling and transitions</Text>
          <Text style={styles.sub}>{summary}</Text>
        </View>
        <ChevronRight size={18} color="rgba(255,255,255,0.6)" />
      </Pressable>
      <PlaybackSettingsSheet open={open} onClose={() => setOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', marginBottom: 14, overflow: 'hidden' },
  hero: { padding: 18 },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ff4d4f' },
  kicker: { fontSize: 11.5, fontWeight: '800', letterSpacing: 1 },
  big: { color: '#fff', fontSize: 24, fontWeight: '800', marginTop: 8 },
  num: { fontSize: 48, fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  where: { color: '#fff', fontSize: 20, fontWeight: '800', marginTop: 8 },
  muted: { color: 'rgba(255,255,255,0.65)', fontSize: 17, marginTop: 8 },
  detail: { color: 'rgba(255,255,255,0.75)', fontSize: 13.5, lineHeight: 19, marginTop: 6 },
  retry: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  retryText: { fontSize: 13.5, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rowNum: { fontSize: 30, fontFamily: SERIF, fontStyle: 'italic', minWidth: 52 },
  strong: { color: '#fff', fontSize: 15, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  win: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
  winText: { color: '#fff', fontSize: 13.5, fontWeight: '700', flex: 1 },
  h: { color: '#fff', fontSize: 20, fontWeight: '800', marginBottom: 4 },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
});
