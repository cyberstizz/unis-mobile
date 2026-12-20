// src/components/feed/FeedSections.tsx — mobile port of web src/feedSections.jsx
// (Dec 16 2026, Master Craftsmanship pass).
//
//   • Every section is a card tinted from its #1 item's cover (the same
//     colours as the song screen and the player).
//   • One tap rule: a cover or title opens the item, ▶ plays it, ⋮ (or a
//     long-press) opens the song menu.
//   • The song that's playing is marked in every list (equalizer + title).
//   • Loading draws the final layout in grey; an empty section hides itself;
//     nothing ever shows demo content.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import { Heart, Plus } from 'lucide-react-native';
import useArtworkPalette from '../../hooks/useArtworkPalette';
import { useUnisTheme, mix } from '../../theme/unisTheme';
import { formatCount } from '../../utils/standings';
import { buildUrl } from '../../utils/buildUrl';
import { nameOf } from '../../utils/displayName';
import { tierForInterval } from '../../utils/foil';
import { KebabIcon, hasSongMenu, songMenuLongPress } from '../SongMenu';
import PaintFight from '../PaintFight';
import FoilCard from '../FoilCard';
import { Art, SERIF } from '../ui/kit';

type Fn = (...a: any[]) => void;

/** A standings entry as a song the song menu understands. */
export const entrySong = (e: any) => ({
  id: e.id, songId: e.id, type: 'song', title: e.name, artist: e.artistName, artistId: e.artistId,
  artwork: e.artwork, artworkUrl: e.artwork, url: e.fileUrl || null, fileUrl: e.fileUrl || null,
});

function useNow(ms = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

/** Time left in today's race: the board's closing time, else local midnight. */
function raceClock(closesAt: string | null | undefined, now: number) {
  let end = closesAt ? new Date(closesAt).getTime() : NaN;
  if (!Number.isFinite(end) || end <= now - 60000) {
    const d = new Date(now);
    d.setHours(24, 0, 0, 0);
    end = d.getTime();
  }
  const ms = Math.max(0, end - now);
  return { hours: Math.floor(ms / 3600000), minutes: Math.floor((ms % 3600000) / 60000) };
}

/** awardDate is the last day of the winning week. */
const weekRange = (ymd?: string) => {
  if (!ymd) return '';
  const end = new Date(`${ymd}T12:00:00`);
  if (Number.isNaN(end.getTime())) return '';
  const start = new Date(end);
  start.setDate(start.getDate() - 6);
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return start.getMonth() === end.getMonth() ? `${fmt(start)} – ${end.getDate()}` : `${fmt(start)} – ${fmt(end)}`;
};
const dayStart = (d: any) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
const daysAgo = (iso?: string | null) => (iso ? Math.round((dayStart(Date.now()) - dayStart(iso)) / 86400000) : null);
const weekday = (d: any) => new Date(d).toLocaleDateString('en-US', { weekday: 'short' });
const outLabel = (iso?: string | null) => {
  const n = daysAgo(iso);
  if (n === null) return 'New';
  if (n <= 0) return 'Out today';
  if (n < 7) return `Out ${weekday(iso)}`;
  return `Out ${new Date(iso as string).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
};
const shortAgo = (iso?: string | null) => {
  if (!iso) return '';
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return min < 1 ? 'now' : `${min}m`;
  if (min < 1440) return `${Math.floor(min / 60)}h`;
  return `${Math.floor(min / 1440)}d`;
};
const mmss = (d?: number | null) => {
  if (!d) return '';
  const sec = d > 10000 ? Math.round(d / 1000) : Math.round(d);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

// ─── Icons ───
const PlayG: React.FC<{ size?: number; color?: string }> = ({ size = 14, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M7 4l13 8-13 8z" fill={color} /></Svg>
);
const PauseG: React.FC<{ size?: number; color?: string }> = ({ size = 14, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M6 4h4v16H6zM14 4h4v16h-4z" fill={color} /></Svg>
);
const Caret: React.FC<{ color?: string }> = ({ color = '#fff' }) => (
  <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><Path d="M7 10l5 5 5-5" /></Svg>
);
const Crown: React.FC<{ size?: number; color?: string }> = ({ size = 14, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M3 7l4 4 5-7 5 7 4-4-2 12H5L3 7z" fill={color} /></Svg>
);
const Check: React.FC<{ size?: number; color?: string }> = ({ size = 28, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><Path d="M20 6L9 17l-5-5" /></Svg>
);

/** The playing song's mark: three bars that move while it plays. */
export const Eq: React.FC<{ on: boolean; color?: string }> = ({ on, color }) => {
  const t = useUnisTheme();
  const c = color || mix(t.primary, '#ffffff', 0.45);
  const bars = useRef([new Animated.Value(0.45), new Animated.Value(0.85), new Animated.Value(0.6)]).current;
  useEffect(() => {
    if (!on) { bars.forEach((b, i) => b.setValue([0.45, 0.85, 0.6][i])); return undefined; }
    const loops = bars.map((b, i) => Animated.loop(Animated.sequence([
      Animated.timing(b, { toValue: 1, duration: 450, delay: i * 150, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(b, { toValue: 0.25, duration: 450, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ])));
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [on, bars]);
  return (
    <View style={styles.eq}>
      {bars.map((b, i) => <Animated.View key={i} style={[styles.eqBar, { backgroundColor: c, transform: [{ translateY: 6 }, { scaleY: b }, { translateY: -6 }] }]} />)}
    </View>
  );
};

/** ▶ for any song; on the song that's already playing it pauses and resumes. */
const PlayBtn: React.FC<{ title: string; isNow?: boolean; playing?: boolean; onPress: () => void; size?: number; solid?: boolean; busy?: boolean; style?: any }> = ({ title, isNow, playing, onPress, size = 36, solid = true, busy, style }) => {
  const t = useUnisTheme();
  const pausing = !!isNow && !!playing;
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={pausing ? `Pause ${title}` : `Play ${title}`}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: solid ? t.primary : 'rgba(255,255,255,0.12)', opacity: busy ? 0.5 : 1 }, pressed && { transform: [{ scale: 0.94 }] }, style]}
    >
      {pausing ? <PauseG size={Math.round(size * 0.4)} /> : <PlayG size={Math.round(size * 0.4)} />}
    </Pressable>
  );
};

const MenuBtn: React.FC<{ song: any; title: string; onSongMenu: Fn }> = ({ song, title, onSongMenu }) => (
  <Pressable onPress={() => onSongMenu(song)} hitSlop={10} style={styles.menuBtn} accessibilityLabel={`More options for ${title}`}>
    <KebabIcon color="rgba(255,255,255,0.72)" size={17} />
  </Pressable>
);

/** A section card wearing its lead cover's colours. */
export const TintCard: React.FC<{ art?: string | null; children: React.ReactNode; style?: any; label?: string }> = ({ art, children, style, label }) => {
  const palette = useArtworkPalette(art || null);
  return (
    <View style={[styles.card, palette.ready && { borderColor: mix('#ffffff', '#000000', 0.86) }, style]} accessibilityLabel={label}>
      {palette.ready && (
        <LinearGradient colors={[palette.rest1, palette.rest2, 'rgba(12,16,24,0)']} locations={[0, 0.45, 0.85]} start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 20, opacity: 0.9 }]} />
      )}
      {children}
    </View>
  );
};

const Head: React.FC<{ title: React.ReactNode; sub?: string | null; action?: React.ReactNode; quiet?: boolean }> = ({ title, sub, action, quiet }) => (
  <View style={{ marginBottom: 12 }}>
    <View style={styles.headRow}>
      <Text style={[styles.headTitle, quiet && { fontSize: 19 }]} accessibilityRole="header">{title}</Text>
      {action}
    </View>
    {!!sub && <Text style={styles.headSub}>{sub}</Text>}
  </View>
);

const SmallBtn: React.FC<{ label: string; onPress: () => void; icon?: React.ReactNode; solid?: boolean }> = ({ label, onPress, icon, solid }) => {
  const t = useUnisTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.smallBtn, solid && { backgroundColor: t.primary }, pressed && { transform: [{ scale: 0.97 }] }]} accessibilityRole="button">
      {icon}<Text style={styles.smallBtnText}>{label}</Text>
    </Pressable>
  );
};
const LinkBtn: React.FC<{ label: string; onPress: () => void }> = ({ label, onPress }) => (
  <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button"><Text style={styles.link}>{label}</Text></Pressable>
);

// ─── Skeletons ───
const Sk: React.FC<{ style: any }> = ({ style }) => <View style={[styles.sk, style]} />;
const RowsSkeleton: React.FC<{ n?: number }> = ({ n = 5 }) => (
  <View style={{ gap: 10 }}>
    {Array.from({ length: n }, (_, i) => (
      <View key={i} style={styles.rowSk}>
        <Sk style={{ width: 18, height: 14 }} />
        <Sk style={{ width: 48, height: 48, borderRadius: 8 }} />
        <View style={{ flex: 1, gap: 6 }}><Sk style={{ height: 12, width: '70%' }} /><Sk style={{ height: 10, width: '40%' }} /></View>
      </View>
    ))}
  </View>
);
const RaceSkeleton = () => (
  <View style={{ gap: 14 }}>
    <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
      <Sk style={{ width: 96, height: 96, borderRadius: 12 }} />
      <View style={{ flex: 1, gap: 8 }}><Sk style={{ height: 10, width: '40%' }} /><Sk style={{ height: 18, width: '80%' }} /><Sk style={{ height: 10, width: '60%' }} /></View>
    </View>
    <RowsSkeleton n={2} />
  </View>
);

export const FeedSkeleton = () => (
  <View style={styles.stack} accessibilityLabel="Loading the feed">
    <View style={styles.card}><RaceSkeleton /></View>
    <View style={styles.card}><Sk style={{ height: 20, width: '50%', marginBottom: 14 }} /><RowsSkeleton n={5} /></View>
    <View style={styles.card}>
      <Sk style={{ height: 20, width: '40%', marginBottom: 14 }} />
      <View style={{ flexDirection: 'row', gap: 12 }}>{Array.from({ length: 3 }, (_, i) => <Sk key={i} style={{ width: 132, height: 180, borderRadius: 16 }} />)}</View>
    </View>
  </View>
);

// ═══ HEADLINE + TABS ═══
export const FeedHeadline: React.FC<{ mode: 'place' | 'following'; placeName: string; places: { id: string; name: string }[]; placeId: string; onPlaceChange: (id: string) => void; children?: React.ReactNode }> = ({ mode, placeName, places, placeId, onPlaceChange, children }) => {
  const t = useUnisTheme();
  const [open, setOpen] = useState(false);
  const hour = new Date().getHours();
  const when = hour >= 17 || hour < 4 ? 'Tonight' : 'Today';
  const accent = mix(t.primary, '#ffffff', 0.45);
  return (
    <View style={styles.top}>
      {mode === 'following' ? (
        <Text style={styles.title} accessibilityRole="header">From artists <Text style={[styles.titleEm, { color: accent }]}>you follow</Text></Text>
      ) : (
        <View style={styles.titleRow}>
          <Text style={styles.title} accessibilityRole="header">{when} in </Text>
          <Pressable onPress={() => setOpen(true)} style={styles.place} accessibilityRole="button" accessibilityLabel={`Neighborhood: ${placeName}. Change`}>
            <Text style={[styles.title, styles.titleEm, { color: accent }]}>{placeName}</Text>
            <View style={styles.caret}><Caret /></View>
          </Pressable>
        </View>
      )}
      {children}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <Pressable style={styles.pickBackdrop} onPress={() => setOpen(false)}>
          <View style={styles.pickCard}>
            <Text style={styles.pickTitle}>Neighborhood</Text>
            {places.map((p) => (
              <Pressable key={p.id} onPress={() => { setOpen(false); onPlaceChange(p.id); }} style={styles.pickRow} accessibilityRole="radio" accessibilityState={{ checked: p.id === placeId }}>
                <Text style={[styles.pickName, p.id === placeId && { color: accent }]}>{p.name}</Text>
                {p.id === placeId && <Check size={18} color={accent} />}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
};

export const FeedTabs: React.FC<{ tab: 'place' | 'following'; onTab: (t: 'place' | 'following') => void; placeName: string; newCount: number }> = ({ tab, onTab, placeName, newCount }) => {
  const t = useUnisTheme();
  const btn = (key: 'place' | 'following', label: string) => (
    <Pressable key={key} onPress={() => onTab(key)} style={[styles.tab, tab === key && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}>
      <Text style={[styles.tabText, tab === key && styles.tabTextOn]} numberOfLines={1}>{label}</Text>
      {key === 'following' && newCount > 0 && (
        <View style={[styles.tabCount, { backgroundColor: t.primary }]}><Text style={styles.tabCountText}>{newCount > 9 ? '9+' : newCount}</Text></View>
      )}
    </Pressable>
  );
  return <View style={styles.tabs} accessibilityRole="tablist">{btn('place', placeName)}{btn('following', 'Following')}</View>;
};

const KindChips: React.FC<{ value: 'song' | 'artist'; onChange: (v: 'song' | 'artist') => void }> = ({ value, onChange }) => (
  <View style={styles.chips}>
    {(['song', 'artist'] as const).map((k) => (
      <Pressable key={k} onPress={() => onChange(k)} style={[styles.chip, value === k && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: value === k }}>
        <Text style={[styles.chipText, value === k && styles.chipTextOn]}>{k === 'song' ? 'Songs' : 'Artists'}</Text>
      </Pressable>
    ))}
  </View>
);

// ─── One list row (Moving today, the chart) ───
const ListRow: React.FC<{
  rank: number | string; title: string; sub?: string | null; art?: string | null; round?: boolean; featured?: boolean;
  isNow?: boolean; playing?: boolean; trailing?: React.ReactNode; onOpen: () => void; onPlay: () => void;
  menuSong?: any; onSongMenu?: Fn | null;
}> = ({ rank, title, sub, art, round, featured, isNow, playing, trailing, onOpen, onPlay, menuSong, onSongMenu }) => {
  const t = useUnisTheme();
  const canMenu = !!onSongMenu && hasSongMenu(menuSong);
  return (
    <Pressable onPress={onOpen} {...(canMenu ? songMenuLongPress(menuSong, onSongMenu!) : {})} style={({ pressed }) => [styles.row, featured && styles.rowLead, pressed && { backgroundColor: 'rgba(255,255,255,0.05)' }]}>
      <View style={styles.rowNum}>{isNow ? <Eq on={!!playing} /> : <Text style={styles.rowNumText}>{rank}</Text>}</View>
      <Art uri={art} style={[featured ? styles.rowArtLead : styles.rowArt, round && { borderRadius: 40 }]} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.rowTitle, isNow && { color: mix(t.primary, '#ffffff', 0.45) }]} numberOfLines={1}>{title}</Text>
        {!!sub && <Text style={styles.rowSub} numberOfLines={1}>{sub}</Text>}
      </View>
      {trailing}
      <PlayBtn title={title} isNow={isNow} playing={playing} onPress={onPlay} size={34} solid={false} />
      {canMenu && <MenuBtn song={menuSong} title={title} onSongMenu={onSongMenu!} />}
    </Pressable>
  );
};

// ═══ TODAY'S RACE ═══
//   0 scored → the call to vote   1 → that one alone   2 → the paint fight   3+ → #1 large, then #2 and #3
const RaceEntry: React.FC<any> = ({ entry, rank, lead, meter = true, isArtist, live, total, leadPoints, sub, isNow, playing, onOpen, onPlay, onSongMenu }) => {
  const t = useUnisTheme();
  const palette = useArtworkPalette(entry.artwork || null);
  const share = total ? Math.round((entry.points / total) * 100) : 0;
  const width = Math.max(4, (entry.points / (leadPoints || 1)) * 100);
  const barColor = palette.ready ? palette.glow : mix(t.primary, '#ffffff', 0.3);
  const open = () => onOpen(entry);
  const long = isArtist ? {} : songMenuLongPress(entrySong(entry), onSongMenu);
  const bar = <View style={styles.bar}><View style={[styles.barFill, { width: `${width}%`, backgroundColor: barColor }]} /></View>;
  if (lead) {
    return (
      <View style={styles.lead}>
        <Pressable onPress={open} {...long}><Art uri={entry.artwork} style={[styles.leadArt, isArtist && { borderRadius: 48 }]} /></Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.kickerRow}>
            {isNow && <Eq on={!!playing} />}
            <Text style={styles.kicker}>{live ? 'Leading today' : 'Yesterday’s #1'}</Text>
          </View>
          <Text style={styles.leadName} numberOfLines={2} onPress={open}>{entry.name}</Text>
          {!!sub && <Text style={styles.leadSub} numberOfLines={1}>{sub}</Text>}
          {meter && <View style={styles.meter}><Text style={styles.share}>{share}%</Text>{bar}</View>}
        </View>
        <PlayBtn title={entry.name} isNow={isNow} playing={playing} onPress={() => onPlay(entry)} size={44} />
      </View>
    );
  }
  return (
    <View style={styles.raceRow}>
      <View style={styles.rowNum}>{isNow ? <Eq on={!!playing} /> : <Text style={styles.rowNumText}>{rank}</Text>}</View>
      <Pressable onPress={open} {...long}><Art uri={entry.artwork} style={[styles.rowArt, isArtist && { borderRadius: 24 }]} /></Pressable>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <View style={styles.raceLine}>
          <Text style={styles.raceName} numberOfLines={1} onPress={open}>{entry.name}</Text>
          <Text style={styles.share}>{share}%</Text>
        </View>
        {!!sub && <Text style={styles.rowSub} numberOfLines={1}>{sub}</Text>}
        {bar}
      </View>
      <PlayBtn title={entry.name} isNow={isNow} playing={playing} onPress={() => onPlay(entry)} size={34} solid={false} />
    </View>
  );
};

export const RaceCard: React.FC<any> = ({
  placeName, category, onCategory, board, votedSong, votedArtist, myVote, isGuest, score,
  onVote, onOpenEntry, onPlay, onStandings, nowId, isPlaying, onSongMenu,
}) => {
  const t = useUnisTheme();
  const now = useNow();
  const isArtist = category === 'artist';
  const scored = (board?.entries || []).filter((e: any) => e.points > 0).slice()
    .sort((x: any, y: any) => (x.rank || 0) - (y.rank || 0) || y.points - x.points);
  const live = (board?.state || 'LIVE') === 'LIVE';
  const clock = raceClock(live ? board?.closesAt : null, now);
  const total = scored.reduce((sum: number, e: any) => sum + e.points, 0);
  const top = scored.slice(0, 3);
  const leadPoints = top[0]?.points || 1;
  const votedHere = isArtist ? votedArtist : votedSong;
  const votesLeft = 2 - (votedSong ? 1 : 0) - (votedArtist ? 1 : 0);
  const sub = (e: any) => (isArtist
    ? (e.votes > 0 ? `${formatCount(e.votes)} vote${e.votes === 1 ? '' : 's'} today` : `${formatCount(e.points)} pts today`)
    : e.artistName);
  const props = (e: any, i: number) => ({
    entry: e, rank: i + 1, isArtist, live, total, leadPoints, sub: sub(e),
    isNow: !isArtist && nowId === e.id, playing: isPlaying, onOpen: onOpenEntry, onPlay, onSongMenu,
  });

  return (
    <TintCard art={top[0]?.artwork} label={`Today's ${isArtist ? 'artist' : 'song'} race in ${placeName}`}>
      <View style={styles.raceTop}>
        <KindChips value={category} onChange={onCategory} />
        <View style={styles.clock}>
          <View style={[styles.dot, { backgroundColor: live ? '#ff4d5e' : 'rgba(255,255,255,0.4)' }]} />
          <Text style={styles.clockText}>{live ? `${clock.hours}h ${clock.minutes}m left` : 'Final'}</Text>
        </View>
      </View>

      {!board && <RaceSkeleton />}
      {board && scored.length === 0 && (
        <View style={styles.raceEmpty}>
          <Text style={styles.raceEmptyTitle}>Who runs {placeName} today?</Text>
          <Text style={styles.raceEmptySub}>Nothing has scored yet. Your vote could be the first.</Text>
        </View>
      )}
      {(scored.length === 1 || scored.length >= 3) && (
        <View style={{ gap: 10 }}>
          {top.map((e: any, i: number) => <RaceEntry key={e.id} {...props(e, i)} lead={i === 0} meter={scored.length > 1} />)}
        </View>
      )}
      {scored.length === 2 && (
        <PaintFight
          first={{ name: top[0].name, points: top[0].points, photo: top[0].artwork }}
          second={{ name: top[1].name, points: top[1].points, photo: top[1].artwork }}
          dry={!live}
          formatPoints={formatCount}
          onOpenFirst={() => onOpenEntry(top[0])}
          onOpenSecond={() => onOpenEntry(top[1])}
        />
      )}

      {live && (
        <Text style={styles.day}>
          {isGuest
            ? <><Text style={{ fontWeight: '800', color: '#fff' }}>Sign up to vote:</Text> one song and one artist a day in {placeName}.</>
            : <><Text style={{ fontWeight: '800', color: '#fff' }}>{votesLeft === 0 ? 'Both votes used today' : `${votesLeft} of 2 votes left today`}</Text>{score != null ? `   ·   ${formatCount(score)} pts` : ''}</>}
        </Text>
      )}

      <View style={styles.raceActions}>
        {live && !votedHere && (
          <Pressable onPress={onVote} style={({ pressed }) => [styles.bigBtn, { backgroundColor: t.primary, flex: 1 }, pressed && { transform: [{ scale: 0.98 }] }]} accessibilityRole="button">
            <Text style={styles.bigBtnText}>{isArtist ? 'Vote for an artist' : 'Vote for a song'}</Text>
          </Pressable>
        )}
        {live && votedHere && (
          <View style={styles.voted}>
            {myVote?.image
              ? <Image source={{ uri: myVote.image }} style={[styles.votedImg, isArtist && { borderRadius: 16 }]} />
              : <View style={[styles.votedCheck, { backgroundColor: t.primary }]}><Check size={16} /></View>}
            <Text style={styles.votedText} numberOfLines={2}>
              {myVote?.name
                ? <><Text style={{ fontWeight: '800' }}>Your vote</Text> · {myVote.name}</>
                : <Text style={{ fontWeight: '800' }}>You voted for {isArtist ? 'an artist' : 'a song'} today</Text>}
            </Text>
          </View>
        )}
        {scored.length > 0 && (
          <Pressable onPress={onStandings} style={styles.bigBtnGhost} accessibilityRole="button"><Text style={styles.bigBtnText}>Standings</Text></Pressable>
        )}
      </View>
    </TintCard>
  );
};

// ═══ MOVING TODAY ═══
export const MovingToday: React.FC<any> = ({ placeName, mode = 'today', items, onPlayAll, onPlay, onOpen, onSongMenu, nowId, isPlaying }) => {
  if (!items.length) return null;
  const yesterday = mode === 'yesterday';
  return (
    <TintCard art={items[0].artworkUrl}>
      <Head
        title={yesterday ? 'Yesterday’s most played' : 'Moving today'}
        sub={yesterday ? `In ${placeName}. Today’s list starts with the first play.` : `Most played in ${placeName} since midnight`}
        action={<SmallBtn label="Play all" icon={<PlayG size={12} />} onPress={onPlayAll} />}
      />
      {items.map((item: any, i: number) => (
        <ListRow key={item.id} rank={i + 1} title={item.title} sub={item.artist} art={item.artworkUrl}
          isNow={nowId === item.id} playing={isPlaying} onOpen={() => onOpen(item)} onPlay={() => onPlay(item)}
          menuSong={item} onSongMenu={onSongMenu} />
      ))}
    </TintCard>
  );
};

// ═══ NEW IN [PLACE] ═══
const NewTile: React.FC<any> = ({ item, onOpen, onPlay, isNow, playing, onSongMenu, wide }) => {
  const t = useUnisTheme();
  const palette = useArtworkPalette(item.artworkUrl || null);
  const song = item.type === 'song' ? item : null;
  const canMenu = !!onSongMenu && hasSongMenu(song);
  const open = () => onOpen(item);
  return (
    <View style={[styles.tile, wide && styles.tileWide, palette.ready && { backgroundColor: palette.rest1 }]}>
      <View style={[styles.tileArt, wide && styles.tileArtWide]}>
        <Pressable onPress={open} {...(canMenu ? songMenuLongPress(song, onSongMenu) : {})} style={StyleSheet.absoluteFill}>
          <Art uri={item.artworkUrl} style={StyleSheet.absoluteFill} />
        </Pressable>
        <View style={styles.tag}>{isNow && <Eq on={!!playing} />}<Text style={styles.tagText}>{outLabel(item.createdAt)}</Text></View>
        <PlayBtn title={item.title} isNow={isNow} playing={playing} onPress={() => onPlay(item)} size={36} style={styles.tilePlay} />
      </View>
      <View style={[styles.tileCap, wide && { flex: 1 }]}>
        <View style={styles.tileMeta}>
          <Text style={[styles.tileTitle, isNow && { color: mix(t.primary, '#ffffff', 0.45) }]} numberOfLines={2} onPress={open}>{item.title}</Text>
          {canMenu && <MenuBtn song={song} title={item.title} onSongMenu={onSongMenu} />}
        </View>
        <Text style={styles.tileSub} numberOfLines={1}>{item.artist}</Text>
      </View>
    </View>
  );
};

const SoonTile: React.FC<{ item: any; wide: boolean }> = ({ item, wide }) => {
  const art = buildUrl(item.artworkUrl) || null;
  const palette = useArtworkPalette(art);
  return (
    <View style={[styles.tile, wide && styles.tileWide, palette.ready && { backgroundColor: palette.rest1 }]}>
      <View style={[styles.tileArt, wide && styles.tileArtWide]}>
        <Art uri={art} style={StyleSheet.absoluteFill} />
        <View style={[styles.tag, styles.tagSoon]}><Text style={styles.tagText}>{item.scheduledReleaseAt ? `Drops ${weekday(item.scheduledReleaseAt)}` : 'Soon'}</Text></View>
      </View>
      <View style={[styles.tileCap, wide && { flex: 1 }]}>
        <Text style={styles.tileTitle} numberOfLines={2}>{item.title}</Text>
        <Text style={styles.tileSub} numberOfLines={1}>{nameOf(item.artist) || 'Unknown'}</Text>
      </View>
    </View>
  );
};

export const NewShelf: React.FC<any> = ({ placeName, released, upcoming, onOpen, onPlay, nowId, isPlaying, onSongMenu }) => {
  const count = released.length + upcoming.length;
  if (!count) return null;
  const wide = count <= 3;
  const tiles = [
    ...released.map((item: any) => <NewTile key={item.id} item={item} wide={wide} onOpen={onOpen} onPlay={onPlay} isNow={nowId === item.id} playing={isPlaying} onSongMenu={onSongMenu} />),
    ...upcoming.map((item: any) => <SoonTile key={item.songId} item={item} wide={wide} />),
  ];
  return (
    <TintCard art={released[0]?.artworkUrl || buildUrl(upcoming[0]?.artworkUrl)}>
      <Head quiet title={`New in ${placeName}`} sub={upcoming.length ? 'Out this week, and what drops next' : 'Out this week'} />
      {wide
        ? <View style={{ gap: 10 }}>{tiles}</View>
        : <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.shelf} contentContainerStyle={styles.shelfIn}>{tiles}</ScrollView>}
    </TintCard>
  );
};

// ═══ THIS WEEK'S WINNERS ═══
export const Winners: React.FC<any> = ({ placeName, song, artist, onPlay, onPlayArtist, onAward, onSeeAll, onOpenSong, onOpenArtist, nowId, isPlaying, onSongMenu }) => {
  if (!song && !artist) return null;
  const range = weekRange(song?.awardDate || artist?.awardDate);
  const tier = tierForInterval('weekly');
  const initial = (s: any) => (String(s || '').trim().charAt(0).toUpperCase() || '?');
  const songNow = !!song && nowId === song.songId;
  const songItem = song ? {
    id: song.songId, songId: song.songId, type: 'song', title: song.title, artist: song.artistName, artistId: song.artistId,
    artwork: song.artworkUrl, artworkUrl: song.artworkUrl, url: song.fileUrl || null, fileUrl: song.fileUrl || null,
  } : null;
  return (
    <TintCard art={song?.artworkUrl || artist?.photoUrl}>
      <Head
        title={<><Crown size={16} color="#f3d27a" />  This week’s winners</>}
        sub={`${range ? `${range} · ` : ''}decided by ${placeName}’s votes`}
        action={<LinkBtn label="See all" onPress={onSeeAll} />}
      />
      <View style={styles.foils}>
        {song && (
          <View style={styles.foil} {...{}}>
            <Pressable onLongPress={() => songItem && onSongMenu(songItem)} delayLongPress={480}>
              <FoilCard size="case" tier={tier} kicker="Song of the Week" art={song.artworkUrl || undefined} initial={initial(song.title)}
                title={song.title} subtitle={song.artistName} footLeft={`Voted by ${placeName}`}
                onPress={() => onOpenSong(song.songId)} label={`Song of the Week: ${song.title} by ${song.artistName}. Open the song.`} />
            </Pressable>
            <View style={styles.foilActions}>
              <SmallBtn solid label={songNow && isPlaying ? 'Pause' : 'Play'} icon={songNow && isPlaying ? <PauseG size={12} /> : <PlayG size={12} />} onPress={() => onPlay(song)} />
              {!!song.awardId && <LinkBtn label="See the award" onPress={() => onAward(song.awardId)} />}
            </View>
          </View>
        )}
        {artist && (
          <View style={styles.foil}>
            <FoilCard size="case" tier={tier} kicker="Artist of the Week" art={artist.photoUrl || undefined} initial={initial(nameOf(artist))}
              title={nameOf(artist)} subtitle={artist.votesCount > 0 ? `${formatCount(artist.votesCount)} vote${artist.votesCount === 1 ? '' : 's'}` : null}
              footLeft={`Voted by ${placeName}`} onPress={() => onOpenArtist(artist.userId)} label={`Artist of the Week: ${nameOf(artist)}. Open their page.`} />
            <View style={styles.foilActions}>
              <SmallBtn solid label="Play" icon={<PlayG size={12} />} onPress={() => onPlayArtist(artist)} />
              {!!artist.awardId && <LinkBtn label="See the award" onPress={() => onAward(artist.awardId)} />}
            </View>
          </View>
        )}
      </View>
    </TintCard>
  );
};

// ═══ THIS WEEK'S CHART ═══
export const WeekChart: React.FC<any> = ({ type, onType, entries, loading, onOpen, onPlay, onFull, nowId, isPlaying, onSongMenu }) => (
  <TintCard art={entries[0]?.artwork}>
    <Head title="This week’s chart" action={<LinkBtn label="Full chart" onPress={onFull} />} />
    <View style={{ marginBottom: 10 }}><KindChips value={type} onChange={onType} /></View>
    {loading && <RowsSkeleton n={5} />}
    {!loading && entries.length === 0 && <Text style={styles.note}>No {type === 'artist' ? 'artist' : 'song'} has scored yet this week.</Text>}
    {!loading && entries.map((e: any, i: number) => (
      <ListRow key={e.id} rank={e.rank} featured={i === 0} title={e.name} sub={type === 'song' ? e.artistName : null} art={e.artwork}
        round={type === 'artist'} isNow={type === 'song' && nowId === e.id} playing={isPlaying}
        trailing={<Text style={styles.pts}>{formatCount(e.points)}<Text style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}> pts</Text></Text>}
        onOpen={() => onOpen(e)} onPlay={() => onPlay(e)}
        menuSong={type === 'song' ? entrySong(e) : null} onSongMenu={type === 'song' ? onSongMenu : null} />
    ))}
  </TintCard>
);

// ═══ PLAYLISTS RISING ═══
const coverOf = (p: any): string | null => {
  if (p.coverImageUrl) return buildUrl(p.coverImageUrl) || null;
  const first = (p.firstFourArtworks || []).find(Boolean);
  return first ? buildUrl(first) || null : null;
};

const PlaylistTile: React.FC<{ playlist: any; onOpen: Fn; onPlay: Fn; busy: boolean }> = ({ playlist: p, onOpen, onPlay, busy }) => {
  const custom = !!p.coverImageUrl;
  const lead = coverOf(p);
  const palette = useArtworkPalette(lead);
  const by = p.type === 'official' ? 'by Unis' : p.creatorName ? `by ${p.creatorName}` : `${formatCount(p.followerCount || 0)} followers`;
  return (
    <View style={[styles.tile, palette.ready && { backgroundColor: palette.rest1 }]}>
      <View style={styles.tileArt}>
        <Pressable onPress={() => onOpen(p)} style={StyleSheet.absoluteFill} accessibilityLabel={`Open ${p.name}, ${by}`}>
          <Art uri={lead} style={StyleSheet.absoluteFill} />
          {!custom && (
            <LinearGradient colors={['transparent', palette.ready ? palette.deep : '#07090f']} style={styles.band}>
              <Text style={styles.bandName} numberOfLines={2}>{p.name}</Text>
            </LinearGradient>
          )}
        </Pressable>
        <PlayBtn title={p.name} onPress={() => onPlay(p)} busy={busy} size={36} style={styles.tilePlay} />
      </View>
      <View style={styles.tileCap}>
        {custom && <Text style={styles.tileTitle} numberOfLines={2} onPress={() => onOpen(p)}>{p.name}</Text>}
        <Text style={styles.tileSub} numberOfLines={1}>{by}</Text>
      </View>
    </View>
  );
};

export const PlaylistShelf: React.FC<any> = ({ playlists, onOpen, onPlay, busyId }) => {
  if (!playlists.length) return null;
  return (
    <TintCard art={coverOf(playlists[0])}>
      <Head quiet title="Playlists rising" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.shelf} contentContainerStyle={styles.shelfIn}>
        {playlists.map((p: any) => <PlaylistTile key={p.playlistId} playlist={p} onOpen={onOpen} onPlay={onPlay} busy={busyId === p.playlistId} />)}
      </ScrollView>
    </TintCard>
  );
};

// ═══ FOLLOWING ═══
const groupByDay = (drops: any[]) => {
  const groups: { label: string; posts: any[] }[] = [];
  const push = (label: string, d: any) => {
    const g = groups.find((x) => x.label === label);
    if (g) g.posts.push(d); else groups.push({ label, posts: [d] });
  };
  drops.slice().sort((a, b) => (new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())).forEach((d) => {
    const n = daysAgo(d.createdAt) ?? 99;
    push(n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 7 ? 'This week' : 'Earlier', d);
  });
  return groups;
};

const FollowPost: React.FC<any> = ({ d, liked, isNow, playing, onPlay, onOpen, onArtist, onLike, onAdd, onSongMenu }) => {
  const t = useUnisTheme();
  const palette = useArtworkPalette(d.artworkUrl || null);
  const canMenu = !!onSongMenu && hasSongMenu(d);
  return (
    <View style={[styles.card, styles.post, palette.ready && { backgroundColor: palette.rest2 }]}>
      <View style={styles.postWho}>
        <Pressable onPress={() => onArtist(d.artistId)} accessibilityLabel={`Open ${d.artist}`}>
          <Art uri={d.artistPhoto || d.artworkUrl} style={styles.postFace} />
        </Pressable>
        <Text style={styles.postLine} numberOfLines={1}><Text style={styles.postArtist} onPress={() => onArtist(d.artistId)}>{d.artist}</Text> dropped a song</Text>
        <Text style={styles.postWhen}>{shortAgo(d.createdAt)}</Text>
      </View>
      <View style={styles.postBody}>
        <Pressable onPress={() => onOpen(d)} {...(canMenu ? songMenuLongPress(d, onSongMenu) : {})}>
          <Art uri={d.artworkUrl} style={styles.postArt} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.postTitle, isNow && { color: mix(t.primary, '#ffffff', 0.45) }]} numberOfLines={2} onPress={() => onOpen(d)}>{d.title}</Text>
          <View style={styles.postMeta}>{isNow && <Eq on={!!playing} />}<Text style={styles.rowSub}>{['Song', mmss(d.duration)].filter(Boolean).join(' · ')}</Text></View>
          <View style={styles.postActions}>
            <PlayBtn title={d.title} isNow={isNow} playing={playing} onPress={() => onPlay(d)} size={40} />
            <Pressable onPress={() => onLike(d)} style={[styles.round, liked && { backgroundColor: t.soft }]} accessibilityState={{ selected: liked }} accessibilityLabel={liked ? `Unlike ${d.title}` : `Like ${d.title}`}>
              <Heart size={18} color="#fff" fill={liked ? '#fff' : 'none'} />
            </Pressable>
            <Pressable onPress={() => onAdd(d)} style={styles.round} accessibilityLabel={`Save ${d.title} to a playlist`}><Plus size={18} color="#fff" /></Pressable>
            {canMenu && <Pressable onPress={() => onSongMenu(d)} style={styles.round} accessibilityLabel={`More options for ${d.title}`}><KebabIcon size={17} /></Pressable>}
          </View>
        </View>
      </View>
    </View>
  );
};

export const FollowingStream: React.FC<any> = ({ drops, isGuest, likedIds, onSignUp, onPlay, onOpen, onArtist, onLike, onAdd, onFind, nowId, isPlaying, children, onSongMenu }) => {
  if (isGuest) {
    return (
      <View style={styles.end}>
        <Text style={styles.endTitle}>Follow artists to see their new music here</Text>
        <Text style={styles.endText}>New songs from everyone you follow, newest first.</Text>
        <SmallBtn solid label="Sign up free" onPress={onSignUp} />
      </View>
    );
  }
  const groups = groupByDay(drops);
  return (
    <View>
      {children}
      {groups.map((g) => (
        <View key={g.label} style={{ marginBottom: 6 }}>
          <Text style={styles.dayLabel} accessibilityRole="header">{g.label}</Text>
          <View style={{ gap: 12 }}>
            {g.posts.map((d) => (
              <FollowPost key={d.id} d={d} liked={likedIds.has(d.id)} isNow={nowId === d.id} playing={isPlaying}
                onPlay={onPlay} onOpen={onOpen} onArtist={onArtist} onLike={onLike} onAdd={onAdd} onSongMenu={onSongMenu} />
            ))}
          </View>
        </View>
      ))}
      <CaughtUp
        title={drops.length ? 'You’re all caught up' : 'Nothing new from the artists you follow'}
        text={drops.length ? 'That’s everything from the artists you follow this week.' : 'When they drop a song, it lands here first.'}
        actions={[{ label: 'Find artists to follow', onPress: onFind }]}
      />
    </View>
  );
};

// ═══ THE END OF A FEED ═══
export const CaughtUp: React.FC<{ title: string; text?: string; actions?: { label: string; onPress: () => void }[]; check?: boolean }> = ({ title, text, actions = [], check }) => {
  const t = useUnisTheme();
  return (
    <View style={styles.end}>
      {check && <View style={[styles.endCheck, { borderColor: mix(t.primary, '#ffffff', 0.45) }]}><Check color={mix(t.primary, '#ffffff', 0.45)} /></View>}
      <Text style={styles.endTitle}>{title}</Text>
      {!!text && <Text style={styles.endText}>{text}</Text>}
      {actions.length > 0 && <View style={styles.endActions}>{actions.map((a) => <SmallBtn key={a.label} label={a.label} onPress={a.onPress} />)}</View>}
    </View>
  );
};

const styles = StyleSheet.create({
  stack: { gap: 14 },
  card: { padding: 16, borderRadius: 20, overflow: 'hidden', backgroundColor: '#0e1320', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' },
  sk: { backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 6 },
  rowSk: { flexDirection: 'row', alignItems: 'center', gap: 12 },

  top: { marginBottom: 14, gap: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  title: { color: '#fff', fontSize: 30, lineHeight: 38, fontWeight: '800', letterSpacing: -0.6 },
  titleEm: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400', fontSize: 33 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  caret: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  pickBackdrop: { flex: 1, backgroundColor: 'rgba(3,4,8,0.6)', justifyContent: 'center', padding: 28 },
  pickCard: { borderRadius: 18, backgroundColor: '#141a28', paddingVertical: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  pickTitle: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', paddingHorizontal: 18, paddingVertical: 10 },
  pickRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 14 },
  pickName: { color: '#fff', fontSize: 16, fontWeight: '700' },
  tabs: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)', alignSelf: 'flex-start' },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 18, borderRadius: 999 },
  tabOn: { backgroundColor: '#fff' },
  tabText: { color: 'rgba(255,255,255,0.75)', fontSize: 14, fontWeight: '700', maxWidth: 170 },
  tabTextOn: { color: '#07090f' },
  tabCount: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  tabCountText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },

  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  headTitle: { flex: 1, color: '#fff', fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  headSub: { color: 'rgba(255,255,255,0.65)', fontSize: 13, marginTop: 3 },
  smallBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)' },
  smallBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  link: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, fontWeight: '700' },
  note: { color: 'rgba(255,255,255,0.65)', fontSize: 13.5, paddingVertical: 8 },

  chips: { flexDirection: 'row', gap: 8 },
  chip: { height: 32, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', justifyContent: 'center' },
  chipOn: { backgroundColor: '#fff', borderColor: 'transparent' },
  chipText: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: '#07090f' },

  eq: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, width: 14, height: 12 },
  eqBar: { flex: 1, height: 12, borderRadius: 1 },
  menuBtn: { width: 28, height: 36, alignItems: 'center', justifyContent: 'center' },

  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, marginHorizontal: -8, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 12 },
  rowLead: { paddingVertical: 10 },
  rowNum: { width: 22, alignItems: 'center' },
  rowNumText: { color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  rowArt: { width: 48, height: 48, borderRadius: 8 },
  rowArtLead: { width: 60, height: 60, borderRadius: 10 },
  rowTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  rowSub: { color: 'rgba(255,255,255,0.62)', fontSize: 12.5, marginTop: 2 },
  pts: { color: '#fff', fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },

  raceTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  clock: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  clockText: { color: 'rgba(255,255,255,0.8)', fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  raceEmpty: { paddingVertical: 18 },
  raceEmptyTitle: { color: '#fff', fontSize: 22, fontWeight: '800' },
  raceEmptySub: { color: 'rgba(255,255,255,0.7)', fontSize: 14, marginTop: 4 },
  lead: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingBottom: 6 },
  leadArt: { width: 96, height: 96, borderRadius: 12 },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kicker: { color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  leadName: { color: '#fff', fontSize: 20, fontWeight: '800', letterSpacing: -0.3, marginTop: 3 },
  leadSub: { color: 'rgba(255,255,255,0.7)', fontSize: 13.5, marginTop: 2 },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  share: { color: '#fff', fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  bar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  raceRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  raceLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  raceName: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '700' },
  day: { color: 'rgba(255,255,255,0.7)', fontSize: 13.5, marginTop: 14 },
  raceActions: { flexDirection: 'row', gap: 10, marginTop: 12, alignItems: 'center' },
  bigBtn: { height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  bigBtnGhost: { height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, backgroundColor: 'rgba(255,255,255,0.1)' },
  bigBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  voted: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  votedImg: { width: 32, height: 32, borderRadius: 6 },
  votedCheck: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  votedText: { flex: 1, color: '#fff', fontSize: 13.5 },

  shelf: { marginHorizontal: -16 },
  shelfIn: { paddingHorizontal: 16, gap: 12 },
  tile: { width: 148, borderRadius: 16, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.05)' },
  tileWide: { width: '100%', flexDirection: 'row', alignItems: 'center' },
  tileArt: { width: 148, height: 148, backgroundColor: '#0c1018' },
  tileArtWide: { width: 96, height: 96 },
  tilePlay: { position: 'absolute', right: 8, bottom: 8 },
  tag: { position: 'absolute', left: 8, top: 8, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(7,9,15,0.72)' },
  tagSoon: { backgroundColor: 'rgba(255,255,255,0.9)' },
  tagText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  tileCap: { padding: 10 },
  tileMeta: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  tileTitle: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '700' },
  tileSub: { color: 'rgba(255,255,255,0.65)', fontSize: 12.5, marginTop: 2 },
  band: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 32, paddingHorizontal: 12, paddingBottom: 12 },
  bandName: { color: '#fff', fontSize: 16, lineHeight: 18, fontWeight: '800', letterSpacing: -0.2 },

  foils: { flexDirection: 'row', gap: 12 },
  foil: { flex: 1, minWidth: 0 },
  foilActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10, flexWrap: 'wrap' },

  dayLabel: { color: '#fff', fontSize: 17, fontWeight: '800', marginTop: 16, marginBottom: 10 },
  post: { padding: 14 },
  postWho: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  postFace: { width: 36, height: 36, borderRadius: 18 },
  postLine: { flex: 1, color: 'rgba(255,255,255,0.72)', fontSize: 14 },
  postArtist: { color: '#fff', fontWeight: '700' },
  postWhen: { color: 'rgba(255,255,255,0.5)', fontSize: 12.5 },
  postBody: { flexDirection: 'row', gap: 14, marginTop: 12 },
  postArt: { width: 112, height: 112, borderRadius: 12 },
  postTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  postMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  postActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },

  end: { alignItems: 'center', paddingVertical: 32, paddingHorizontal: 12, gap: 6 },
  endCheck: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  endTitle: { color: '#fff', fontSize: 17, fontWeight: '800', textAlign: 'center' },
  endText: { color: 'rgba(255,255,255,0.62)', fontSize: 14, textAlign: 'center', marginBottom: 8 },
  endActions: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', justifyContent: 'center' },
});
