// src/screens/ChartsScreen.tsx — mobile port of web src/chartsPage.jsx (Dec 2026).
//
// CHARTS — one screen for who's ahead now and who won. Replaces Charts,
// Leaderboards, Milestones and the Hall of fame archive.
//
//   Live     /v1/awards/standings — the ranked list, the #1 hero with its lead,
//            Play the chart, Share. Opens on This week.
//   Winners  /v1/awards/past — closed periods only (components/ChartsWinners).
//
// The filters (place, period, Songs/Artists, genre) are shared by both tabs
// and can be set by route params: { tab, type, period, genre, place, date }.
//
// This screen never counts plays — requestPlay / requestPlayCollection hand
// songs to the Player, which does.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Image, Modal, Pressable, RefreshControl, Share, StyleSheet, Text, View } from 'react-native';
import { useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { usePlayer } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { JURISDICTION_IDS, JURISDICTION_NAMES } from '../utils/IdMappings';
import RankMove from '../components/RankMove';
import ChartsWinners, { ChartArt } from '../components/ChartsWinners';
import { PERIODS, periodByKey, fetchStandings, describeBoard, formatCount, playEntry, type Board, type BoardEntry } from '../utils/standings';
import { formatLeft } from '../utils/ballot';
import { clampToCompletedPeriod, type Interval } from '../utils/periodBounds';
import { wordsFor } from '../utils/winners';
import { WEB_ORIGIN } from '../config/links';
import { openScreen } from '../navigation/navigationRef';
import useScrollToTop from '../hooks/useScrollToTop';
import { useUnisTheme, mix, rgba } from '../theme/unisTheme';
import { useBottomBarLift } from '../utils/bottomBar';
import { Eq } from '../components/feed/FeedSections';
import { SERIF } from '../components/ui/kit';

const PAGE_SIZE = 50;
const TABS = [{ key: 'live', label: 'Live' }, { key: 'winners', label: 'Winners' }];
const TYPES = [{ key: 'song', label: 'Songs' }, { key: 'artist', label: 'Artists' }];
const GENRES = [{ key: 'all', label: 'All' }, { key: 'rap', label: 'Rap' }, { key: 'rock', label: 'Rock' }, { key: 'pop', label: 'Pop' }];
const PLACES = [{ key: 'harlem', label: 'Harlem' }, { key: 'uptown-harlem', label: 'Uptown Harlem' }, { key: 'downtown-harlem', label: 'Downtown Harlem' }];
const LIVE_CHIPS: Record<string, string> = { daily: 'Today', weekly: 'This week', monthly: 'This month', quarterly: 'Quarter', midterm: 'Half year', annual: 'Year' };
const WINNER_CHIPS: Record<string, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', midterm: 'Half-year', annual: 'Yearly' };
const pick = (list: { key: string }[], value: any, fallback: string) => (list.some((o) => o.key === value) ? value : fallback);

const PlayGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 16, color = '#fff' }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M8 5.5v13l11-6.5z" fill={color} /></Svg>;
const PauseGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 16, color = '#fff' }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill={color} /></Svg>;
const ShareGlyph = () => <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><Path d="M12 3v12M7 8l5-5 5 5M5 14v5h14v-5" /></Svg>;
const PinGlyph = () => <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round"><Path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><Path d="M12 7.5v3M12 13.5v.01" /></Svg>;

const reasonLine = (e: BoardEntry) => {
  const parts: string[] = [];
  if (e.votes) parts.push(`${formatCount(e.votes)} vote${e.votes === 1 ? '' : 's'}`);
  if (e.plays) parts.push(`${formatCount(e.plays)} play${e.plays === 1 ? '' : 's'}`);
  if (e.likes) parts.push(`${formatCount(e.likes)} like${e.likes === 1 ? '' : 's'}`);
  return parts.join(' · ');
};
const toTrack = (e: BoardEntry) => ({
  type: 'song', id: e.id, songId: e.id, url: e.fileUrl, fileUrl: e.fileUrl, title: e.name, artist: e.artistName, artistId: e.artistId,
  artwork: e.artwork, artworkUrl: e.artwork, source: 'charts',
});

export default function ChartsScreen() {
  const route = useRoute<any>();
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const lift = useBottomBarLift();
  const { user } = useAuth();
  const feedback = useFeedback();
  const { requestPlay, requestPlayCollection, currentMedia, isPlaying, togglePlayPause } = usePlayer();
  const listRef = useScrollToTop('Charts');

  const homeKey = JURISDICTION_NAMES[(user as any)?.jurisdiction?.jurisdictionId];
  const fromParams = () => {
    const p = route.params || {};
    const period = PERIODS.some((x) => x.key === p.period) ? p.period : 'weekly';
    const rawDate = p.date;
    return {
      tab: pick(TABS, p.tab, 'live'),
      type: pick(TYPES, p.type, 'song') as 'song' | 'artist',
      period,
      genre: pick(GENRES, p.genre, 'all'),
      place: pick(PLACES, p.place, pick(PLACES, homeKey, 'harlem')),
      date: rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null as string | null,
    };
  };
  const [f, setF] = useState(fromParams);
  useEffect(() => { if (route.params) setF(fromParams()); }, [route.params]); // eslint-disable-line react-hooks/exhaustive-deps
  const setFilters = useCallback((changes: Partial<typeof f>) => setF((prev) => ({ ...prev, ...changes })), []);
  const { tab, type, period, genre, place } = f;
  const jurisdictionId = JURISDICTION_IDS[place];
  const placeLabel = PLACES.find((p) => p.key === place)?.label || 'Harlem';
  const before = f.date ? clampToCompletedPeriod(f.date, period as Interval) : null;
  const setPeriod = (v: string) => setFilters({ period: v, date: null });
  const [placeMenu, setPlaceMenu] = useState(false);

  // ── Live data ──
  const [board, setBoard] = useState<Board | null>(null);
  const [entries, setEntries] = useState<BoardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const requestRef = useRef(0);
  const live = tab === 'live';

  const loadFirst = useCallback(async ({ quiet = false } = {}) => {
    const id = ++requestRef.current;
    if (!quiet) { setLoading(true); setEntries([]); setBoard(null); }
    setError(null);
    setMoreFailed(false);
    try {
      const b = await fetchStandings({ type, jurisdictionId, genre, period, limit: PAGE_SIZE, offset: 0 });
      if (id !== requestRef.current) return;
      setBoard(b);
      setEntries(b.entries);
    } catch (err: any) {
      if (id !== requestRef.current) return;
      console.error('[Charts] load failed:', err?.message || err);
      setError("The chart didn't load. Check your connection and try again.");
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }, [type, jurisdictionId, genre, period]);
  useEffect(() => { if (live) loadFirst(); }, [live, loadFirst]);

  const hasMore = !!board && entries.length < board.total;
  const loadMore = useCallback(async (force = false) => {
    if (loading || loadingMore || (moreFailed && !force) || !board || entries.length >= board.total) return;
    setMoreFailed(false);
    const id = requestRef.current;
    setLoadingMore(true);
    try {
      const b = await fetchStandings({ type, jurisdictionId, genre, period, limit: PAGE_SIZE, offset: entries.length });
      if (id !== requestRef.current) return;
      if (b.state !== board.state || b.periodStart !== board.periodStart) { loadFirst(); return; }
      setEntries((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...b.entries.filter((e) => !seen.has(e.id))];
      });
      setBoard((prev) => (prev ? { ...prev, total: b.total } : prev));
    } catch (err: any) {
      if (id !== requestRef.current) return;
      console.error('[Charts] next page failed:', err?.message || err);
      setMoreFailed(true);
    } finally {
      if (id === requestRef.current) setLoadingMore(false);
    }
  }, [loading, loadingMore, moreFailed, board, entries.length, type, jurisdictionId, genre, period, loadFirst]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(id); }, []);

  // ── Playing ──
  const playingSongId = (currentMedia as any)?.songId || currentMedia?.id || null;
  const isCurrent = (e: BoardEntry) => (e.type === 'song' ? !!playingSongId && e.id === playingSongId : !!(currentMedia as any)?.artistId && e.id === (currentMedia as any).artistId);
  const handlePlay = async (e: BoardEntry) => {
    if (isCurrent(e)) { togglePlayPause?.(); return; }
    const ok = await playEntry(e, requestPlay as any, 'charts');
    if (!ok) feedback.error(`${e.name} has nothing to play right now.`);
  };
  const scored = entries.filter((e) => e.points > 0);
  const playable = scored.filter((e) => e.type === 'song' && e.fileUrl);
  const playChart = () => { if (playable.length) requestPlayCollection({ tracks: playable.map(toTrack) as any, title: `${placeLabel} chart` }); };
  const shareChart = async () => {
    const qs = [tab !== 'live' ? `tab=${tab}` : '', `type=${type}`, `period=${period}`, `genre=${genre}`, `place=${place}`].filter(Boolean).join('&');
    const url = `${WEB_ORIGIN}/charts?${qs}`;
    try { await Share.share({ message: `${placeLabel} charts on Unis: ${url}`, url }); } catch { feedback.error("Couldn't open sharing. Try again."); }
  };
  const openEntry = (e: BoardEntry) => openScreen(e.type === 'artist' ? 'Artist' : 'Song', e.type === 'artist' ? { artistId: e.id } : { songId: e.id });
  const openArtist = (e: BoardEntry) => { if (e.artistId) openScreen('Artist', { artistId: e.artistId }); };

  // ── Derived ──
  const shownPeriod = periodByKey(board?.periodKey || period);
  const words = wordsFor(board?.periodKey || period);
  const awardName = `${type === 'artist' ? 'Artist' : 'Song'} of the ${words.name}`;
  const periodPhrase = board?.state === 'LIVE' || !board ? shownPeriod.current : shownPeriod.previous.toLowerCase();
  const noun = type === 'artist' ? 'artist' : 'song';
  const lead = entries[0] && entries[0].points > 0 ? entries[0] : null;
  const runnerUp = entries[1] || null;
  const rows = lead ? entries.slice(1) : entries;
  const firstUnscored = rows.findIndex((e) => e.points === 0);
  let leadLine: string | null = null;
  if (lead) {
    if (!runnerUp || runnerUp.points === 0) leadLine = 'nobody else has scored';
    else if (runnerUp.points === lead.points) leadLine = 'tied, ahead on the tiebreak';
    else leadLine = `leads by ${formatCount(lead.points - runnerUp.points)}`;
  }
  const leadBadge = board?.state === 'PREVIOUS_FINAL' ? `#1 ${shownPeriod.previous.toLowerCase()}` : board?.state === 'PREVIOUS_CLOSING' ? '#1, still counting' : `#1 ${shownPeriod.current}`;
  const awayFromHome = !!homeKey && homeKey !== place && place !== 'harlem';
  const homeLabel = PLACES.find((p) => p.key === homeKey)?.label || '';
  let status: { tone: string; text: string; detail?: string | null; sentence?: string } | null = null;
  if (board) {
    if (board.state === 'LIVE') {
      const left = board.closesAt ? new Date(board.closesAt).getTime() - now : NaN;
      status = { tone: 'live', text: awardName, detail: Number.isFinite(left) && left > 0 ? formatLeft(left) : null };
    } else {
      const d = describeBoard(board);
      status = { tone: d.tone, text: d.title, sentence: d.detail };
    }
  }
  const periodChips = PERIODS.map((p) => ({ key: p.key, label: (live ? LIVE_CHIPS : WINNER_CHIPS)[p.key] }));
  const accent = mix(t.primary, '#ffffff', 0.45);

  const chips = (options: { key: string; label: string }[], value: string, onChange: (k: string) => void, label: string, scroll = false) => {
    const inner = options.map((o) => (
      <Pressable key={o.key} onPress={() => onChange(o.key)} style={[styles.chip, o.key === value && { backgroundColor: '#fff', borderColor: '#fff' }]} accessibilityRole="button" accessibilityState={{ selected: o.key === value }}>
        <Text style={[styles.chipText, o.key === value && { color: '#07090f' }]}>{o.label}</Text>
      </Pressable>
    ));
    return scroll ? (
      <FlatList horizontal data={options} keyExtractor={(o) => o.key} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }} renderItem={({ index }) => inner[index]} accessibilityLabel={label} />
    ) : <View style={styles.chipRow} accessibilityLabel={label}>{inner}</View>;
  };

  const header = (
    <View style={{ paddingTop: insets.top + 12 }}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Charts</Text>
          <Pressable onPress={() => setPlaceMenu(true)} accessibilityRole="button" accessibilityLabel={`Neighborhood: ${placeLabel}. Change`}>
            <Text style={styles.place}>in {placeLabel} ▾</Text>
          </Pressable>
        </View>
        <View style={styles.tabs} accessibilityRole="tablist">
          {TABS.map((x) => (
            <Pressable key={x.key} onPress={() => setFilters({ tab: x.key })} style={[styles.tab, tab === x.key && { backgroundColor: '#fff' }]} accessibilityRole="tab" accessibilityState={{ selected: tab === x.key }}>
              {x.key === 'live' && <View style={[styles.liveDot, tab === x.key && { backgroundColor: '#e5484d' }]} />}
              <Text style={[styles.tabText, tab === x.key && { color: '#07090f' }]}>{x.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={{ marginTop: 14, gap: 10 }}>
        {chips(periodChips, period, setPeriod, 'Period', true)}
        <View style={[styles.filterRow, { paddingHorizontal: 16 }]}>
          <View style={styles.seg}>
            {TYPES.map((x) => (
              <Pressable key={x.key} onPress={() => setFilters({ type: x.key as any })} style={[styles.segBtn, type === x.key && styles.segOn]} accessibilityState={{ selected: type === x.key }}>
                <Text style={[styles.segText, type === x.key && { color: '#07090f' }]}>{x.label}</Text>
              </Pressable>
            ))}
          </View>
          {chips(GENRES, genre, (v) => setFilters({ genre: v }), 'Genre')}
        </View>
      </View>

      {live && (
        <View style={{ paddingHorizontal: 16, marginTop: 16, gap: 12 }}>
          {status && (
            <View style={styles.statusRow}>
              <View style={[styles.statusDot, status.tone === 'live' ? { backgroundColor: '#3ddc84' } : { backgroundColor: 'rgba(255,255,255,0.45)' }]} />
              <Text style={styles.statusText}>
                {status.text}{status.detail ? <> · closes in <Text style={styles.b}>{status.detail}</Text></> : null}
                {status.sentence ? <Text style={styles.muted}> {status.sentence}</Text> : null}
              </Text>
              {board?.state === 'LIVE' && !awayFromHome && (
                <Pressable onPress={() => openScreen('Vote', { type, genre: genre === 'all' ? undefined : genre, period, place })} style={[styles.voteLink, { borderColor: accent }]}><Text style={styles.voteLinkText}>Vote</Text></Pressable>
              )}
            </View>
          )}
          {awayFromHome && (
            <View style={styles.away}>
              <View style={[styles.awayIcon, { backgroundColor: rgba(t.primary, 0.4) }]}><PinGlyph /></View>
              <Text style={styles.awayText}>You vote in {homeLabel}. You can play and like here, but votes only count at home.</Text>
              <Pressable onPress={() => setFilters({ place: homeKey })} style={styles.btn}><Text style={styles.btnText}>Back to {homeLabel}</Text></Pressable>
            </View>
          )}
          {loading ? (
            <View accessibilityLabel="Loading the chart" style={{ gap: 10 }}>
              <View style={[styles.sk, { height: 190 }]} />
              {Array.from({ length: 6 }).map((_, i) => <View key={i} style={[styles.sk, { height: 60, opacity: 1 - i * 0.14 }]} />)}
            </View>
          ) : error ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>{error}</Text>
              <Pressable onPress={() => loadFirst()} style={styles.btn}><Text style={styles.btnText}>Try again</Text></Pressable>
            </View>
          ) : entries.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>Nothing ranked yet {periodPhrase}</Text>
              <Text style={styles.emptyText}>The first vote, play or like puts a {noun} on the chart.</Text>
              {!awayFromHome && <Pressable onPress={() => openScreen('Vote')} style={[styles.btn, { backgroundColor: t.primary }]}><Text style={styles.btnText}>Cast the first vote</Text></Pressable>}
              <Pressable onPress={() => setFilters({ tab: 'winners' })} style={styles.btn}><Text style={styles.btnText}>See past winners</Text></Pressable>
            </View>
          ) : (
            <>
              {lead && (
                <View style={styles.hero} accessibilityLabel={`Number one: ${lead.name}`}>
                  {!!lead.artwork && <Image source={{ uri: lead.artwork }} blurRadius={40} style={[StyleSheet.absoluteFill, { opacity: 0.5 }]} />}
                  <View style={styles.heroTop}>
                    <Pressable onPress={() => openEntry(lead)} accessibilityLabel={`Open ${lead.name}`}>
                      <ChartArt src={lead.artwork} label={lead.name} size={104} round={lead.type === 'artist'} radius={12} />
                    </Pressable>
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <View style={[styles.badge, { backgroundColor: rgba(t.primary, 0.55) }]}><Text style={styles.badgeText}>{leadBadge}</Text></View>
                      <Text style={styles.heroName} numberOfLines={2} onPress={() => openEntry(lead)}>{lead.name}</Text>
                      {lead.type === 'song' && !!lead.artistName && <Text style={styles.heroArtist} numberOfLines={1} onPress={() => openArtist(lead)}>{lead.artistName}</Text>}
                      {!!reasonLine(lead) && <Text style={styles.heroWhy} numberOfLines={1}>{reasonLine(lead)}</Text>}
                    </View>
                  </View>
                  <View style={styles.heroFoot}>
                    <Text style={styles.heroPts}><Text style={styles.heroPtsB}>{formatCount(lead.points)}</Text> pts{leadLine ? <> · <Text style={{ color: accent }}>{leadLine}</Text></> : null}</Text>
                    <Pressable onPress={() => handlePlay(lead)} style={[styles.heroPlay, { backgroundColor: isCurrent(lead) ? t.primary : '#fff' }]} accessibilityLabel={isCurrent(lead) && isPlaying ? `Pause ${lead.name}` : `Play ${lead.name}`}>
                      {isCurrent(lead) && isPlaying ? <PauseGlyph size={18} /> : <PlayGlyph size={18} color={isCurrent(lead) ? '#fff' : '#07090f'} />}
                    </Pressable>
                  </View>
                </View>
              )}
              {lead && (
                <View style={styles.actions}>
                  {type === 'song' && playable.length > 0 && (
                    <Pressable onPress={playChart} style={[styles.btn, { flex: 1, flexDirection: 'row', gap: 8, backgroundColor: t.primary }]}><PlayGlyph /><Text style={styles.btnText}>Play the chart</Text></Pressable>
                  )}
                  <Pressable onPress={shareChart} style={styles.iconBtn} accessibilityLabel="Share this chart"><ShareGlyph /></Pressable>
                </View>
              )}
              {!lead && <Text style={styles.muted}>Nothing has scored {periodPhrase} yet. Everyone below is listed by all-time points.</Text>}
            </>
          )}
        </View>
      )}

      {!live && (
        <View style={{ paddingHorizontal: 16, marginTop: 16 }}>
          <ChartsWinners type={type} period={period} genre={genre} jurisdictionId={jurisdictionId} placeLabel={placeLabel} before={before} onPickDate={(d) => setFilters({ date: d || null })} />
        </View>
      )}
    </View>
  );

  const showRows = live && !loading && !error && entries.length > 0;

  const renderRow = ({ item: e, index: i }: { item: BoardEntry; index: number }) => {
    const unscored = e.points === 0;
    const current = isCurrent(e);
    return (
      <View style={{ paddingHorizontal: 16 }}>
        {lead && i === firstUnscored && <Text style={styles.divider}>No points {periodPhrase} yet</Text>}
        <View style={[styles.row, unscored && { opacity: 0.6 }, current && { borderColor: accent, backgroundColor: rgba(t.primary, 0.14) }]}>
          <View style={styles.rank}>
            <Text style={styles.rankNum}>{unscored ? '–' : e.rank}</Text>
            {!unscored && <RankMove movement={e.movement} isNew={e.isNew} />}
          </View>
          <Pressable onPress={() => handlePlay(e)} accessibilityLabel={current && isPlaying ? `Pause ${e.name}` : `Play ${e.name}`}>
            <ChartArt src={e.artwork} label={e.name} size={48} round={e.type === 'artist'} />
            <View style={styles.artOver}>{current && isPlaying ? <PauseGlyph size={12} /> : <PlayGlyph size={12} />}</View>
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.name} numberOfLines={1} onPress={() => openEntry(e)}>{e.name}</Text>
              {e.winner && <View style={styles.won}><Text style={styles.wonText}>Won</Text></View>}
            </View>
            {e.type === 'song' && !!e.artistName && <Text style={styles.artist} numberOfLines={1} onPress={() => openArtist(e)}>{e.artistName}</Text>}
            {!unscored && !!reasonLine(e) && <Text style={styles.why} numberOfLines={1}>{reasonLine(e)}</Text>}
          </View>
          <View style={styles.pointsCol}>
            {current && isPlaying && <Eq on />}
            <Text style={styles.points}>{unscored ? '' : formatCount(e.points)}</Text>
          </View>
        </View>
      </View>
    );
  };

  const footer = showRows ? (
    <View style={{ paddingHorizontal: 16, marginTop: 12, gap: 12 }}>
      {hasMore && (
        <Pressable onPress={() => loadMore(true)} disabled={loadingMore} style={styles.btn}>
          <Text style={styles.btnText}>{loadingMore ? 'Loading…' : moreFailed ? 'Try loading more again' : 'Load more'}</Text>
        </Pressable>
      )}
      <Text style={styles.footNote}>
        Showing {formatCount(entries.length)} of {formatCount(board?.total || entries.length)} {noun}{(board?.total || entries.length) === 1 ? '' : 's'}. Ranked by points: votes count most, then plays, then likes.{' '}
        <Text style={styles.link} onPress={() => openScreen('Help', { section: 'awards' })}>How charts work</Text>
      </Text>
    </View>
  ) : null;

  return (
    <View style={styles.root}>
      <FlatList
        ref={listRef as any}
        data={showRows ? rows : []}
        keyExtractor={(e) => e.id}
        renderItem={renderRow}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ItemSeparatorComponent={() => <View style={{ height: 6 }} />}
        contentContainerStyle={{ paddingBottom: lift + 120 }}
        onEndReached={() => { if (live) loadMore(); }}
        onEndReachedThreshold={0.6}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor="#fff" onRefresh={async () => { setRefreshing(true); if (live) await loadFirst({ quiet: true }); else setF((x) => ({ ...x })); setRefreshing(false); }} />}
      />
      <Modal visible={placeMenu} transparent animationType="fade" onRequestClose={() => setPlaceMenu(false)}>
        <Pressable style={styles.menuOverlay} onPress={() => setPlaceMenu(false)}>
          <View style={[styles.menu, { marginTop: insets.top + 70 }]}>
            {PLACES.map((p) => (
              <Pressable key={p.key} onPress={() => { setFilters({ place: p.key }); setPlaceMenu(false); }} style={[styles.menuItem, p.key === place && { backgroundColor: rgba(t.primary, 0.3) }]} accessibilityState={{ selected: p.key === place }}>
                <Text style={styles.menuText}>{p.label}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  b: { color: '#fff', fontWeight: '800' },
  muted: { color: 'rgba(255,255,255,0.65)', fontSize: 13.5, lineHeight: 19 },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, paddingHorizontal: 16 },
  title: { color: '#fff', fontSize: 34, fontWeight: '800', letterSpacing: -0.8 },
  place: { color: 'rgba(255,255,255,0.85)', fontSize: 18, fontFamily: SERIF, fontStyle: 'italic', textDecorationLine: 'underline' },
  tabs: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34, borderRadius: 999 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.5)' },
  tabText: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, fontWeight: '800' },
  chip: { paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.04)' },
  chipText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  seg: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  segBtn: { paddingHorizontal: 14, height: 30, borderRadius: 999, justifyContent: 'center' },
  segOn: { backgroundColor: '#fff' },
  segText: { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '700' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { flex: 1, color: '#fff', fontSize: 13.5 },
  voteLink: { height: 32, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, justifyContent: 'center' },
  voteLinkText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  away: { padding: 14, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', gap: 10 },
  awayIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  awayText: { color: 'rgba(255,255,255,0.85)', fontSize: 14, lineHeight: 20 },
  sk: { borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.07)' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 30 },
  emptyTitle: { color: '#fff', fontSize: 18, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: 'rgba(255,255,255,0.65)', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  btn: { height: 46, paddingHorizontal: 18, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  btnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  iconBtn: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  link: { color: '#fff', fontWeight: '700', textDecorationLine: 'underline' },
  hero: { padding: 16, borderRadius: 22, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', gap: 14 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  badgeText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  heroName: { color: '#fff', fontSize: 28, lineHeight: 32, fontFamily: SERIF, fontStyle: 'italic' },
  heroArtist: { color: 'rgba(255,255,255,0.85)', fontSize: 14.5 },
  heroWhy: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5 },
  heroFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroPts: { color: 'rgba(255,255,255,0.75)', fontSize: 14, flex: 1 },
  heroPtsB: { color: '#fff', fontSize: 22, fontWeight: '800' },
  heroPlay: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: 10 },
  divider: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8, textAlign: 'center', marginVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 14, borderWidth: 1, borderColor: 'transparent', backgroundColor: 'rgba(255,255,255,0.03)' },
  rank: { width: 30, alignItems: 'center' },
  rankNum: { color: '#fff', fontSize: 17, fontFamily: SERIF, fontStyle: 'italic' },
  artOver: { position: 'absolute', right: -4, bottom: -4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(7,9,15,0.8)', alignItems: 'center', justifyContent: 'center' },
  name: { flexShrink: 1, color: '#fff', fontSize: 14.5, fontWeight: '800' },
  won: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: 'rgba(245,196,81,0.25)' },
  wonText: { color: '#f5c451', fontSize: 10.5, fontWeight: '800' },
  artist: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, marginTop: 1 },
  why: { color: 'rgba(255,255,255,0.5)', fontSize: 11.5, marginTop: 1 },
  pointsCol: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  points: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  footNote: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, lineHeight: 18 },
  menuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 16 },
  menu: { borderRadius: 16, backgroundColor: '#141826', padding: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  menuItem: { paddingHorizontal: 14, height: 50, borderRadius: 12, justifyContent: 'center' },
  menuText: { color: '#fff', fontSize: 15.5, fontWeight: '700' },
});
