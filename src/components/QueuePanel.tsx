// src/components/QueuePanel.tsx
// ─────────────────────────────────────────────────────────────
// Mobile port of web src/QueuePanel.jsx (Dec 2026).
//
// Two ways to show it:
//   • Drawer (default): a full-screen sheet with the "playback cockpit" —
//     header (Queue · N songs · time left · your avatar), the now playing hero
//     with scrubber and transport — then the queue.
//   • embedded: inside Now Playing's Up next room. Only the queue shows (Now
//     Playing has the cover and transport). hideModes drops the Shuffle /
//     Repeat chips, since Now Playing's deck has them.
//
// The queue:
//   • Songs already played fold into one "Played · N songs" row.
//   • Up next rows: tap to play that exact copy; songs poured in from a
//     playlist share a coloured rail and a "From <playlist>" label (tap to
//     open it, Remove all for the group, confirmed in place).
//   • Swipe a row left to show Remove; the toast that follows offers Undo.
//   • Each upcoming song says how it comes in ("Bass swap in 0:12",
//     "Fade · 8 bars"), from the same planner the sound engine runs.
//   • Select mode: tick songs, then Play next or Remove them together.
//   • Save the queue as a playlist; Clear it (confirmed in place).
//   • When the queue has run out: Play similar music, or play it again.
// Reordering: web drags rows; here a row's grip opens Move up / Move down /
// Play next (no drag library in the app).
// ─────────────────────────────────────────────────────────────
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import { openScreen } from '../navigation/navigationRef';
import {
  ArrowDown, ArrowUp, Bookmark, Check, CheckSquare, ChevronDown, ChevronRight, ChevronUp, CornerDownRight,
  GripVertical, History, Infinity as InfinityIcon, ListMusic, ListStart, Repeat, Repeat1, RotateCcw,
  Shuffle, SkipBack, SkipForward, Square, Trash2, User, X,
} from 'lucide-react-native';
import { usePlayer, NormalizedTrack } from '../context/PlayerContext';
import { useAuth } from '../context/AuthContext';
import { useFeedback, errorMessage, FeedbackToasts } from '../context/FeedbackContext';
import { buildUrl } from '../utils/buildUrl';
import { useUnisTheme, mix } from '../theme/unisTheme';
import { PlayGlyph, PauseGlyph } from '../icons/UnisIcons';
import { useEngineSnapshot } from '../utils/playbackEngine';
import { usePlaybackSettings } from '../utils/playbackSettings';
import { getAnalysis, getAnalysisRecord, subscribeAnalysis } from '../utils/songAnalysis';
import { planTransition, planLabel } from '../utils/mixPlanner';

const SWIPE_REVEAL = 96;

// Queue durations are stored in milliseconds.
const formatMs = (d: any) => {
  if (!d && d !== 0) return '';
  const ms = Number(d);
  if (Number.isNaN(ms)) return '';
  const sec = ms / 1000;
  return `${Math.floor(sec / 60)}:${Math.floor(sec % 60).toString().padStart(2, '0')}`;
};
const fmtClock = (ms: number) => {
  if (!ms || !Number.isFinite(ms)) return '0:00';
  const sec = ms / 1000;
  return `${Math.floor(sec / 60)}:${Math.floor(sec % 60).toString().padStart(2, '0')}`;
};
// Seconds → "24 min" / "1 hr 12 min" / "under a minute".
const formatLeft = (sec: number) => {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  if (sec < 60) return 'under a minute';
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
};
const mmss = (s: number) => { const v = Math.max(0, Math.round(s)); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };

const artOf = (track: any) => buildUrl(track?.artworkUrl || track?.artwork) || null;

type Confirming =
  | { kind: 'group'; batchId: string; start: number }
  | { kind: 'clear' }
  | null;

interface RunInfo {
  batchId: string | null;
  start: number;
  end: number;
  isFirst: boolean;
  isLast: boolean;
  count: number;
  qids: string[];
}

/** How each upcoming song comes in, from the planner the engine runs. */
function useMixTags(queue: NormalizedTrack[], currentIndex: number, overrideFor: any): Record<string, string> {
  const snap = useEngineSnapshot();
  const [settings] = usePlaybackSettings();
  const [, bump] = useState(0);
  useEffect(() => subscribeAnalysis(() => bump((n) => n + 1)), []);
  return useMemo(() => {
    const tags: Record<string, string> = {};
    if (settings.transitions === 'off') return tags;
    const end = Math.min(queue.length - 1, currentIndex + 12);
    for (let i = Math.max(0, currentIndex); i < end; i += 1) {
      const a: any = queue[i];
      const b: any = queue[i + 1];
      if (!a || !b || a.type === 'video' || b.type === 'video') continue;
      if (i === currentIndex && snap.phase === 'armed' && snap.incoming?.qid === b.qid) {
        tags[b.qid] = `${snap.styleName} in ${mmss(snap.countdown || 0)}`;
        continue;
      }
      if (i === currentIndex && (snap.phase === 'mixing' || snap.phase === 'easing')) continue;
      const ra = getAnalysisRecord(a);
      const rb = getAnalysisRecord(b);
      const sameRelease = !!(ra?.releaseId && ra.releaseId === rb?.releaseId);
      const plan = planTransition({
        a: getAnalysis(a), b: getAnalysis(b),
        durA: ra?.durationMs ? ra.durationMs / 1000 : 200, durB: rb?.durationMs ? rb.durationMs / 1000 : 200,
        settings, override: overrideFor ? overrideFor(a, b) : null, sameRelease,
      });
      tags[b.qid] = plan ? planLabel(plan) : (sameRelease ? 'Gapless · same release' : 'None');
    }
    return tags;
  }, [queue, currentIndex, overrideFor, settings, snap]); // eslint-disable-line react-hooks/exhaustive-deps
}

const NowBars: React.FC<{ playing: boolean; color: string }> = ({ playing, color }) => (
  <View style={styles.bars}>
    {[0.55, 1, 0.75].map((h, i) => (
      <View key={i} style={[styles.bar, { height: 14 * (playing ? h : 0.35), backgroundColor: color }]} />
    ))}
  </View>
);

const MixGlyph = () => (
  <Svg width={12} height={12} viewBox="0 0 24 24"><Path d="M19 12a5 5 0 11-10 0 5 5 0 0110 0zM15 12a5 5 0 11-10 0 5 5 0 0110 0z" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth={2.3} /></Svg>
);

/** A row that slides left to show its Remove button. */
const SwipeRow: React.FC<{
  enabled: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  onRemove: () => void;
  label: string;
  children: React.ReactNode;
}> = ({ enabled, open, onOpen, onRemove, label, children }) => {
  const x = useRef(new Animated.Value(0)).current;
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    Animated.spring(x, { toValue: open ? -SWIPE_REVEAL : 0, useNativeDriver: true, bounciness: 2, speed: 18 }).start();
  }, [open, x]);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => enabled && Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderMove: (_e, g) => {
      const base = openRef.current ? -SWIPE_REVEAL : 0;
      x.setValue(Math.min(0, Math.max(-SWIPE_REVEAL * 1.4, base + g.dx)));
    },
    onPanResponderRelease: (_e, g) => {
      const base = openRef.current ? -SWIPE_REVEAL : 0;
      const end = base + g.dx;
      const shouldOpen = end < -SWIPE_REVEAL / 2 || g.vx < -0.5;
      onOpen(shouldOpen);
      Animated.spring(x, { toValue: shouldOpen ? -SWIPE_REVEAL : 0, useNativeDriver: true, bounciness: 2, speed: 18 }).start();
    },
    onPanResponderTerminate: () => Animated.spring(x, { toValue: openRef.current ? -SWIPE_REVEAL : 0, useNativeDriver: true }).start(),
  }), [enabled, onOpen, x]);

  return (
    <View style={styles.swipeWrap}>
      {enabled && (
        <Pressable onPress={onRemove} style={styles.swipeRemove} accessibilityLabel={`Remove ${label} from the queue`}>
          <Trash2 size={18} color="#fff" />
          <Text style={styles.swipeRemoveText}>Remove</Text>
        </Pressable>
      )}
      <Animated.View style={{ transform: [{ translateX: x }] }} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
};

interface Props {
  open: boolean;
  onClose: () => void;
  /** Inside Now Playing's Up next room. */
  embedded?: boolean;
  /** Drop the Shuffle / Repeat chips (embedded only). */
  hideModes?: boolean;
}

const QueuePanel: React.FC<Props> = ({ open, onClose, embedded = false, hideModes = false }) => {
  const insets = useSafeAreaInsets();
  const t = useUnisTheme();
  const { user } = useAuth();
  const feedback = useFeedback();
  const {
    queue, currentIndex, currentMedia, removeQueueItems, moveQueueItem, moveQueueItemsNext, clearQueue, saveQueueAsPlaylist,
    playQueueIndex, isShuffled, toggleShuffle, isPlaying, togglePlayPause, next, prev, repeatMode, cycleRepeat,
    position, duration, seekTo, queueEnded, playSimilarNow, mixOverrideFor,
  } = usePlayer();
  const mixTags = useMixTags(queue, currentIndex, mixOverrideFor);

  const [confirming, setConfirming] = useState<Confirming>(null);
  const [moveFor, setMoveFor] = useState<number | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saving, setSaving] = useState(false);
  const [seekPreview, setSeekPreview] = useState<number | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [showPlayed, setShowPlayed] = useState(false);
  const [swipedQid, setSwipedQid] = useState<string | null>(null);
  const barWidth = useRef(1);
  const durationRef = useRef(0);
  durationRef.current = duration;

  const exitSelect = () => { setSelecting(false); setSelected(new Set()); };

  useEffect(() => {
    if (!open) {
      setConfirming(null);
      setMoveFor(null);
      setSelecting(false);
      setSelected(new Set());
      setSwipedQid(null);
      setShowPlayed(false);
    }
  }, [open]);

  // Selection never outlives the songs in it.
  useEffect(() => {
    if (selected.size === 0) return;
    const present = new Set(queue.map((x) => x.qid));
    const current = queue[currentIndex]?.qid;
    let changed = false;
    const nextSel = new Set<string>();
    selected.forEach((q) => { if (present.has(q) && q !== current) nextSel.add(q); else changed = true; });
    if (changed) setSelected(nextSel);
  }, [queue, currentIndex, selected]);

  const runs = useMemo<RunInfo[]>(() => {
    const info: RunInfo[] = new Array(queue.length);
    let i = 0;
    while (i < queue.length) {
      const batch = queue[i]?.origin?.batchId || null;
      let j = i;
      while (batch && j + 1 < queue.length && queue[j + 1]?.origin?.batchId === batch) j += 1;
      const qids = queue.slice(i, j + 1).map((x) => x.qid);
      for (let k = i; k <= j; k += 1) info[k] = { batchId: batch, start: i, end: j, isFirst: k === i, isLast: k === j, count: j - i + 1, qids };
      i = j + 1;
    }
    return info;
  }, [queue]);

  const seekPan = useMemo(
    () => PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => setSeekPreview(Math.min(1, Math.max(0, e.nativeEvent.locationX / barWidth.current))),
      onPanResponderMove: (e) => setSeekPreview(Math.min(1, Math.max(0, e.nativeEvent.locationX / barWidth.current))),
      onPanResponderRelease: (e) => {
        const r = Math.min(1, Math.max(0, e.nativeEvent.locationX / barWidth.current));
        seekTo(r * durationRef.current);
        setSeekPreview(null);
      },
      onPanResponderTerminate: () => setSeekPreview(null),
    }),
    [seekTo],
  );

  if (!open) return null;

  const currentQid = queue[currentIndex]?.qid;
  const upcomingCount = Math.max(0, queue.length - currentIndex - 1);
  const nowPlaying = currentMedia || queue[currentIndex] || null;
  const progress = seekPreview ?? (duration ? Math.min(1, position / duration) : 0);
  const elapsed = seekPreview != null ? seekPreview * duration : position;
  const avatarUrl = buildUrl(user?.photoUrl);
  const initial = user?.username ? user.username.charAt(0).toUpperCase() : '';
  const playedCount = Math.min(Math.max(0, currentIndex), queue.length);
  const firstVisible = showPlayed ? 0 : playedCount;
  const selectableQids = queue.slice(firstVisible).map((x) => x.qid).filter((q) => q !== currentQid);
  const allSelected = selectableQids.length > 0 && selectableQids.every((q) => selected.has(q));
  const lastOrigin = [...queue].reverse().find((x) => x?.origin?.type === 'playlist')?.origin || null;

  // Listening time left: the rest of this song plus everything after it.
  const upcomingSec = queue.slice(currentIndex + 1).reduce((sum, x: any) => sum + (Number(x.duration) || 0) / 1000, 0);
  const currentLeftSec = duration ? Math.max(0, (duration - position) / 1000) : (Number((queue[currentIndex] as any)?.duration) || 0) / 1000;
  const timeLeft = repeatMode === 'one' ? '' : formatLeft(upcomingSec + currentLeftSec);
  const repeatTitle = repeatMode === 'one' ? 'Repeat one' : repeatMode === 'all' ? 'Repeat all' : 'Repeat off';
  const endNote = repeatMode === 'one'
    ? 'Repeat one is on · this song keeps playing'
    : repeatMode === 'all' ? 'End of queue · repeat all starts it over' : 'End of queue · playback stops here';

  const openPlaylist = (playlistId?: string) => {
    if (!playlistId) return;
    onClose();
    openScreen('Playlist', { playlistId });
  };

  const handleSave = async () => {
    const name = saveName.trim();
    if (!name) return;
    setSaving(true);
    try {
      const playlistId = await saveQueueAsPlaylist(name);
      setSaveOpen(false);
      setSaveName('');
      feedback.success(
        `Saved your queue as “${name}”`,
        playlistId ? { action: { label: 'View', onClick: () => openPlaylist(playlistId) } } : undefined,
      );
    } catch (error) {
      console.error('Failed to save queue:', error);
      feedback.error(errorMessage(error, "Couldn't save your queue as a playlist. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const enterSelect = () => {
    setConfirming(null);
    setSwipedQid(null);
    setSelected(new Set());
    setSelecting(true);
  };
  const toggleSelect = (qid: string) => setSelected((prevSel) => {
    const n = new Set(prevSel);
    if (n.has(qid)) n.delete(qid); else n.add(qid);
    return n;
  });

  const renderRow = (track: NormalizedTrack, index: number) => {
    if (index < firstVisible) return null;
    const isCurrent = index === currentIndex;
    const isPast = index < currentIndex;
    const run = runs[index];
    const origin = track.origin;
    const inGroup = !!(origin && origin.type === 'playlist');
    const showLabel = inGroup && !!run && (run.isFirst || (index === firstVisible && run.start < firstVisible));
    const removableInGroup = run && inGroup ? run.qids.filter((q) => q !== currentQid) : [];
    const confirmingGroup = confirming?.kind === 'group' && run && confirming.batchId === run.batchId && confirming.start === run.start;
    const art = artOf(track);
    const isSel = selected.has(track.qid);
    const tag = index > currentIndex ? mixTags[track.qid] : null;
    const label = track.title || 'track';

    return (
      <React.Fragment key={track.qid}>
        {isCurrent && showPlayed && playedCount > 0 && (
          <View style={styles.divider}><View style={styles.dividerLine} /><Text style={styles.dividerText}>Now playing</Text><View style={styles.dividerLine} /></View>
        )}
        <View style={inGroup ? [styles.railed, { borderLeftColor: t.border }, showLabel && styles.railFirst, run?.isLast && styles.railLast] : undefined}>
          {showLabel && origin && run && (
            <View style={styles.groupLabel}>
              {confirmingGroup ? (
                <View style={styles.confirmRow}>
                  <Text style={styles.confirmQ} numberOfLines={2}>
                    Remove {removableInGroup.length} song{removableInGroup.length !== 1 ? 's' : ''} from {'“'}{origin.name}{'”'}?
                  </Text>
                  <Pressable onPress={() => setConfirming(null)} style={styles.confirmCancel}><Text style={styles.confirmCancelText}>Cancel</Text></Pressable>
                  <Pressable onPress={() => { setConfirming(null); removeQueueItems(removableInGroup); }} style={styles.confirmGo}><Text style={styles.confirmGoText}>Remove</Text></Pressable>
                </View>
              ) : (
                <>
                  <Pressable onPress={() => openPlaylist(origin.playlistId)} style={styles.groupLink} accessibilityLabel={`Open ${origin.name}`}>
                    {origin.coverUrl ? (
                      <Image source={{ uri: origin.coverUrl }} style={styles.groupCover} />
                    ) : (
                      <View style={[styles.groupCover, styles.groupCoverEmpty]}><ListMusic size={11} color="rgba(255,255,255,0.6)" /></View>
                    )}
                    <Text style={styles.groupFrom}>From</Text>
                    <Text style={styles.groupName} numberOfLines={1}>{origin.name}</Text>
                    <ChevronRight size={13} color="rgba(255,255,255,0.5)" />
                  </Pressable>
                  <Text style={styles.groupCount}>{run.count}</Text>
                  {removableInGroup.length > 1 && !selecting && (
                    <Pressable onPress={() => setConfirming({ kind: 'group', batchId: run.batchId as string, start: run.start })} style={styles.groupRemove}>
                      <X size={12} color="rgba(255,255,255,0.7)" />
                      <Text style={styles.groupRemoveText}>Remove all</Text>
                    </Pressable>
                  )}
                </>
              )}
            </View>
          )}
          <SwipeRow
            enabled={!isCurrent && !selecting}
            open={swipedQid === track.qid}
            onOpen={(o) => setSwipedQid(o ? track.qid : null)}
            onRemove={() => { setSwipedQid(null); removeQueueItems([track.qid]); }}
            label={label}
          >
            <Pressable
              onPress={() => {
                if (swipedQid) { setSwipedQid(null); return; }
                if (selecting) { if (!isCurrent) toggleSelect(track.qid); return; }
                setConfirming(null);
                playQueueIndex(index);
              }}
              accessibilityRole={selecting ? 'checkbox' : 'button'}
              accessibilityState={selecting ? { checked: isSel } : { selected: isCurrent }}
              style={({ pressed }) => [
                styles.item,
                { backgroundColor: embedded ? 'transparent' : mix(t.primary, '#08090d', 0.94) },
                isCurrent && { backgroundColor: t.soft, borderColor: t.border },
                isSel && { borderColor: t.primary },
                isPast && { opacity: 0.5 },
                pressed && { opacity: 0.8 },
              ]}
            >
              {isCurrent ? (
                <View style={styles.grip}><NowBars playing={isPlaying} color={t.primary2} /></View>
              ) : selecting ? (
                <View style={styles.grip}>
                  <View style={[styles.check, isSel && { backgroundColor: t.primary, borderColor: t.primary }]}>
                    {isSel && <Check size={13} color="#fff" strokeWidth={3} />}
                  </View>
                </View>
              ) : (
                <Pressable onPress={() => setMoveFor(index)} hitSlop={6} style={styles.grip} accessibilityLabel={`Reorder ${label}`}>
                  <GripVertical size={16} color="rgba(255,255,255,0.4)" />
                </Pressable>
              )}
              {art ? <Image source={{ uri: art }} style={styles.art} /> : <View style={[styles.art, { backgroundColor: t.soft }]} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.title, isCurrent && { color: t.textAccent }]} numberOfLines={1}>{track.title || 'Untitled'}</Text>
                <Text style={styles.artist} numberOfLines={1}>{track.artist || 'Unknown'}</Text>
                {!!tag && (
                  <View style={styles.mixTag}><MixGlyph /><Text style={styles.mixTagText} numberOfLines={1}>{tag}</Text></View>
                )}
              </View>
              <Text style={styles.duration}>{formatMs((track as any).duration)}</Text>
            </Pressable>
          </SwipeRow>
        </View>
      </React.Fragment>
    );
  };

  const moveTrack = moveFor != null ? queue[moveFor] : null;

  const sectionHead = confirming?.kind === 'clear' ? (
    <View style={[styles.section, styles.confirmRow]}>
      <Text style={[styles.confirmQ, { flex: 1 }]}>Clear the entire queue? Playback will stop.</Text>
      <Pressable onPress={() => setConfirming(null)} style={styles.confirmCancel}><Text style={styles.confirmCancelText}>Cancel</Text></Pressable>
      <Pressable onPress={() => { setConfirming(null); clearQueue(); }} style={styles.confirmGo}><Text style={styles.confirmGoText}>Clear</Text></Pressable>
    </View>
  ) : selecting ? (
    <View style={styles.section}>
      <Text style={styles.sectionLabel} accessibilityLiveRegion="polite">{selected.size > 0 ? `${selected.size} selected` : 'Select songs'}</Text>
      <View style={styles.chips}>
        <Pressable onPress={() => setSelected(allSelected ? new Set() : new Set(selectableQids))} disabled={selectableQids.length === 0} style={styles.chip}>
          <Text style={styles.chipText}>{allSelected ? 'None' : 'All'}</Text>
        </Pressable>
        <Pressable onPress={exitSelect} style={[styles.chip, { backgroundColor: '#fff' }]}>
          <Text style={[styles.chipText, { color: '#0b0c10' }]}>Done</Text>
        </Pressable>
      </View>
    </View>
  ) : (
    <View style={styles.section}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={styles.sectionLabel}>Up next</Text>
        {upcomingCount > 0 && <Text style={styles.count}>{upcomingCount}</Text>}
      </View>
      <View style={styles.chips}>
        <Pressable onPress={enterSelect} disabled={queue.length < 2} style={[styles.chip, queue.length < 2 && styles.chipOff]}>
          <CheckSquare size={14} color="#fff" /><Text style={styles.chipText}>Select</Text>
        </Pressable>
        <Pressable onPress={() => setSaveOpen(true)} disabled={queue.length === 0} style={[styles.chip, queue.length === 0 && styles.chipOff]} accessibilityLabel="Save queue as playlist">
          <Bookmark size={14} color="#fff" /><Text style={styles.chipText}>Save</Text>
        </Pressable>
        <Pressable
          onPress={() => { if (queue.length) { setSwipedQid(null); setConfirming({ kind: 'clear' }); } }}
          disabled={queue.length === 0}
          style={[styles.chip, styles.chipDanger, queue.length === 0 && styles.chipOff]}
          accessibilityLabel="Clear queue"
        >
          <Text style={[styles.chipText, { color: '#ff8a8a' }]}>Clear</Text>
        </Pressable>
      </View>
    </View>
  );

  const list = (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: embedded ? 0 : 14, paddingBottom: (embedded ? 16 : insets.bottom + 30) + (selecting ? 70 : 0) }}
      keyboardShouldPersistTaps="handled"
    >
      {queue.length === 0 ? (
        <View style={styles.empty}>
          <ListMusic size={34} color="rgba(255,255,255,0.3)" />
          <Text style={styles.emptyTitle}>Your queue is empty</Text>
          <Text style={styles.emptyHint}>Play a song or add tracks with "Play Next" or "Play Later"</Text>
        </View>
      ) : (
        <>
          {playedCount > 0 && (
            <Pressable onPress={() => setShowPlayed((s) => !s)} style={styles.played} accessibilityState={{ expanded: showPlayed }}>
              <History size={16} color="rgba(255,255,255,0.7)" />
              <Text style={styles.playedText}>Played · {playedCount} song{playedCount !== 1 ? 's' : ''}</Text>
              {showPlayed ? <ChevronUp size={16} color="rgba(255,255,255,0.6)" /> : <ChevronDown size={16} color="rgba(255,255,255,0.6)" />}
            </Pressable>
          )}
          {queue.map(renderRow)}

          {queueEnded && !isPlaying && (
            <View style={styles.endcard}>
              <View style={styles.endIcon}><Square size={18} color="#fff" /></View>
              <Text style={styles.endTitle}>That’s the end of your queue</Text>
              <Text style={styles.endBody}>The music stops when your queue ends. Nothing plays that you didn’t pick.</Text>
              <Pressable onPress={playSimilarNow} style={[styles.endGo, { backgroundColor: t.primary }]} accessibilityRole="button">
                <InfinityIcon size={18} color="#fff" /><Text style={styles.endGoText}>Play similar music</Text>
              </Pressable>
              <Pressable
                onPress={() => playQueueIndex(Math.max(0, queue.findIndex((x) => x?.origin?.batchId && x.origin.batchId === lastOrigin?.batchId)))}
                style={styles.endAgain}
                accessibilityRole="button"
              >
                <RotateCcw size={16} color="#fff" />
                <Text style={styles.endAgainText}>{lastOrigin ? `Play ${lastOrigin.name} again` : 'Play your queue again'}</Text>
              </Pressable>
            </View>
          )}

          <View style={styles.end}>
            <View style={styles.endLine} />
            <Text style={styles.endNote}>{endNote}</Text>
            <View style={styles.endLine} />
          </View>
        </>
      )}
    </ScrollView>
  );

  const overlays = (
    <>
      {selecting && (
        <View style={[styles.selectBar, { bottom: embedded ? 8 : insets.bottom + 10, backgroundColor: mix(t.primary, '#14151b', 0.86) }]} accessibilityRole="toolbar">
          <Pressable
            onPress={() => { if (selected.size) { moveQueueItemsNext([...selected]); exitSelect(); } }}
            disabled={selected.size === 0}
            style={[styles.selectNext, { backgroundColor: t.primary }, selected.size === 0 && styles.chipOff]}
          >
            <ListStart size={17} color="#fff" /><Text style={styles.selectText}>Play next</Text>
          </Pressable>
          <Pressable
            onPress={() => { if (selected.size) { removeQueueItems([...selected]); exitSelect(); } }}
            disabled={selected.size === 0}
            style={[styles.selectRemove, selected.size === 0 && styles.chipOff]}
          >
            <Trash2 size={16} color="#fff" /><Text style={styles.selectText}>Remove{selected.size > 0 ? ` ${selected.size}` : ''}</Text>
          </Pressable>
        </View>
      )}

      {/* Reorder actions for one row */}
      <Modal visible={!!moveTrack && moveFor != null} transparent animationType="fade" onRequestClose={() => setMoveFor(null)} statusBarTranslucent>
        <Pressable style={styles.moveBackdrop} onPress={() => setMoveFor(null)}>
          {moveTrack && moveFor != null && (
            <View style={[styles.moveCard, { backgroundColor: mix(t.primary, '#14151b', 0.9), paddingBottom: insets.bottom + 12 }]}>
              <Text style={styles.moveTitle} numberOfLines={1}>{moveTrack.title}</Text>
              <Pressable style={styles.menuItem} disabled={moveFor === 0} onPress={() => { moveQueueItem(moveFor, moveFor - 1); setMoveFor(null); }}>
                <ArrowUp size={16} color={moveFor === 0 ? 'rgba(255,255,255,0.3)' : '#fff'} /><Text style={styles.menuText}>Move up</Text>
              </Pressable>
              <Pressable style={styles.menuItem} disabled={moveFor >= queue.length - 1} onPress={() => { moveQueueItem(moveFor, moveFor + 1); setMoveFor(null); }}>
                <ArrowDown size={16} color={moveFor >= queue.length - 1 ? 'rgba(255,255,255,0.3)' : '#fff'} /><Text style={styles.menuText}>Move down</Text>
              </Pressable>
              {(moveFor > currentIndex + 1 || moveFor < currentIndex) && (
                <Pressable style={styles.menuItem} onPress={() => { moveQueueItemsNext([moveTrack.qid]); setMoveFor(null); }}>
                  <CornerDownRight size={16} color="#fff" /><Text style={styles.menuText}>Play next</Text>
                </Pressable>
              )}
              <Pressable style={styles.menuItem} onPress={() => { removeQueueItems([moveTrack.qid]); setMoveFor(null); }}>
                <Trash2 size={16} color="#ff8a8a" /><Text style={[styles.menuText, { color: '#ff8a8a' }]}>Remove from queue</Text>
              </Pressable>
            </View>
          )}
        </Pressable>
      </Modal>

      <Modal visible={saveOpen} transparent animationType="fade" onRequestClose={() => !saving && setSaveOpen(false)} statusBarTranslucent>
        <Pressable style={[styles.moveBackdrop, { justifyContent: 'center' }]} onPress={() => !saving && setSaveOpen(false)}>
          <Pressable style={[styles.saveCard, { backgroundColor: mix(t.primary, '#14151b', 0.9) }]}>
            <Text style={styles.moveTitle}>Save Queue as Playlist</Text>
            <TextInput
              value={saveName}
              onChangeText={setSaveName}
              placeholder="Playlist name"
              placeholderTextColor="rgba(255,255,255,0.35)"
              autoFocus
              maxLength={100}
              style={styles.input}
              onSubmitEditing={handleSave}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <Pressable onPress={() => { setSaveOpen(false); setSaveName(''); }} style={styles.confirmCancel}><Text style={styles.confirmCancelText}>Cancel</Text></Pressable>
              <Pressable onPress={handleSave} disabled={!saveName.trim() || saving} style={[styles.confirmGo, { backgroundColor: t.primary }, (!saveName.trim() || saving) && { opacity: 0.5 }]}>
                <Text style={styles.confirmGoText}>{saving ? 'Saving...' : 'Save'}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );

  // ── Embedded in Now Playing ──
  if (embedded) {
    return (
      <View style={{ flex: 1 }}>
        {!hideModes && (
          <View style={styles.modes}>
            <Pressable onPress={toggleShuffle} disabled={queue.length < 2} style={[styles.chip, isShuffled && styles.chipOn, queue.length < 2 && styles.chipOff]} accessibilityState={{ selected: isShuffled }}>
              <Shuffle size={14} color={isShuffled ? '#0b0c10' : '#fff'} /><Text style={[styles.chipText, isShuffled && { color: '#0b0c10' }]}>Shuffle</Text>
            </Pressable>
            <Pressable onPress={cycleRepeat} style={[styles.chip, repeatMode !== 'off' && styles.chipOn]} accessibilityLabel={repeatTitle}>
              {repeatMode === 'one' ? <Repeat1 size={14} color="#0b0c10" /> : <Repeat size={14} color={repeatMode !== 'off' ? '#0b0c10' : '#fff'} />}
              <Text style={[styles.chipText, repeatMode !== 'off' && { color: '#0b0c10' }]}>{repeatMode === 'one' ? 'Repeat one' : 'Repeat'}</Text>
            </Pressable>
          </View>
        )}
        {!!timeLeft && <Text style={styles.embeddedLeft}>{queue.length} song{queue.length !== 1 ? 's' : ''} · {timeLeft} left</Text>}
        {sectionHead}
        {list}
        {overlays}
      </View>
    );
  }

  // ── The drawer ──
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.container, { backgroundColor: mix(t.primary, '#08090d', 0.94), paddingTop: insets.top + 6 }]}>
        <View style={styles.header}>
          <Pressable onPress={onClose} style={styles.iconBtn} accessibilityLabel="Close queue"><ChevronDown size={22} color="#fff" /></Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={styles.h3}>Queue</Text>
            <Text style={styles.sub}>
              {queue.length} song{queue.length !== 1 ? 's' : ''}{timeLeft ? ` · ${timeLeft} left` : ''}
            </Text>
          </View>
          <View style={[styles.avatar, { backgroundColor: t.soft }]}>
            {avatarUrl ? <Image source={{ uri: avatarUrl }} style={styles.avatarImg} /> : initial ? <Text style={styles.avatarText}>{initial}</Text> : <User size={18} color="#fff" />}
          </View>
        </View>

        {nowPlaying && (
          <View style={styles.now}>
            {artOf(nowPlaying) && <Image source={{ uri: artOf(nowPlaying)! }} style={StyleSheet.absoluteFill} blurRadius={30} />}
            <LinearGradient colors={['rgba(8,9,13,0.55)', 'rgba(8,9,13,0.92)']} style={StyleSheet.absoluteFill} />
            <View style={styles.nowTop}>
              {artOf(nowPlaying) ? <Image source={{ uri: artOf(nowPlaying)! }} style={styles.nowArt} /> : <View style={[styles.nowArt, { backgroundColor: t.soft }]} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.nowKicker, { color: t.textAccent }]}>Now playing</Text>
                <Text style={styles.nowTitle} numberOfLines={1}>{nowPlaying.title || 'Untitled'}</Text>
                <Text style={styles.nowArtist} numberOfLines={1}>{nowPlaying.artist || 'Unknown'}</Text>
                {nowPlaying.origin?.type === 'playlist' && (
                  <Pressable onPress={() => openPlaylist(nowPlaying.origin?.playlistId)} style={styles.playingFrom}>
                    <Text style={styles.playingFromK}>Playing from</Text>
                    <Text style={styles.playingFromName} numberOfLines={1}>{nowPlaying.origin.name}</Text>
                  </Pressable>
                )}
              </View>
            </View>

            <View style={styles.seek} onLayout={(e) => { barWidth.current = e.nativeEvent.layout.width || 1; }} {...seekPan.panHandlers}>
              <View style={styles.seekBar}>
                <View style={[styles.seekFill, { width: `${progress * 100}%`, backgroundColor: t.primary2 }]} />
                <View style={[styles.seekKnob, { left: `${progress * 100}%` }]} />
              </View>
            </View>
            <View style={styles.seekTimes}>
              <Text style={styles.time}>{fmtClock(elapsed)}</Text>
              <Text style={styles.time}>-{fmtClock(Math.max(0, duration - elapsed))}</Text>
            </View>

            <View style={styles.transport}>
              <Pressable onPress={toggleShuffle} style={styles.tbtn} accessibilityLabel={isShuffled ? 'Shuffle on' : 'Shuffle off'} accessibilityState={{ selected: isShuffled }}>
                <Shuffle size={18} color={isShuffled ? t.primary2 : 'rgba(255,255,255,0.6)'} />
              </Pressable>
              <Pressable onPress={prev} style={styles.tbtn} accessibilityLabel="Previous"><SkipBack size={22} color="#fff" fill="#fff" /></Pressable>
              <Pressable onPress={togglePlayPause} style={[styles.play, { backgroundColor: '#fff' }]} accessibilityLabel={isPlaying ? 'Pause' : 'Play'}>
                {isPlaying ? <PauseGlyph size={26} color="#0b0c10" /> : <PlayGlyph size={26} color="#0b0c10" />}
              </Pressable>
              <Pressable onPress={next} style={styles.tbtn} accessibilityLabel="Next"><SkipForward size={22} color="#fff" fill="#fff" /></Pressable>
              <Pressable onPress={cycleRepeat} style={styles.tbtn} accessibilityLabel={repeatTitle}>
                {repeatMode === 'one' ? <Repeat1 size={18} color={t.primary2} /> : <Repeat size={18} color={repeatMode === 'all' ? t.primary2 : 'rgba(255,255,255,0.6)'} />}
              </Pressable>
            </View>
          </View>
        )}

        {sectionHead}
        {list}
        {overlays}
        <FeedbackToasts onlyAndroid />
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 10 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  h3: { color: '#fff', fontSize: 17, fontWeight: '700' },
  sub: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginTop: 1 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImg: { width: 36, height: 36 },
  avatarText: { color: '#fff', fontWeight: '700' },
  now: { marginHorizontal: 14, borderRadius: 20, overflow: 'hidden', padding: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  nowTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  nowArt: { width: 76, height: 76, borderRadius: 12 },
  nowKicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  nowTitle: { color: '#fff', fontSize: 18, fontWeight: '700', marginTop: 2 },
  nowArtist: { color: 'rgba(255,255,255,0.65)', fontSize: 14, marginTop: 1 },
  playingFrom: { flexDirection: 'row', gap: 5, marginTop: 4, alignItems: 'center' },
  playingFromK: { color: 'rgba(255,255,255,0.45)', fontSize: 11.5 },
  playingFromName: { color: '#fff', fontSize: 11.5, fontWeight: '700', flexShrink: 1 },
  seek: { height: 26, justifyContent: 'center', marginTop: 14 },
  seekBar: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.15)' },
  seekFill: { height: 4, borderRadius: 2 },
  seekKnob: { position: 'absolute', top: -5, width: 14, height: 14, borderRadius: 7, marginLeft: -7, backgroundColor: '#fff' },
  seekTimes: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { color: 'rgba(255,255,255,0.5)', fontSize: 11.5, fontVariant: ['tabular-nums'] },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, paddingHorizontal: 6 },
  tbtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  play: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },

  modes: { flexDirection: 'row', gap: 8, paddingTop: 6 },
  embeddedLeft: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, fontWeight: '600', marginTop: 8 },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12, paddingBottom: 8, paddingHorizontal: 4, gap: 8 },
  sectionLabel: { color: '#fff', fontSize: 15, fontWeight: '700' },
  count: { color: 'rgba(255,255,255,0.5)', fontSize: 13, fontWeight: '600' },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.09)' },
  chipOn: { backgroundColor: '#fff' },
  chipOff: { opacity: 0.4 },
  chipDanger: { backgroundColor: 'rgba(255,90,90,0.12)' },
  chipText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },

  played: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 11, paddingHorizontal: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)', marginBottom: 6 },
  playedText: { flex: 1, color: 'rgba(255,255,255,0.8)', fontSize: 13.5, fontWeight: '600' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 8 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.2)' },
  dividerText: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },

  railed: { borderLeftWidth: 2, marginLeft: 2, paddingLeft: 6 },
  railFirst: { borderTopLeftRadius: 6, marginTop: 6 },
  railLast: { borderBottomLeftRadius: 6, marginBottom: 6 },
  groupLabel: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  groupLink: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  groupCover: { width: 18, height: 18, borderRadius: 4 },
  groupCoverEmpty: { backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  groupFrom: { color: 'rgba(255,255,255,0.45)', fontSize: 12 },
  groupName: { color: '#fff', fontSize: 12.5, fontWeight: '700', flexShrink: 1 },
  groupCount: { color: 'rgba(255,255,255,0.45)', fontSize: 12, fontWeight: '600' },
  groupRemove: { flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 'auto', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)' },
  groupRemoveText: { color: 'rgba(255,255,255,0.7)', fontSize: 11.5, fontWeight: '600' },

  swipeWrap: { marginBottom: 2, borderRadius: 12, overflow: 'hidden' },
  swipeRemove: { position: 'absolute', right: 0, top: 0, bottom: 0, width: SWIPE_REVEAL, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: '#d63a3a' },
  swipeRemoveText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
  grip: { width: 24, alignItems: 'center', justifyContent: 'center', height: 40 },
  check: { width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: 'rgba(255,255,255,0.45)', alignItems: 'center', justifyContent: 'center' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 14 },
  bar: { width: 3, borderRadius: 1.5 },
  art: { width: 44, height: 44, borderRadius: 8 },
  title: { color: '#fff', fontSize: 14.5, fontWeight: '600' },
  artist: { color: 'rgba(255,255,255,0.5)', fontSize: 12.5, marginTop: 1 },
  mixTag: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  mixTagText: { color: 'rgba(255,255,255,0.6)', fontSize: 11.5, fontWeight: '600', flexShrink: 1 },
  duration: { color: 'rgba(255,255,255,0.45)', fontSize: 12, fontVariant: ['tabular-nums'], paddingHorizontal: 4 },

  confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  confirmQ: { color: '#fff', fontSize: 13, fontWeight: '600', flexShrink: 1 },
  confirmCancel: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  confirmCancelText: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '600' },
  confirmGo: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: '#d63a3a' },
  confirmGoText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },

  empty: { alignItems: 'center', paddingVertical: 48, gap: 8 },
  emptyTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  emptyHint: { color: 'rgba(255,255,255,0.5)', fontSize: 13, textAlign: 'center', paddingHorizontal: 30 },

  endcard: { marginTop: 14, padding: 18, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', gap: 8 },
  endIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  endTitle: { color: '#fff', fontSize: 16, fontWeight: '800', textAlign: 'center' },
  endBody: { color: 'rgba(255,255,255,0.65)', fontSize: 13, lineHeight: 18, textAlign: 'center' },
  endGo: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 14, marginTop: 4, alignSelf: 'stretch', justifyContent: 'center' },
  endGoText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  endAgain: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 10 },
  endAgainText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  end: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18, marginBottom: 6 },
  endLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.18)' },
  endNote: { color: 'rgba(255,255,255,0.45)', fontSize: 11.5, fontWeight: '600', textAlign: 'center', flexShrink: 1 },

  selectBar: { position: 'absolute', left: 10, right: 10, flexDirection: 'row', gap: 8, padding: 8, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)' },
  selectNext: { flex: 1, height: 44, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  selectRemove: { flex: 1, height: 44, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#d63a3a' },
  selectText: { color: '#fff', fontSize: 14, fontWeight: '800' },

  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  menuText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  moveBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  moveCard: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 14, paddingHorizontal: 8 },
  moveTitle: { color: '#fff', fontSize: 16, fontWeight: '700', paddingHorizontal: 14, paddingBottom: 6 },
  saveCard: { marginHorizontal: 20, borderRadius: 20, padding: 18 },
  input: { color: '#fff', fontSize: 15, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', marginTop: 10 },
});

export default QueuePanel;
