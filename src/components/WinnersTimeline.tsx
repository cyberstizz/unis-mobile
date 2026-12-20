// ═══════════════════════════════════════════════════════════════════════════
//  WinnersTimeline.tsx — mobile port of web winnersTimeline.jsx
//  (Hall of fame v3, Nov 2026 + Master Craftsmanship, Dec 2026)
//
//  Past poll winners for a jurisdiction. Used by the embedded section on the
//  jurisdiction screen (variant="embedded"); variant="full" still works for
//  any caller, but the full archive is now the Charts screen's Winners tab,
//  which "See the full archive" opens.
//
//    • Songs/Artists and the six periods use the same pill switcher as Charts.
//    • The latest winner gets a featured plate.
//    • Earlier winners are a wall of covers: each cover glows with its own
//      art, its medal pinned on a gold rail above it, ▶ and the award card on
//      the cover.
//    • Back-to-back wins get a streak tag ("2 weeks running").
//    • Quiet periods (NO_ACTIVITY) say so, with a medal in the theme colour.
//
//  DATA — GET /v1/awards/past?type={song|artist}&startDate=&endDate=
//        &jurisdictionId=&intervalId=  — one winner per genre per period comes
//  back; the first row per award_date (most votes) is kept.
// ═══════════════════════════════════════════════════════════════════════════
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { usePlayer } from '../context/PlayerContext';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { INTERVAL_IDS } from '../utils/IdMappings';
import { placeKey } from '../utils/winners';
import { nameOf as displayName } from '../utils/displayName';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { SERIF } from './ui/kit';

const PlayIcon: React.FC<{ size?: number }> = ({ size = 12 }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M8 5.5v13l10.5-6.5z" fill="#fff" /></Svg>;
const TrophyIcon = () => (
  <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><Path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 6h3a3 3 0 0 1-3 3M7 6H4a3 3 0 0 0 3 3" /></Svg>
);
const CardIcon: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinejoin="round"><Rect x={4} y={3} width={16} height={18} rx={2} /><Path d="M8 8h8M8 12h8M8 16h5" /></Svg>
);

export type IntervalValue = 'day' | 'week' | 'month' | 'quarter' | 'midterm' | 'year';
export type CategoryValue = 'song' | 'artist';

const INTERVALS: { value: IntervalValue; label: string; short: string; name: string; adj: string; noun: string; nouns: string }[] = [
  { value: 'day', label: 'Day', short: 'DAY', name: 'Day', adj: 'daily', noun: 'day', nouns: 'days' },
  { value: 'week', label: 'Week', short: 'WK', name: 'Week', adj: 'weekly', noun: 'week', nouns: 'weeks' },
  { value: 'month', label: 'Month', short: 'MO', name: 'Month', adj: 'monthly', noun: 'month', nouns: 'months' },
  { value: 'quarter', label: 'Quarter', short: 'QTR', name: 'Quarter', adj: 'quarterly', noun: 'quarter', nouns: 'quarters' },
  { value: 'midterm', label: 'Half', short: 'MID', name: 'Midterm', adj: 'half-year', noun: 'half-year', nouns: 'half-years' },
  { value: 'year', label: 'Year', short: 'YR', name: 'Year', adj: 'yearly', noun: 'year', nouns: 'years' },
];
const CATEGORIES: { value: CategoryValue; label: string }[] = [{ value: 'song', label: 'Songs' }, { value: 'artist', label: 'Artists' }];
const INTERVAL_KEY: Record<IntervalValue, string> = { day: 'daily', week: 'weekly', month: 'monthly', quarter: 'quarterly', midterm: 'midterm', year: 'annual' };
const INTERVAL_STEP_DAYS: Record<IntervalValue, number> = { day: 1, week: 7, month: 30, quarter: 91, midterm: 182, year: 365 };
const FETCH_PERIODS: Record<IntervalValue, number> = { day: 45, week: 52, month: 24, quarter: 12, midterm: 8, year: 6 };
const FALLBACK_SONG = require('../../assets/randomrapper.jpeg');

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const THIS_YEAR = `, ${new Date().getFullYear()}`;
const shortPeriod = (label: string) => (label.endsWith(THIS_YEAR) ? label.slice(0, -THIS_YEAR.length) : label);
const fmt = (n: any) => (Number(n) || 0).toLocaleString('en-US');

const formatPeriodLabel = (interval: IntervalValue, endDate: Date): string => {
  switch (interval) {
    case 'day': return endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    case 'week': {
      const start = new Date(endDate);
      start.setDate(start.getDate() - 6);
      const sm = start.toLocaleDateString('en-US', { month: 'short' });
      const em = endDate.toLocaleDateString('en-US', { month: 'short' });
      const y = endDate.getFullYear();
      return sm === em ? `${sm} ${start.getDate()} – ${endDate.getDate()}, ${y}` : `${sm} ${start.getDate()} – ${em} ${endDate.getDate()}, ${y}`;
    }
    case 'month': return endDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    case 'quarter': return `Q${Math.floor(endDate.getMonth() / 3) + 1} ${endDate.getFullYear()}`;
    case 'midterm': return `${endDate.getMonth() < 6 ? 'H1' : 'H2'} ${endDate.getFullYear()}`;
    case 'year': return String(endDate.getFullYear());
    default: return '';
  }
};

export interface TimelineEntry {
  id: string;
  periodLabel: string;
  type: CategoryValue;
  votesCount: number;
  totalPoints: number;
  genre: string;
  quiet: boolean;
  streak?: number;
  winner: { id: string; title?: string; artist?: string; artistId?: string; artwork?: string | null; fileUrl?: string | null; name?: string; photo?: string | null };
}

const normalizeAward = (award: any, interval: IntervalValue): TimelineEntry | null => {
  const base = {
    id: award.awardId,
    periodLabel: formatPeriodLabel(interval, new Date(`${award.awardDate}T00:00:00`)),
    type: award.targetType,
    votesCount: award.votesCount || 0,
    totalPoints: award.totalPoints || 0,
    genre: award.genre?.name || '',
    quiet: award.determinationMethod === 'NO_ACTIVITY',
  };
  if (award.targetType === 'song') {
    if (!award.song) return null;
    return { ...base, winner: { id: award.song.songId, title: award.song.title, artist: displayName(award.song.artist) || 'Unknown', artistId: award.song.artist?.userId, artwork: buildUrl(award.song.artworkUrl) || null, fileUrl: buildUrl(award.song.fileUrl) } };
  }
  if (!award.user) return null;
  return { ...base, winner: { id: award.user.userId, name: displayName(award.user) || award.user.username, photo: buildUrl(award.user.photoUrl) || null } };
};

const withStreaks = (entries: TimelineEntry[]) => {
  const runs = new Array(entries.length).fill(1);
  for (let i = entries.length - 2; i >= 0; i -= 1) if (entries[i].winner.id === entries[i + 1].winner.id) runs[i] = runs[i + 1] + 1;
  return entries.map((e, i) => ({ ...e, streak: runs[i] > 1 && (i === 0 || entries[i - 1].winner.id !== e.winner.id) ? runs[i] : 0 }));
};
const statLine = (e: TimelineEntry) => (e.votesCount > 0 ? `${fmt(e.votesCount)} vote${e.votesCount === 1 ? '' : 's'}` : e.quiet ? 'No votes, plays or likes' : 'Won on plays & likes');
const shortStat = (e: TimelineEntry) => (e.votesCount > 0 ? `${fmt(e.votesCount)} vote${e.votesCount === 1 ? '' : 's'}` : e.quiet ? 'No activity' : 'Plays & likes');

const Medal: React.FC<{ entry: TimelineEntry; short: string; small?: boolean }> = ({ entry, short, small }) => {
  const t = useUnisTheme();
  const bg = entry.quiet ? rgba(t.primary, 0.4) : entry.type === 'song' ? '#d8a93b' : t.primary;
  return (
    <View style={[styles.medal, small && styles.medalSm, { backgroundColor: bg }]}>
      <Text style={[styles.medalText, small && { fontSize: 8.5 }, entry.type === 'song' && !entry.quiet && { color: '#1c1404' }]}>{short}</Text>
    </View>
  );
};

interface Props {
  jurisdiction?: string;
  jurisdictionId?: string | null;
  initialInterval?: IntervalValue;
  initialCategory?: CategoryValue;
  variant?: 'embedded' | 'full';
  initialCount?: number;
  pageSize?: number;
  showHeader?: boolean;
}

const WinnersTimeline: React.FC<Props> = ({
  jurisdiction = 'Downtown Harlem', jurisdictionId = null, initialInterval = 'week', initialCategory = 'song',
  variant = 'embedded', initialCount = 5, pageSize = 5, showHeader = true,
}) => {
  const t = useUnisTheme();
  const { width } = useWindowDimensions();
  const { requestPlay } = usePlayer();
  const [activeInterval, setActiveInterval] = useState<IntervalValue>(initialInterval);
  const [activeCategory, setActiveCategory] = useState<CategoryValue>(initialCategory);
  const [visibleCount, setVisibleCount] = useState(initialCount);
  const [jurId, setJurId] = useState<string | null>(jurisdictionId);
  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const interval = INTERVALS.find((i) => i.value === activeInterval) || INTERVALS[1];
  const isSongs = activeCategory === 'song';

  useEffect(() => {
    if (jurisdictionId) { setJurId(jurisdictionId); return undefined; }
    let active = true;
    axiosInstance.get(`/v1/jurisdictions/byName/${encodeURIComponent(jurisdiction)}`)
      .then((res) => {
        if (!active) return;
        const first = Array.isArray(res.data) ? res.data[0] : res.data;
        if (first?.jurisdictionId) setJurId(first.jurisdictionId);
        else { setError(`Couldn't find ${jurisdiction}.`); setLoading(false); }
      })
      .catch((err) => {
        if (!active) return;
        console.error('[WinnersTimeline] byName lookup failed:', err?.message || err);
        setError('Couldn’t load past winners. Check your connection and try again.');
        setLoading(false);
      });
    return () => { active = false; };
  }, [jurisdiction, jurisdictionId]);

  useEffect(() => {
    if (!jurId) return undefined;
    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      const end = new Date();
      const start = new Date(end);
      start.setDate(start.getDate() - FETCH_PERIODS[activeInterval] * INTERVAL_STEP_DAYS[activeInterval]);
      const intervalId = INTERVAL_IDS[INTERVAL_KEY[activeInterval]];
      try {
        const res = await axiosInstance.get(`/v1/awards/past?type=${activeCategory}&startDate=${isoDate(start)}&endDate=${isoDate(end)}&jurisdictionId=${jurId}&intervalId=${intervalId}`);
        if (!active) return;
        const byDate = new Map<string, any>();
        (res.data || []).forEach((a: any) => { if (!byDate.has(a.awardDate)) byDate.set(a.awardDate, a); });
        const normalized = [...byDate.values()].map((a) => normalizeAward(a, activeInterval)).filter((e): e is TimelineEntry => e !== null);
        setEntries(withStreaks(normalized));
      } catch (err: any) {
        if (!active) return;
        console.error('[WinnersTimeline] awards fetch failed:', err?.message || err);
        setError('Couldn’t load past winners. Check your connection and try again.');
        setEntries([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [jurId, activeInterval, activeCategory, retryNonce]);

  const visible = entries.slice(0, visibleCount);
  const [latest, ...earlier] = visible;
  const hasMore = visibleCount < entries.length;

  const handleNavigate = (e: TimelineEntry) => openScreen(e.type === 'song' ? 'Song' : 'Artist', e.type === 'song' ? { songId: e.winner.id } : { artistId: e.winner.id });
  const handlePlay = useCallback((e: TimelineEntry) => {
    if (e.type !== 'song' || !e.winner.fileUrl) return;
    requestPlay({ type: 'song', id: e.winner.id, songId: e.winner.id, url: e.winner.fileUrl, fileUrl: e.winner.fileUrl, title: e.winner.title, artist: e.winner.artist, artistId: e.winner.artistId, artwork: e.winner.artwork, artworkUrl: e.winner.artwork } as any);
  }, [requestPlay]);
  const openArchive = () => openScreen('Charts', { tab: 'winners', place: placeKey(jurisdiction) || undefined, period: INTERVAL_KEY[activeInterval], type: activeCategory });
  const handleLoadMore = () => (variant === 'embedded' ? openArchive() : setVisibleCount((c) => Math.min(c + pageSize, entries.length)));
  const nameOf = (e: TimelineEntry) => (e.type === 'song' ? e.winner.title : e.winner.name) || '';
  const artOf = (e: TimelineEntry) => (e.type === 'song' ? e.winner.artwork : e.winner.photo);
  const artSource = (e: TimelineEntry) => (artOf(e) ? { uri: artOf(e) as string } : FALLBACK_SONG);
  const awardName = `${isSongs ? 'Song' : 'Artist'} of the ${interval.name}`;
  const streakText = (n: number) => `${n} ${n === 1 ? interval.noun : interval.nouns} running`;
  const tileW = (width - 32 - 12) / 2;

  const seg = (options: { value: string; label: string }[], value: string, onChange: (v: any) => void, label: string, scroll = false) => {
    const inner = options.map((o) => (
      <Pressable key={o.value} onPress={() => onChange(o.value)} style={[styles.segBtn, o.value === value && styles.segOn]} accessibilityState={{ selected: o.value === value }}>
        <Text style={[styles.segText, o.value === value && { color: '#07090f' }]}>{o.label}</Text>
      </Pressable>
    ));
    return scroll
      ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.seg} accessibilityLabel={label}>{inner}</ScrollView>
      : <View style={[styles.seg, { alignSelf: 'flex-start' }]} accessibilityLabel={label}>{inner}</View>;
  };

  return (
    <View>
      {showHeader && (
        <View style={{ marginBottom: 12 }}>
          <Text style={styles.title}>Hall of <Text style={styles.em}>fame</Text></Text>
          <Text style={styles.subtitle}>
            {variant === 'embedded' ? `Every song and artist ${jurisdiction} has crowned.` : `The complete record of who ${jurisdiction} has voted for, across every period since Unis began.`}
          </Text>
        </View>
      )}
      <View style={{ gap: 8, marginBottom: 14 }}>
        {seg(CATEGORIES, activeCategory, (v) => { setActiveCategory(v); setVisibleCount(initialCount); }, 'Show')}
        {seg(INTERVALS, activeInterval, (v) => { setActiveInterval(v); setVisibleCount(initialCount); }, 'Period', true)}
      </View>

      {loading ? (
        <View accessibilityLabel="Loading past winners" style={{ gap: 12 }}>
          <View style={[styles.sk, { height: 150 }]} />
          <View style={{ flexDirection: 'row', gap: 12 }}>{[0, 1].map((i) => <View key={i} style={[styles.sk, { flex: 1, height: tileW + 40 }]} />)}</View>
        </View>
      ) : error ? (
        <View style={styles.error}>
          <Text style={styles.muted}>{error}</Text>
          <Pressable onPress={() => setRetryNonce((n) => n + 1)} style={styles.pill}><Text style={styles.pillText}>Retry</Text></Pressable>
        </View>
      ) : !latest ? (
        <View style={styles.error}>
          <Text style={styles.emptyB}>No {interval.adj} winners yet</Text>
          <Text style={styles.muted}>When this {interval.noun} closes in {jurisdiction}, its #1 lands here.</Text>
        </View>
      ) : (
        <>
          <View style={styles.latest}>
            <Image source={artSource(latest)} blurRadius={40} style={[StyleSheet.absoluteFill, { opacity: 0.4 }]} />
            <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
              <Pressable onPress={() => handleNavigate(latest)}>
                <Image source={artSource(latest)} style={[styles.latestArt, latest.type === 'artist' && { borderRadius: 50 }]} />
              </Pressable>
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <View style={styles.kicker}>
                  <Medal entry={latest} short={interval.short} small />
                  <Text style={styles.kickerText} numberOfLines={1}><Text style={styles.b}>{awardName}</Text> · {latest.periodLabel}</Text>
                </View>
                <Text style={styles.latestTitle} numberOfLines={2} onPress={() => handleNavigate(latest)}>{nameOf(latest)}</Text>
                {latest.type === 'song' && <Text style={styles.latestArtist} numberOfLines={1}>{latest.winner.artist}</Text>}
              </View>
            </View>
            <View style={styles.tags}>
              {latest.quiet ? <View style={styles.tag}><Text style={styles.tagText}>Quiet {interval.noun} · decided on score</Text></View> : (
                <View style={[styles.tag, latest.votesCount > 0 && { backgroundColor: rgba('#d8a93b', 0.3) }]}>{latest.votesCount > 0 && <TrophyIcon />}<Text style={styles.tagText}>{statLine(latest)}</Text></View>
              )}
              {latest.totalPoints > 0 && <View style={styles.tag}><Text style={styles.tagText}>{fmt(latest.totalPoints)} pts</Text></View>}
              {!!latest.genre && <View style={styles.tag}><Text style={styles.tagText}>{latest.genre}</Text></View>}
              {(latest.streak || 0) > 1 && <View style={[styles.tag, { backgroundColor: rgba(t.primary, 0.5) }]}><Text style={styles.tagText}>{streakText(latest.streak || 0)}</Text></View>}
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {latest.type === 'song' && !!latest.winner.fileUrl && (
                <Pressable onPress={() => handlePlay(latest)} style={[styles.play, { backgroundColor: t.primary }]} accessibilityLabel={`Play ${latest.winner.title}`}><PlayIcon size={18} /></Pressable>
              )}
              {!!latest.id && (
                <Pressable onPress={() => openScreen('Award', { awardId: latest.id })} style={styles.pill} accessibilityLabel={`View award card for ${nameOf(latest)}, ${latest.periodLabel}`}>
                  <CardIcon /><Text style={styles.pillText}>Award card</Text>
                </Pressable>
              )}
            </View>
          </View>

          {earlier.length > 0 && (
            <View style={styles.wall} accessibilityLabel={`Earlier ${interval.adj} winners`}>
              {earlier.map((entry) => (
                <View key={entry.id} style={[{ width: tileW }, entry.quiet && { opacity: 0.8 }]}>
                  <View style={styles.rail}><Medal entry={entry} short={interval.short} /></View>
                  <View style={[styles.cover, { width: tileW, height: tileW }, entry.type === 'artist' && { borderRadius: tileW / 2 }]}>
                    <Pressable onPress={() => handleNavigate(entry)} style={StyleSheet.absoluteFill} accessibilityLabel={`${nameOf(entry)}, ${awardName}, ${entry.periodLabel}`}>
                      <Image source={artSource(entry)} style={StyleSheet.absoluteFill} />
                    </Pressable>
                    {entry.type === 'song' && !!entry.winner.fileUrl && (
                      <Pressable onPress={() => handlePlay(entry)} style={[styles.tilePlay, { backgroundColor: rgba(t.primary, 0.9) }]} accessibilityLabel={`Play ${entry.winner.title}`}><PlayIcon size={15} /></Pressable>
                    )}
                    {!!entry.id && (
                      <Pressable onPress={() => openScreen('Award', { awardId: entry.id })} style={styles.tileCard} accessibilityLabel={`View award card for ${nameOf(entry)}, ${entry.periodLabel}`}><CardIcon size={14} /></Pressable>
                    )}
                    {(entry.streak || 0) > 1 && <View style={[styles.ribbon, { backgroundColor: t.primary }]}><Text style={styles.ribbonText}>{streakText(entry.streak || 0)}</Text></View>}
                  </View>
                  <Text style={styles.tileDate}>{shortPeriod(entry.periodLabel)}</Text>
                  <Text style={styles.tileTitle} numberOfLines={1} onPress={() => handleNavigate(entry)}>{nameOf(entry)}</Text>
                  <Text style={styles.tileSub} numberOfLines={1}>{[entry.type === 'song' ? entry.winner.artist : null, entry.quiet ? `Quiet ${interval.noun}` : shortStat(entry)].filter(Boolean).join(' · ')}</Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}

      {!loading && !error && (variant === 'embedded' ? entries.length > 0 : hasMore) && (
        <Pressable onPress={handleLoadMore} style={styles.more}><Text style={styles.pillText}>{variant === 'embedded' ? 'See the full archive' : 'Load more winners'}</Text></Pressable>
      )}
    </View>
  );
};

export default WinnersTimeline;

const styles = StyleSheet.create({
  title: { color: '#fff', fontSize: 28, fontWeight: '800' },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  subtitle: { color: 'rgba(255,255,255,0.65)', fontSize: 14, marginTop: 4, lineHeight: 20 },
  b: { color: '#fff', fontWeight: '800' },
  muted: { color: 'rgba(255,255,255,0.65)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  emptyB: { color: '#fff', fontSize: 16, fontWeight: '800' },
  seg: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  segBtn: { paddingHorizontal: 14, height: 30, borderRadius: 999, justifyContent: 'center' },
  segOn: { backgroundColor: '#fff' },
  segText: { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '700' },
  sk: { borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.07)' },
  error: { alignItems: 'center', gap: 10, paddingVertical: 24 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 42, paddingHorizontal: 16, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.12)' },
  pillText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  latest: { padding: 14, borderRadius: 20, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', gap: 12 },
  latestArt: { width: 100, height: 100, borderRadius: 12 },
  kicker: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kickerText: { flex: 1, color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  latestTitle: { color: '#fff', fontSize: 24, lineHeight: 28, fontFamily: SERIF, fontStyle: 'italic' },
  latestArtist: { color: 'rgba(255,255,255,0.8)', fontSize: 14 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.1)' },
  tagText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  play: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  medal: { paddingHorizontal: 7, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  medalSm: { height: 16, paddingHorizontal: 5, borderRadius: 8 },
  medalText: { color: '#fff', fontSize: 10, fontWeight: '900', letterSpacing: 0.6 },
  wall: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 18 },
  rail: { alignItems: 'center', borderTopWidth: 2, borderTopColor: 'rgba(216,169,59,0.6)', paddingTop: 0, marginBottom: 6 },
  cover: { borderRadius: 14, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)' },
  tilePlay: { position: 'absolute', left: 8, bottom: 8, width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  tileCard: { position: 'absolute', right: 8, bottom: 8, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(7,9,15,0.65)' },
  ribbon: { position: 'absolute', top: 8, left: 8, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  ribbonText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },
  tileDate: { color: 'rgba(255,255,255,0.55)', fontSize: 11.5, marginTop: 8 },
  tileTitle: { color: '#fff', fontSize: 14, fontWeight: '800', marginTop: 1 },
  tileSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 1 },
  more: { marginTop: 16, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
});
