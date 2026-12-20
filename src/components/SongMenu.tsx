// src/components/SongMenu.tsx — mobile port of web src/SongMenu.jsx.
//
// The "⋮" menu on song cards (any list can use it), as a bottom sheet with
// the song at the top:
//   Play next        → after the song that's playing   (playNext)
//   Add to queue     → at the end of the queue          (playLater)
//   Save to playlist → PlaylistWizard
//   Pin to top four  → the listener profile's Top four
//   Download         → DownloadModal (free, owned or buy)
//   Share            → the phone's share sheet
//   Go to song / Go to artist
//   + page-only extraActions (e.g. the owner's "Remove from playlist")
//
// One SongMenu per screen: cards call onMenu(song) (from the ⋮ button, or a
// long-press via songMenuLongPress), the screen renders
//   {menuSong && <SongMenu key={menuKey} song={menuSong} onClose={() => setMenuSong(null)} … />}
// and onClose fires once the whole flow is over (including the playlist or
// download window, if one opened).
import React, { useCallback, useRef, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';
import { usePlayer } from '../context/PlayerContext';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import axiosInstance from '../services/axiosInstance';
import { openScreen } from '../navigation/navigationRef';
import { nameOf } from '../utils/displayName';
import { shareUrl } from '../utils/shareLink';
import { buildUrl } from '../utils/buildUrl';
import { useUnisTheme, mix } from '../theme/unisTheme';
import PlaylistWizard from './PlaylistWizard';
import DownloadModal from './DownloadModal';

const quoted = (title?: string) => (title ? `“${title}”` : 'Song');

/** Demo cards (shown only when a feed can't load) have nothing real behind them. */
export const hasSongMenu = (song: any): boolean => Boolean(song?.id) && !String(song.id).startsWith('dummy');

/** Long-press props for a card's Pressable: opens the menu with a tick. */
export function songMenuLongPress(song: any, onMenu?: (song: any) => void) {
  if (!onMenu || !hasSongMenu(song)) return {};
  return {
    delayLongPress: 480,
    onLongPress: () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      onMenu(song);
    },
  };
}

const Icon: React.FC<{ children: React.ReactNode; color: string }> = ({ children, color }) => (
  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </Svg>
);

/** The ⋮ glyph for card buttons. */
export const KebabIcon: React.FC<{ color?: string; size?: number }> = ({ color = '#fff', size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Circle cx={12} cy={5} r={1.9} fill={color} />
    <Circle cx={12} cy={12} r={1.9} fill={color} />
    <Circle cx={12} cy={19} r={1.9} fill={color} />
  </Svg>
);

export interface SongMenuAction {
  key: string;
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  onSelect?: (song: any) => void;
}

interface Props {
  song: any;
  onClose: () => void;
  /** Used when nothing is queued yet, so "Play next" just plays. */
  onPlayNow?: (song: any) => void;
  isGuest?: boolean;
  /** Opens the sign-up prompt (guests can't save or download). */
  onRequireAccount?: () => void;
  /** Tags songs sent to the queue (e.g. "from this playlist"). */
  queueOrigin?: any;
  /** Adds "Go to artist" (playlist and release rows). */
  showArtist?: boolean;
  extraActions?: SongMenuAction[];
  /** 'playlist' opens straight to "Save to playlist". Guests always start on the menu. */
  initialView?: 'menu' | 'playlist';
}

export default function SongMenu({
  song, onClose, onPlayNow, isGuest = false, onRequireAccount, queueOrigin = null,
  showArtist = false, extraActions = [], initialView = 'menu',
}: Props) {
  const insets = useSafeAreaInsets();
  const t = useUnisTheme();
  const { queue, playNext, playLater } = usePlayer();
  const feedback = useFeedback();
  const [view, setView] = useState<'menu' | 'playlist' | 'download'>(initialView === 'playlist' && !isGuest ? 'playlist' : 'menu');
  const closedRef = useRef(false);
  const isSong = (song?.type || 'song') === 'song';

  const finish = useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    onClose?.();
  }, [onClose]);

  if (!song) return null;

  const artistName = nameOf(song.artistData) || song.artist || song.artistName || '';

  // ── Actions ──
  const handlePlayNext = () => {
    if (!queue.length) {
      onPlayNow?.(song);
      feedback.success(`Playing ${quoted(song.title)}`);
    } else {
      playNext(song, queueOrigin); // the player confirms with a toast
    }
    finish();
  };
  const handleAddToQueue = () => {
    if (!queue.length) {
      onPlayNow?.(song);
      feedback.success(`Playing ${quoted(song.title)}`);
    } else {
      playLater(song, queueOrigin);
    }
    finish();
  };
  const handlePlaylist = () => {
    if (isGuest) { finish(); onRequireAccount?.(); return; }
    setView('playlist');
  };
  const handlePin = async () => {
    if (isGuest) { finish(); onRequireAccount?.(); return; }
    finish();
    try {
      const res = await axiosInstance.post(`/v1/users/me/top-four/${song.id}`);
      feedback.success(res.data?.already
        ? `${quoted(song.title)} is already in your top four`
        : `Pinned ${quoted(song.title)} to your top four`, { id: 'top-four' });
    } catch (err) {
      feedback.error(errorMessage(err, "Couldn't pin that song. Try again."), { id: 'top-four' });
    }
  };
  const handleDownload = () => {
    if (isGuest) { finish(); onRequireAccount?.(); return; }
    setView('download');
  };
  const handleShare = async () => {
    finish();
    try {
      const url = await shareUrl(isSong ? 'song' : 'video', song.id);
      const by = artistName ? ` by ${artistName}` : '';
      await Share.share({ message: `${song.title || 'Listen'}${by} on Unis ${url}`, url });
    } catch (err) {
      console.error('Share failed:', err);
    }
  };
  const handleGoToSong = () => {
    finish();
    if (isSong) openScreen('Song', { songId: song.id });
    else openScreen('Video', { videoId: song.id });
  };
  const handleGoToArtist = () => {
    finish();
    openScreen('Artist', { artistId: song.artistId });
  };

  // ── Child windows (the menu itself is gone by now) ──
  if (view === 'playlist') {
    return <PlaylistWizard open selectedTrack={song} onClose={finish} />;
  }
  if (view === 'download') {
    return (
      <DownloadModal
        isOpen
        onClose={finish}
        song={{
          id: song.id,
          title: song.title || 'Untitled',
          artist: artistName || 'Unknown Artist',
          artworkUrl: song.artworkUrl || song.artwork,
          fileName: `${artistName || 'Unknown Artist'} - ${song.title || 'Track'}.mp3`,
        }}
      />
    );
  }

  const ic = '#fff';
  type Item = { key: string; label: string; icon: React.ReactNode; danger?: boolean; onPress: () => void } | 'divider' | false | undefined | '';
  const items: Item[] = [
    { key: 'next', label: 'Play next', onPress: handlePlayNext, icon: <Icon color={ic}><Path d="M4 5.5l6 4-6 4z" fill={ic} stroke="none" /><Path d="M13 7h7M13 12h7M4 17.5h16" /></Icon> },
    { key: 'queue', label: 'Add to queue', onPress: handleAddToQueue, icon: <Icon color={ic}><Path d="M4 6h12M4 11h12M4 16h7" /><Path d="M18 14v6M15 17h6" /></Icon> },
    'divider',
    isSong && { key: 'playlist', label: 'Save to playlist', onPress: handlePlaylist, icon: <Icon color={ic}><Path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V4.5a1 1 0 0 1 1-1z" /></Icon> },
    isSong && { key: 'pin', label: 'Pin to your top four', onPress: handlePin, icon: <Icon color={ic}><Path d="M9 4h6l-1 5 3 3H7l3-3z" /><Path d="M12 12v8" /></Icon> },
    isSong && { key: 'download', label: 'Download', onPress: handleDownload, icon: <Icon color={ic}><Path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" /></Icon> },
    { key: 'share', label: 'Share', onPress: handleShare, icon: <Icon color={ic}><Path d="M14 5l6 6-6 6" /><Path d="M20 11H11a7 7 0 0 0-7 7v1" /></Icon> },
    { key: 'song', label: isSong ? 'Go to song' : 'Go to video', onPress: handleGoToSong, icon: <Icon color={ic}><Path d="M13.6 17V4.2c3 .4 5 2 5.6 4.6" /><Ellipse cx={10.3} cy={17.2} rx={3.3} ry={2.7} /></Icon> },
    showArtist && song.artistId && { key: 'artist', label: 'Go to artist', onPress: handleGoToArtist, icon: <Icon color={ic}><Circle cx={12} cy={8} r={3.6} /><Path d="M4.8 20c.9-3.6 3.8-5.6 7.2-5.6s6.3 2 7.2 5.6" /></Icon> },
    ...(extraActions.length ? ['divider' as const] : []),
    ...extraActions.map((a) => ({
      key: a.key, label: a.label, icon: a.icon, danger: a.danger,
      onPress: () => { finish(); a.onSelect?.(song); },
    })),
  ];

  const artwork = buildUrl(song.artworkUrl || song.artwork) || null;
  const surface = mix(t.primary, '#0d0e13', 0.82);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={finish} statusBarTranslucent>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={finish} accessibilityLabel="Close menu" />
        <View style={[styles.sheet, { backgroundColor: surface, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.grab} />
          <View style={styles.head}>
            {artwork ? <Image source={{ uri: artwork }} style={styles.art} /> : <View style={[styles.art, { backgroundColor: t.soft }]} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={1}>{song.title}</Text>
              {!!artistName && <Text style={styles.artist} numberOfLines={1}>{artistName}</Text>}
            </View>
          </View>
          <ScrollView style={{ maxHeight: 460 }} accessibilityRole="menu" accessibilityLabel={`Options for ${song.title || 'this song'}`}>
            {items.map((item, i) => {
              if (!item) return null;
              if (item === 'divider') return <View key={`d${i}`} style={styles.divider} />;
              return (
                <Pressable
                  key={item.key}
                  onPress={item.onPress}
                  style={({ pressed }) => [styles.item, pressed && { backgroundColor: 'rgba(255,255,255,0.08)' }]}
                  accessibilityRole="menuitem"
                >
                  <View style={styles.icon}>{item.icon}</View>
                  <Text style={[styles.label, item.danger && { color: '#ff8a8a' }]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable onPress={finish} style={styles.cancel} accessibilityRole="button">
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(3,4,8,0.6)' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 10, paddingTop: 8 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', marginBottom: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.14)', marginBottom: 4 },
  art: { width: 48, height: 48, borderRadius: 10 },
  title: { color: '#fff', fontSize: 16, fontWeight: '700' },
  artist: { color: 'rgba(255,255,255,0.65)', fontSize: 13.5, marginTop: 2 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.14)', marginVertical: 4, marginHorizontal: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50, paddingHorizontal: 10, borderRadius: 12 },
  icon: { width: 24, alignItems: 'center' },
  label: { color: '#fff', fontSize: 15.5, fontWeight: '600' },
  cancel: { marginTop: 6, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  cancelText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
