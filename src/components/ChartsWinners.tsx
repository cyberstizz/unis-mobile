// src/components/ChartsWinners.tsx — mobile port of web src/chartsWinners.jsx.
//
// The Charts screen's Winners tab: closed periods only, newest first.
//   • The latest winner gets a feature card with its streak and award card.
//   • Earlier periods are rows; one opens at a time to its final top 5, so
//     every win comes with its receipt.
//   • "Go to a date" starts the list at any closed period (period-safe, via
//     IntervalDatePicker and utils/periodBounds).
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { usePlayer } from '../context/PlayerContext';
import { useFeedback } from '../context/FeedbackContext';
import IntervalDatePicker from './IntervalDatePicker';
import { getLastCompletedPeriodEnd, type Interval } from '../utils/periodBounds';
import { playEntry, formatCount } from '../utils/standings';
import { fetchWinners, fetchFinalTop, wordsFor, type WinnerRow } from '../utils/winners';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { SERIF } from './ui/kit';

const MIN_DATE = '2025-10-26';
const PAGE = 10;

const PlayGlyph: React.FC<{ size?: number }> = ({ size = 16 }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M8 5.5v13l11-6.5z" fill="#fff" /></Svg>;
const Chevron: React.FC<{ open?: boolean }> = ({ open }) => (
  <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" style={open ? { transform: [{ rotate: '180deg' }] } : undefined}><Path d="M7 10l5 5 5-5" /></Svg>
);
const Star = () => <Svg width={14} height={14} viewBox="0 0 24 24"><Path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="#f5c451" /></Svg>;

export const ChartArt: React.FC<{ src?: string | null; label: string; size: number; round?: boolean; radius?: number }> = ({ src, label, size, round, radius = 8 }) => {
  const t = useUnisTheme();
  const [broken, setBroken] = useState(false);
  const shape = { width: size, height: size, borderRadius: round ? size / 2 : radius };
  if (!src || broken) {
    return <View style={[shape, styles.none, { backgroundColor: mix(t.primary, '#07090f', 0.35) }]}><Text style={[styles.noneText, { fontSize: size * 0.38 }]}>{(label || '?').trim().charAt(0).toUpperCase()}</Text></View>;
  }
  return <Image source={{ uri: src }} style={shape} onError={() => setBroken(true)} />;
};

const asEntry = (w: WinnerRow): any => ({ type: w.type, id: w.targetId, name: w.name, artistName: w.artistName, artistId: w.artistId, artwork: w.artwork, fileUrl: w.fileUrl });

function useWinners({ type, period, genre, jurisdictionId, before }: { type: 'song' | 'artist'; period: string; genre: string; jurisdictionId: string; before: string | null }) {
  const [state, setState] = useState<{ loading: boolean; error: string | null; rows: WinnerRow[] }>({ loading: true, error: null, rows: [] });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ loading: true, error: null, rows: [] });
    fetchWinners({ type, period, genre, jurisdictionId, before })
      .then((rows) => { if (active) setState({ loading: false, error: null, rows }); })
      .catch((err) => {
        if (!active) return;
        console.error('[Charts] winners load failed:', err?.message || err);
        setState({ loading: false, error: "Past winners didn't load. Check your connection and try again.", rows: [] });
      });
    return () => { active = false; };
  }, [type, period, genre, jurisdictionId, before, nonce]);
  return { ...state, retry: () => setNonce((n) => n + 1) };
}

const FinalTop: React.FC<{ winner: WinnerRow; period: string; genre: string; jurisdictionId: string; onAward: (w: WinnerRow) => void }> = ({ winner, period, genre, jurisdictionId, onAward }) => {
  const t = useUnisTheme();
  const [state, setState] = useState<{ loading: boolean; rows: any[] | null; error: boolean }>({ loading: true, rows: null, error: false });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ loading: true, rows: null, error: false });
    fetchFinalTop({ winner, period, genre, jurisdictionId })
      .then((rows: any) => { if (active) setState({ loading: false, rows, error: false }); })
      .catch((err) => {
        if (!active) return;
        console.error('[Charts] final top 5 failed:', err?.message || err);
        setState({ loading: false, rows: null, error: true });
      });
    return () => { active = false; };
  }, [winner, period, genre, jurisdictionId, nonce]);
  const top = state.rows?.[0]?.points || 0;
  return (
    <View style={styles.final}>
      {state.loading ? <Text style={styles.finalNote}>Loading the final top 5…</Text>
        : state.error ? (
          <Text style={styles.finalNote}>The final top 5 didn’t load. <Text style={styles.link} onPress={() => setNonce((n) => n + 1)}>Try again</Text></Text>
        ) : state.rows?.length ? (
          <>
            <Text style={styles.finalNote}>Final top 5</Text>
            {state.rows.map((r: any) => (
              <View key={r.id || r.rank} style={styles.finalRow}>
                <Text style={[styles.finalRank, r.rank === 1 && { color: '#fff' }]}>{r.rank}</Text>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.finalName} numberOfLines={1}>{r.name}</Text>
                  <View style={styles.finalBar}><View style={{ height: '100%', borderRadius: 2, backgroundColor: r.rank === 1 ? t.primary : 'rgba(255,255,255,0.35)', width: `${top > 0 ? Math.max(4, Math.round((r.points / top) * 100)) : 0}%` }} /></View>
                </View>
                <Text style={styles.finalPts}>{formatCount(r.points)} pts</Text>
              </View>
            ))}
          </>
        ) : null}
      {!!winner.id && <Text style={[styles.link, { marginTop: 8 }]} onPress={() => onAward(winner)}>See the award card →</Text>}
    </View>
  );
};

interface Props {
  type: 'song' | 'artist';
  period: string;
  genre: string;
  jurisdictionId: string;
  placeLabel: string;
  before: string | null;
  onPickDate: (d: string | null) => void;
}

export default function ChartsWinners({ type, period, genre, jurisdictionId, placeLabel, before, onPickDate }: Props) {
  const t = useUnisTheme();
  const { requestPlay } = usePlayer();
  const feedback = useFeedback();
  const { loading, error, rows, retry } = useWinners({ type, period, genre, jurisdictionId, before });
  const [openId, setOpenId] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  useEffect(() => { setOpenId(null); setShown(PAGE); }, [type, period, genre, jurisdictionId, before]);

  const words = wordsFor(period);
  const award = `${type === 'artist' ? 'Artist' : 'Song'} of the ${words.name}`;
  const streakText = (n: number) => `${n} ${n === 1 ? words.noun : words.nouns} running`;
  const play = useCallback(async (w: WinnerRow) => {
    const ok = await playEntry(asEntry(w), requestPlay as any, 'charts-winners');
    if (!ok) feedback.error(`${w.name} has nothing to play right now.`);
  }, [requestPlay, feedback]);
  const openAward = (w: WinnerRow) => openScreen('Award', { awardId: w.id });
  const openTarget = (w: WinnerRow) => openScreen(w.type === 'artist' ? 'Artist' : 'Song', w.type === 'artist' ? { artistId: w.targetId } : { songId: w.targetId });

  const [latest, ...earlier] = rows;
  const visible = earlier.slice(0, shown);
  const maxDate = getLastCompletedPeriodEnd(period as Interval);

  if (loading) {
    return (
      <View style={{ gap: 10 }} accessibilityLabel="Loading past winners">
        <View style={[styles.sk, { height: 220 }]} />
        {[0, 1, 2].map((i) => <View key={i} style={[styles.sk, { height: 64 }]} />)}
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>{error}</Text>
        <Pressable onPress={retry} style={styles.btn}><Text style={styles.btnText}>Try again</Text></Pressable>
      </View>
    );
  }

  return (
    <View>
      {!!before && (
        <Text style={styles.jump}>Showing winners from {latest?.label || 'that date'} back. <Text style={styles.link} onPress={() => onPickDate(null)}>Back to the latest</Text></Text>
      )}
      {!latest ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>No {award} yet in {placeLabel}</Text>
          <Text style={styles.emptyText}>When this {words.noun} closes, its #1 lands here.</Text>
        </View>
      ) : (
        <>
          <View style={[styles.latest, latest.quiet && { opacity: 0.92 }]}>
            {!!latest.artwork && <Image source={{ uri: latest.artwork }} blurRadius={40} style={[StyleSheet.absoluteFill, { opacity: 0.4 }]} />}
            <View style={styles.latestHead}>
              <View style={styles.medal}><Star /></View>
              <Text style={styles.latestAward}>{award}</Text>
              <Text style={styles.latestWhen}>{latest.label}</Text>
            </View>
            <View style={styles.latestBody}>
              <Pressable onPress={() => openTarget(latest)} accessibilityLabel={`Open ${latest.name}`}>
                <ChartArt src={latest.artwork} label={latest.name} size={96} round={latest.type === 'artist'} radius={12} />
              </Pressable>
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <Text style={styles.latestName} numberOfLines={2} onPress={() => openTarget(latest)}>{latest.name}</Text>
                {!!latest.artistName && <Text style={styles.latestArtist} numberOfLines={1}>{latest.artistName}</Text>}
                <View style={styles.tags}>
                  {(latest.streak || 0) > 1 && <View style={[styles.tag, { backgroundColor: rgba(t.primary, 0.45) }]}><Text style={styles.tagText}>{streakText(latest.streak || 0)}</Text></View>}
                  {latest.quiet && <View style={styles.tag}><Text style={styles.tagText}>Quiet {words.noun} · decided on score</Text></View>}
                </View>
              </View>
            </View>
            <View style={styles.latestActions}>
              {!!latest.id && <Pressable onPress={() => openAward(latest)} style={[styles.btn, { flex: 1, backgroundColor: t.primary }]}><Text style={styles.btnText}>See the award card</Text></Pressable>}
              <Pressable onPress={() => play(latest)} style={styles.iconBtn} accessibilityLabel={`Play ${latest.name}`}><PlayGlyph /></Pressable>
            </View>
          </View>

          <View style={styles.earlierHead}>
            <Text style={styles.earlierTitle}>Earlier {words.nouns}</Text>
            <IntervalDatePicker interval={period as Interval} value={before || ''} onChange={(d) => onPickDate(d || null)} maxDate={maxDate} minDate={MIN_DATE} accent={t.primary} />
          </View>

          {earlier.length === 0 ? <Text style={styles.emptyText}>No earlier {words.nouns} yet.</Text> : (
            <View style={{ gap: 8 }}>
              {visible.map((w) => {
                const open = openId === w.id;
                return (
                  <View key={w.id || w.awardDate} style={[styles.row, open && { borderColor: rgba(t.primary, 0.6) }, w.quiet && { opacity: 0.85 }]}>
                    <Pressable onPress={() => setOpenId(open ? null : w.id)} style={styles.rowBtn} accessibilityState={{ expanded: open }}>
                      <Text style={styles.rowWhen} numberOfLines={2}>{w.label}</Text>
                      <ChartArt src={w.artwork} label={w.name} size={44} round={w.type === 'artist'} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.rowName} numberOfLines={1}>{w.name}</Text>
                        <Text style={styles.rowSub} numberOfLines={1}>{[w.artistName, (w.streak || 0) > 1 ? streakText(w.streak || 0) : null, w.quiet ? `Quiet ${words.noun}` : null].filter(Boolean).join(' · ')}</Text>
                      </View>
                      <Chevron open={open} />
                    </Pressable>
                    {open && <FinalTop winner={w} period={period} genre={genre} jurisdictionId={jurisdictionId} onAward={openAward} />}
                  </View>
                );
              })}
            </View>
          )}
          {earlier.length > shown && (
            <Pressable onPress={() => setShown((n) => n + PAGE)} style={[styles.btn, styles.wide]}><Text style={styles.btnText}>Show {Math.min(PAGE, earlier.length - shown)} more {words.nouns}</Text></Pressable>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  none: { alignItems: 'center', justifyContent: 'center' },
  noneText: { color: '#fff', fontWeight: '800' },
  sk: { borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.07)' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 30 },
  emptyTitle: { color: '#fff', fontSize: 18, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: 'rgba(255,255,255,0.65)', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  btn: { height: 44, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  btnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  wide: { marginTop: 12 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  link: { color: '#fff', fontWeight: '700', textDecorationLine: 'underline' },
  jump: { color: 'rgba(255,255,255,0.75)', fontSize: 13.5, marginBottom: 12 },
  latest: { padding: 16, borderRadius: 22, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', gap: 14 },
  latestHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  medal: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(245,196,81,0.2)' },
  latestAward: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '800' },
  latestWhen: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5 },
  latestBody: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  latestName: { color: '#fff', fontSize: 26, lineHeight: 30, fontFamily: SERIF, fontStyle: 'italic' },
  latestArtist: { color: 'rgba(255,255,255,0.8)', fontSize: 14 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  tag: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.1)' },
  tagText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  latestActions: { flexDirection: 'row', gap: 10 },
  earlierHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 24, marginBottom: 10 },
  earlierTitle: { color: '#fff', fontSize: 19, fontWeight: '800' },
  row: { borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', backgroundColor: 'rgba(255,255,255,0.04)', overflow: 'hidden' },
  rowBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  rowWhen: { width: 70, color: 'rgba(255,255,255,0.65)', fontSize: 12 },
  rowName: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  rowSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 1 },
  final: { paddingHorizontal: 14, paddingBottom: 14, gap: 8 },
  finalNote: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  finalRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  finalRank: { width: 18, color: 'rgba(255,255,255,0.6)', fontSize: 15, fontFamily: SERIF, fontStyle: 'italic' },
  finalName: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  finalBar: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)' },
  finalPts: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5 },
});
