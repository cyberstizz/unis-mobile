// src/components/DayOnes.tsx — mobile port of web src/components/DayOnes.jsx.
//
// Day ones: the First fans and Top fans card on every song screen.
//   First fans  the first ten people whose listen counted (30 s) after release
//   Top fans    the ten who played it most (up to 10 plays a day count)
// The server decides who can appear (adults with a public profile and "Show
// me on fan lists" on, never the artist or their team). Play counts never
// reach the screen, only ranks. "me" says where the viewer stands; ranks past
// 10 are shown to them alone. Five rows, then "Show all 10". If the lists
// fail to load the card hides itself.
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Modal, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { shareUrl } from '../utils/shareLink';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix } from '../theme/unisTheme';

const AVATAR_COLORS = ['#7a3df0', '#e2524b', '#1f8a70', '#c98a14', '#2f6fd6', '#b23a8c', '#4a7a1f', '#d0632a', '#3a8fb0', '#8a5cd0'];
const avatarColor = (id = '') => {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) % 997;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
};
const initials = (name = '') => name.replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || '?';

const Dots = () => (
  <Svg width={17} height={17} viewBox="0 0 24 24"><Circle cx={5} cy={12} r={2} fill="rgba(255,255,255,0.7)" /><Circle cx={12} cy={12} r={2} fill="rgba(255,255,255,0.7)" /><Circle cx={19} cy={12} r={2} fill="rgba(255,255,255,0.7)" /></Svg>
);
const Info = () => (
  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth={2} strokeLinecap="round"><Circle cx={12} cy={12} r={9} /><Path d="M12 11v5M12 8h.01" /></Svg>
);
const Cup: React.FC<{ color: string }> = ({ color }) => (
  <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><Path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /></Svg>
);

const Avatar: React.FC<{ fan: any }> = ({ fan }) => {
  const [broken, setBroken] = useState(false);
  const src = fan.photoUrl && !broken ? buildUrl(fan.photoUrl) : null;
  return src
    ? <Image source={{ uri: src }} style={styles.avatar} onError={() => setBroken(true)} />
    : <View style={[styles.avatar, { backgroundColor: avatarColor(String(fan.userId)), alignItems: 'center', justifyContent: 'center' }]}><Text style={styles.initials}>{initials(fan.username)}</Text></View>;
};

interface Props { songId: string; songTitle: string; artistName?: string; userId?: string | null; onPlay?: () => void }

export default function DayOnes({ songId, songTitle, artistName, userId, onPlay }: Props) {
  const t = useUnisTheme();
  const feedback = useFeedback();
  const [data, setData] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<'first' | 'top'>('first');
  const [allOpen, setAllOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await axiosInstance.get(`/v1/media/song/${songId}/fans`);
      setData(res.data);
      setFailed(false);
    } catch (err: any) {
      console.warn('[DayOnes] action=load status=fail song=', songId, err?.message);
      setFailed(true);
    }
  }, [songId]);

  useEffect(() => { setData(null); setTab('first'); setAllOpen(false); load(); }, [load, userId]);

  if (failed) return null;

  const first = tab === 'first';
  const rows: any[] = data ? (first ? data.first : data.top) || [] : [];
  const me = data?.me || null;
  const myRank = me?.status === 'listed' ? (first ? me.firstRank : me.topRank) : null;
  const win = data?.firstWin;
  const calledItTitle = win ? `Heard it before it won${win.place ? ` ${win.place}’s` : ''}${win.interval ? ` ${String(win.interval).toLowerCase()}` : ''} race` : '';
  const accent = mix(t.primary, '#ffffff', 0.45);

  const share = async () => {
    setMenuFor(null);
    if (!myRank) return;
    const by = artistName ? ` by ${artistName}` : '';
    const text = first ? `I was Fan #${myRank} of “${songTitle}”${by} on Unis` : `I’m #${myRank} on Top fans of “${songTitle}”${by} on Unis`;
    const url = await shareUrl('song', songId);
    try { await Share.share({ message: `${text}: ${url}`, url }); } catch { /* dismissed */ }
  };

  const setHidden = async (hidden: boolean) => {
    setMenuFor(null);
    setBusy(true);
    try {
      await axiosInstance({ method: hidden ? 'post' : 'delete', url: `/v1/media/song/${songId}/fans/me/hidden` });
      await load();
      if (hidden) feedback.info('You’re off this song’s fan lists', { action: { label: 'Undo', onClick: () => setHidden(false) } });
      else feedback.success('You’re back on this song’s fan lists');
    } catch (err) {
      feedback.error(errorMessage(err, 'That didn’t save. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const removeFan = async (fan: any) => {
    setMenuFor(null);
    setBusy(true);
    try {
      await axiosInstance.post(`/v1/media/song/${songId}/fans/${fan.userId}/remove`);
      await load();
      feedback.success(`${fan.username} is off this song’s fan lists`);
    } catch (err) {
      feedback.error(errorMessage(err, 'That didn’t save. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  let foot: { text: string; link?: { label: string; screen: string }; action?: { label: string; primary?: boolean; onPress: () => void } } | null = null;
  if (data) {
    const status = me?.status;
    if (!userId) foot = { text: 'See where you stand.' };
    else if (status === 'listed' && myRank) {
      foot = myRank <= 10
        ? { text: first ? `You’re Fan #${myRank}.` : `You’re #${myRank} on Top fans.`, action: { label: 'Share my spot', primary: true, onPress: share } }
        : { text: first ? `You’re #${myRank} in First fans. Only you can see this.` : `You’re #${myRank} in Top fans. Only you can see this.` };
    } else if (status === 'artist') foot = { text: 'You made this, so you’re not on your own lists. Neither is your team.' };
    else if (status === 'private') foot = { text: 'Your profile is private, so you’re not shown on fan lists.', link: { label: 'Settings', screen: 'Settings' } };
    else if (status === 'minor') foot = { text: 'Fan lists show listeners 18 and over. Your listening still counts for the song.' };
    else if (status === 'off') foot = { text: 'You’re hidden from every fan list. Only you see this.', link: { label: 'Settings', screen: 'Settings' } };
    else if (status === 'hidden') foot = { text: 'You took yourself off this song’s lists. Only you see this.', action: { label: 'Show me again', onPress: () => setHidden(false) } };
    else if (status === 'unlisted') foot = { text: 'You’re not shown on this song’s lists.' };
    else if (rows.length > 0) {
      foot = { text: first && data.spotsLeft > 0 ? `${data.spotsLeft} ${data.spotsLeft === 1 ? 'spot' : 'spots'} left. Listen for 30 seconds to take one.` : 'Listen for 30 seconds to get on the list.' };
    }
  }

  const shownRows = allOpen ? rows : rows.slice(0, 5);
  const menuFan = menuFor ? rows.find((r) => r.userId === menuFor) : null;
  const menuIsMe = !!menuFan && !!userId && String(menuFan.userId) === String(userId);

  return (
    <View style={styles.card} accessibilityLabel="Day ones">
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">Day ones</Text>
        <Pressable onPress={() => setInfoOpen((v) => !v)} hitSlop={8} accessibilityLabel="How Day ones work" accessibilityState={{ expanded: infoOpen }}><Info /></Pressable>
        <View style={styles.tabs} accessibilityRole="tablist">
          {(['first', 'top'] as const).map((k) => (
            <Pressable key={k} onPress={() => { setTab(k); setMenuFor(null); }} style={[styles.tab, tab === k && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
              <Text style={[styles.tabText, tab === k && styles.tabTextOn]}>{k === 'first' ? 'First fans' : 'Top fans'}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {infoOpen && (
        <View style={styles.info}>
          <Text style={styles.infoText}><Text style={styles.b}>First fans</Text> are the first ten people whose listen counted (30 seconds) after release.</Text>
          <Text style={styles.infoText}><Text style={styles.b}>Top fans</Text> played it most. Up to 10 plays a day count, so nobody can loop their way to #1.</Text>
          <Text style={styles.infoText}>Play counts stay private. Only adults with a public profile appear, and you can take yourself off any time.</Text>
        </View>
      )}

      <Text style={styles.sub}>{first ? 'The first ten people to give it a real listen after release.' : 'The ten who’ve played it most. Plays stay private; only the rank shows.'}</Text>

      {!data ? (
        <View style={{ gap: 8 }}>{[0, 1, 2, 3, 4].map((i) => <View key={i} style={styles.ghost} />)}</View>
      ) : rows.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>No day ones yet.</Text>
          <Text style={styles.emptyText}>Listen for 30 seconds and you’re Fan #1. The first ten names show on this song.</Text>
          {onPlay && <Pressable onPress={onPlay} style={[styles.btn, { backgroundColor: t.primary }]}><Text style={styles.btnText}>Play it first</Text></Pressable>}
        </View>
      ) : (
        <>
          {shownRows.map((fan) => {
            const isMe = !!userId && String(fan.userId) === String(userId);
            const canRemove = data.canManage && !isMe;
            const meta = first
              ? [fan.day ? `Day ${fan.day}` : null, fan.area].filter(Boolean).join(' · ')
              : [fan.area, fan.day ? `fan since Day ${fan.day}` : null].filter(Boolean).join(' · ');
            return (
              <View key={fan.userId} style={[styles.row, isMe && { backgroundColor: t.soft }]}>
                <Text style={[styles.rank, fan.rank === 1 && { color: accent }]}>{fan.rank}</Text>
                <Avatar fan={fan} />
                <Pressable onPress={() => openScreen('Listener', { userId: fan.userId })} style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name} numberOfLines={1}>{isMe ? 'You' : fan.username}</Text>
                  {!!meta && <Text style={styles.meta} numberOfLines={1}>{meta}</Text>}
                </Pressable>
                {first && fan.calledIt && (
                  <View style={[styles.called, { borderColor: accent }]} accessibilityLabel={`Called it (${calledItTitle})`}>
                    <Cup color={accent} /><Text style={[styles.calledText, { color: accent }]}>Called it</Text>
                  </View>
                )}
                {(isMe || canRemove) && (
                  <Pressable onPress={() => setMenuFor(fan.userId)} disabled={busy} hitSlop={8} style={styles.dots} accessibilityLabel={isMe ? 'More for my spot' : `Options for ${fan.username}`}>
                    <Dots />
                  </Pressable>
                )}
              </View>
            );
          })}
          {rows.length > 5 && (
            <Pressable onPress={() => setAllOpen((v) => !v)} style={styles.more} accessibilityState={{ expanded: allOpen }}>
              <Text style={styles.moreText}>{allOpen ? 'Show top 5' : `Show all ${rows.length}`}</Text>
            </Pressable>
          )}
        </>
      )}

      {foot && (
        <View style={styles.foot}>
          <Text style={styles.footText}>{foot.text}</Text>
          {foot.link && <Pressable onPress={() => openScreen(foot!.link!.screen)}><Text style={[styles.link, { color: accent }]}>{foot.link.label}</Text></Pressable>}
          {foot.action && (
            <Pressable onPress={foot.action.onPress} disabled={busy} style={[styles.btn, foot.action.primary && { backgroundColor: t.primary }]}>
              <Text style={styles.btnText}>{foot.action.label}</Text>
            </Pressable>
          )}
        </View>
      )}

      <Modal visible={!!menuFan} transparent animationType="fade" onRequestClose={() => setMenuFor(null)} statusBarTranslucent>
        <Pressable style={styles.menuBackdrop} onPress={() => setMenuFor(null)}>
          <View style={styles.menu}>
            {menuIsMe ? (
              <>
                <Pressable onPress={share} style={styles.menuItem}><Text style={styles.menuText}>Share my spot</Text></Pressable>
                <Pressable onPress={() => setHidden(true)} style={styles.menuItem}><Text style={styles.menuText}>Remove me from this song’s lists</Text></Pressable>
              </>
            ) : menuFan ? (
              <Pressable onPress={() => removeFan(menuFan)} style={styles.menuItem}><Text style={[styles.menuText, { color: '#ff8a8a' }]}>Remove from this song’s lists</Text></Pressable>
            ) : null}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', marginBottom: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { color: '#fff', fontSize: 19, fontWeight: '800' },
  tabs: { flexDirection: 'row', marginLeft: 'auto', padding: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.07)' },
  tab: { paddingHorizontal: 12, height: 30, borderRadius: 999, justifyContent: 'center' },
  tabOn: { backgroundColor: '#fff' },
  tabText: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, fontWeight: '700' },
  tabTextOn: { color: '#07090f' },
  info: { marginTop: 10, padding: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)', gap: 6 },
  infoText: { color: 'rgba(255,255,255,0.78)', fontSize: 13, lineHeight: 18 },
  b: { fontWeight: '800', color: '#fff' },
  sub: { color: 'rgba(255,255,255,0.62)', fontSize: 13, lineHeight: 18, marginTop: 8, marginBottom: 10 },
  ghost: { height: 46, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.05)' },
  empty: { paddingVertical: 8, gap: 6, alignItems: 'flex-start' },
  emptyTitle: { color: '#fff', fontSize: 16, fontWeight: '800' },
  emptyText: { color: 'rgba(255,255,255,0.68)', fontSize: 13.5, lineHeight: 19, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingHorizontal: 6, borderRadius: 10 },
  rank: { width: 20, color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'] },
  avatar: { width: 34, height: 34, borderRadius: 17 },
  initials: { color: '#fff', fontSize: 12, fontWeight: '800' },
  name: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  meta: { color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 1 },
  called: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  calledText: { fontSize: 11, fontWeight: '800' },
  dots: { width: 28, height: 32, alignItems: 'center', justifyContent: 'center' },
  more: { alignSelf: 'flex-start', paddingVertical: 8 },
  moreText: { color: '#fff', fontSize: 13.5, fontWeight: '700', textDecorationLine: 'underline' },
  foot: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.12)' },
  footText: { flex: 1, minWidth: 160, color: 'rgba(255,255,255,0.75)', fontSize: 13.5, lineHeight: 18 },
  link: { fontSize: 13.5, fontWeight: '800' },
  btn: { height: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  btnText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  menuBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  menu: { margin: 12, marginBottom: 32, borderRadius: 18, backgroundColor: '#141a28', paddingVertical: 6 },
  menuItem: { paddingHorizontal: 18, paddingVertical: 15 },
  menuText: { color: '#fff', fontSize: 15.5, fontWeight: '600' },
});
