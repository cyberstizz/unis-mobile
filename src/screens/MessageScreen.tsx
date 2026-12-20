// src/screens/MessageScreen.tsx
// ─────────────────────────────────────────────────────────────
// Inbox — mobile port of web src/MessagePage.jsx (★ Nov 2026 redesign):
//   • header: title + "2 unread · 1 request", round Settings + New buttons
//   • a real search bar at the top (the floating Search pill is gone)
//   • team invites and New releases pinned on top (NewReleasesRow → the list)
//   • requests are a card at the top, not a quiet tab — it opens the Requests
//     view, where each request has Accept / Decline right on the row
//   • filter chips: All · Unread · Artists · Supporters
//   • each row shows the person's area (otherJurisdictionName)
//   • pinned chats: up to 3, private to you; long-press a row → Pin / Unpin
//   • first visit: "Say hi to the artists around you" — this week's top
//     artists in the user's area, each with a Message button
// Earlier passes (Oct 2026, still true):
//   • Active now row (presence from the socket overrides the last fetch)
//   • rows start loading their thread the moment a finger lands
//     (utils/dmThreads.prefetchThread); "now · 2m · 5m" stay live
//   • new messages update the row instantly, then the server confirms
//   • New message (people picker), Message settings
//   • an open thread takes the whole screen (slides in over the inbox)
// One socket connection lives here and feeds the open thread.
//
// Hand-off from a profile/dashboard "Message" button:
//   navigation.navigate('Messages', { compose: { userId, username, photoUrl } })
// { view: 'releases' } opens the New releases list.
// ─────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  LayoutChangeEvent,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import axiosInstance from '../services/axiosInstance';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { useMessagingSocket } from '../hooks/useMessagingSocket';
import { prefetchThread, previewFor } from '../utils/dmThreads';
import { haptic } from '../utils/dmFeedback';
import { emitAppEvent } from '../utils/appEvents';
import { useUnisTheme, rgba } from '../theme/unisTheme';
import { INTERVAL_IDS } from '../utils/IdMappings';
import { setChromeImmersive, useBottomBarLift } from '../utils/bottomBar';
import { openScreen } from '../navigation/navigationRef';
import Svg, { Path } from 'react-native-svg';
import Sheet from '../components/ui/Sheet';
import TeamInviteCards from '../components/TeamInviteCards';
import { NewReleasesRow, NewReleasesView } from '../components/NewReleases';
import {
  ArrowBackIcon, SlidersIcon, ComposeIcon, SearchIcon, CloseIcon, FilterIcon,
  MessagesIcon, NoteIcon, SupportIcon, FindIcon,
} from '../icons/UnisIcons';
import { DmAvatar, VerifiedCheck, relativeTime } from '../components/messages/DmParts';
import MessageThread from '../components/MessageThread';
import MessagePickerSheet, { PickResult } from '../components/MessagePickerSheet';
import MessageSettingsSheet from '../components/MessageSettingsSheet';

const TYPING_TTL_MS = 6000;
const REFRESH_DEBOUNCE_MS = 400;
const TICK_MS = 30000;
const PREVIEW_SUPPORT = 'Sent support';
const PREVIEW_TRACK = 'Shared a track';

const pingUnread = () => emitAppEvent('messages-updated');
const PIN_LIMIT = 3;
const pinTime = (c: any) => { const ts = Date.parse(c.pinnedAt || ''); return Number.isFinite(ts) ? ts : 0; };
const PinGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 13, color = 'rgba(255,255,255,0.6)' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><Path d="M9 4h6l-1 5 3 3H7l3-3z" /><Path d="M12 12v8" /></Svg>
);

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

const Preview: React.FC<{ conv: any; typing: boolean; accent: string }> = ({ conv, typing, accent }) => {
  if (typing) return <Text style={[styles.preview, { color: accent }]}>typing…</Text>;
  const text = conv.lastMessagePreview;
  const you = conv.lastMessageMine ? 'You: ' : '';
  const unread = conv.unreadCount > 0;
  if (text === PREVIEW_SUPPORT) {
    return (
      <View style={styles.previewRow}>
        <SupportIcon size={14} tone="on" color="#4ade80" />
        <Text style={[styles.preview, { color: '#4ade80' }]} numberOfLines={1}>{conv.lastMessageMine ? 'You sent support' : 'Sent you support'}</Text>
      </View>
    );
  }
  if (text === PREVIEW_TRACK) {
    return (
      <View style={styles.previewRow}>
        <NoteIcon size={14} tone="on" color="rgba(255,255,255,0.6)" />
        <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>{you}Shared a song</Text>
      </View>
    );
  }
  return <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>{text ? `${you}${text}` : 'No messages yet'}</Text>;
};

const MessageScreen: React.FC = () => {
  const { user } = useAuth();
  const me = user?.userId as string;
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const feedback = useFeedback();
  const t = useUnisTheme();
  const now = useNow(TICK_MS);

  const [conversations, setConversations] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<'chats' | 'requests'>('chats');
  const [showFiltered, setShowFiltered] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [chip, setChip] = useState<'all' | 'unread' | 'artists' | 'supporters'>('all');
  const [requestBusy, setRequestBusy] = useState<Record<string, string>>({});
  const [suggestions, setSuggestions] = useState<{ status: string; items: any[]; live: boolean }>({ status: 'idle', items: [], live: true });
  const [releasesOpen, setReleasesOpen] = useState(route.params?.view === 'releases');
  const [pinMenu, setPinMenu] = useState<any>(null);
  const pinBusy = useRef(new Set<string>());
  const lift = useBottomBarLift();

  const [incoming, setIncoming] = useState<any>(null);
  const [liveReaction, setLiveReaction] = useState<any>(null);
  const [liveRead, setLiveRead] = useState<any>(null);
  const [typingMap, setTypingMap] = useState<Record<string, boolean>>({});
  const [presence, setPresence] = useState<Record<string, boolean>>({});

  const typingTimers = useRef<Record<string, any>>({});
  const refreshTimer = useRef<any>(null);
  const conversationsRef = useRef(conversations);
  const selectedIdRef = useRef(selectedId);
  conversationsRef.current = conversations;
  selectedIdRef.current = selectedId;

  const loadConversations = useCallback(async () => {
    try {
      const res = await axiosInstance.get('/v1/conversations');
      setConversations(res.data || []);
      setPresence({});
      return res.data || [];
    } catch (err: any) {
      console.error('[Messages] inbox load failed:', err?.message || err);
      feedback.error("Couldn't refresh your messages. Check your connection.", { id: 'dm-inbox' });
      return conversationsRef.current;
    } finally {
      setLoading(false);
      setRefreshing(false);
      pingUnread();
    }
  }, [feedback]);

  const scheduleRefresh = useCallback(() => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(loadConversations, REFRESH_DEBOUNCE_MS);
  }, [loadConversations]);

  useEffect(() => { loadConversations(); }, [loadConversations]);
  useEffect(() => () => {
    clearTimeout(refreshTimer.current);
    Object.values(typingTimers.current).forEach(clearTimeout);
  }, []);

  const patchRow = useCallback((msg: any, { mine, open }: { mine: boolean; open: boolean }) => {
    setConversations((prev) => {
      const i = prev.findIndex((c) => c.id === msg.conversationId);
      if (i < 0) return prev;
      const c = prev[i];
      const next = {
        ...c,
        lastMessagePreview: previewFor(msg) || c.lastMessagePreview,
        lastMessageMine: mine,
        lastMessageAt: msg.createdAt || c.lastMessageAt,
        lastMessageSeen: false,
        unreadCount: mine || open ? 0 : (c.unreadCount || 0) + 1,
      };
      return [next, ...prev.slice(0, i), ...prev.slice(i + 1)];
    });
  }, []);

  // ── Opening / closing threads ──
  const openExisting = useCallback((conv: any) => {
    setDraft(null);
    setSelectedId(conv.id);
    setConversations((prev) => prev.map((c) => (c.id === conv.id ? { ...c, unreadCount: 0 } : c)));
    pingUnread();
  }, []);

  const openWithUser = useCallback(({ userId, username, photoUrl }: { userId: string; username?: string | null; photoUrl?: string | null }) => {
    const existing = conversationsRef.current.find((c) => c.otherUserId === userId);
    if (existing) {
      if (existing.lane && existing.lane !== 'chats') {
        setTab('requests');
        setShowFiltered(existing.lane === 'filtered');
      }
      openExisting(existing);
      return;
    }
    setSelectedId(null);
    setTab('chats');
    setDraft({
      id: `draft-${userId}`,
      otherUserId: userId,
      otherUsername: username || null,
      otherPhotoUrl: photoUrl || null,
      _draft: true,
      lane: 'chats',
      lastMessageAt: null,
      lastMessagePreview: '',
      unreadCount: 0,
    });
  }, [openExisting]);

  const closeThread = useCallback(() => {
    haptic('tap');
    setSelectedId(null);
    setDraft(null);
  }, []);

  // Compose hand-off (one shot per navigation).
  const compose = route.params?.compose || (route.params?.recipientId
    ? { userId: route.params.recipientId, username: route.params.recipientName, photoUrl: route.params.recipientPhoto }
    : null);
  useEffect(() => {
    if (!compose || loading) return;
    navigation.setParams({ compose: undefined, recipientId: undefined, recipientName: undefined, recipientPhoto: undefined });
    openWithUser(compose);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compose?.userId, loading]);

  // Draft → real conversation after the first message.
  useEffect(() => {
    if (!draft) return;
    const real = conversations.find((c) => c.otherUserId === draft.otherUserId);
    if (!real) return;
    setSelectedId(real.id);
    setDraft(null);
  }, [conversations, draft]);

  // ── Socket ──
  const setTyping = useCallback((conversationId: string, on: boolean) => {
    clearTimeout(typingTimers.current[conversationId]);
    setTypingMap((m) => {
      if (!!m[conversationId] === on) return m;
      const next = { ...m };
      if (on) next[conversationId] = true;
      else delete next[conversationId];
      return next;
    });
    if (on) typingTimers.current[conversationId] = setTimeout(() => setTyping(conversationId, false), TYPING_TTL_MS);
  }, []);

  const onSocketMessage = useCallback((message: any) => {
    setIncoming(message);
    const mine = message.senderId === me;
    if (!mine) setTyping(message.conversationId, false);
    patchRow(message, { mine, open: message.conversationId === selectedIdRef.current });
    scheduleRefresh();
  }, [me, setTyping, patchRow, scheduleRefresh]);

  const { sendTyping } = useMessagingSocket(onSocketMessage, {
    onTyping: (e) => setTyping(e.conversationId, !!e.typing),
    onPresence: (e) => setPresence((p) => ({ ...p, [e.userId]: !!e.online })),
    onReaction: (e) => setLiveReaction({ ...e, _at: Date.now() }),
    onRead: (e) => { setLiveRead({ ...e, _at: Date.now() }); scheduleRefresh(); },
    onConversation: () => scheduleRefresh(),
  });

  // ── Derived ──
  const isOnline = useCallback((c: any) => (c.otherUserId in presence ? presence[c.otherUserId] : !!c.otherOnline), [presence]);
  const chats = useMemo(() => conversations.filter((c) => (c.lane || 'chats') === 'chats'), [conversations]);
  const requests = useMemo(() => conversations.filter((c) => c.lane === 'requests'), [conversations]);
  const filtered = useMemo(() => conversations.filter((c) => c.lane === 'filtered'), [conversations]);
  const activeNow = useMemo(() => chats.filter(isOnline).slice(0, 12), [chats, isOnline]);
  const unreadThreads = chats.filter((c) => c.unreadCount > 0).length;
  const laneRows = tab === 'requests' ? (showFiltered ? filtered : requests) : chats;
  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const tests: Record<string, (c: any) => boolean> = {
      all: () => true,
      unread: (c) => c.unreadCount > 0,
      artists: (c) => c.otherRole === 'artist',
      supporters: (c) => !!c.otherSupportsMe,
    };
    const test = tab === 'chats' ? (tests[chip] || tests.all) : tests.all;
    const rows = laneRows.filter((c) => test(c) && (!q
      || (c.otherUsername || '').toLowerCase().includes(q)
      || (c.lastMessagePreview || '').toLowerCase().includes(q)
      || (c.otherJurisdictionName || '').toLowerCase().includes(q)));
    if (tab !== 'chats') return rows;
    // Pinned chats stay on top, in the order they were pinned.
    const pinned = rows.filter((c) => c.pinnedAt).sort((a, b) => pinTime(a) - pinTime(b));
    return pinned.length ? [...pinned, ...rows.filter((c) => !c.pinnedAt)] : rows;
  }, [laneRows, filter, chip, tab]);
  const realSelected = useMemo(() => conversations.find((c) => c.id === selectedId) || null, [conversations, selectedId]);
  const selected = realSelected || draft;

  const openRequests = () => { haptic('tap'); setTab('requests'); setShowFiltered(false); };
  const closeRequests = () => { haptic('tap'); setTab('chats'); setShowFiltered(false); };
  const pickChip = (next: 'all' | 'unread' | 'artists' | 'supporters') => { if (next !== chip) haptic('tap'); setChip(next); };

  // The open thread owns the screen: the bottom bar steps aside.
  useEffect(() => {
    setChromeImmersive(!!selected);
    return () => setChromeImmersive(false);
  }, [!!selected]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (route.params?.view === 'releases') { setReleasesOpen(true); navigation.setParams({ view: undefined }); }
  }, [route.params?.view]); // eslint-disable-line react-hooks/exhaustive-deps

  // ★ Artists around you — loaded only for a first visit (no chats yet).
  const homeJurisdictionId = (user as any)?.jurisdiction?.jurisdictionId || null;
  const homeName = (user as any)?.jurisdiction?.name || 'your area';
  const wantSuggestions = !loading && chats.length === 0;
  useEffect(() => {
    if (!wantSuggestions || suggestions.status !== 'idle') return undefined;
    if (!homeJurisdictionId || !INTERVAL_IDS.weekly) { setSuggestions({ status: 'none', items: [], live: true }); return undefined; }
    let cancelled = false;
    setSuggestions((cur) => ({ ...cur, status: 'loading' }));
    axiosInstance.get(`/v1/awards/standings?type=artist&jurisdictionId=${homeJurisdictionId}&intervalId=${INTERVAL_IDS.weekly}&limit=8`)
      .then((res) => {
        if (cancelled) return;
        const items = (res.data?.entries || [])
          .filter((e: any) => e.targetId && String(e.targetId) !== String(me))
          .slice(0, 6)
          .map((e: any) => ({ id: e.targetId, name: e.name || e.artistName || 'Artist', photoUrl: e.artworkUrl || null, rank: e.rank }));
        setSuggestions({ status: items.length ? 'ready' : 'none', items, live: res.data?.state === 'LIVE' });
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('[Messages] artist suggestions failed:', err?.response?.status, err?.message);
        setSuggestions({ status: 'none', items: [], live: true });
      });
    return () => { cancelled = true; };
  }, [wantSuggestions, suggestions.status, homeJurisdictionId, me]);

  // ★ Accept / Decline right on the request row.
  const answerRequest = async (c: any, action: 'accept' | 'decline') => {
    if (requestBusy[c.id]) return;
    const name = c.otherUsername || 'them';
    setRequestBusy((b) => ({ ...b, [c.id]: action }));
    try {
      await axiosInstance.post(`/v1/conversations/${c.id}/${action}`);
      haptic(action === 'accept' ? 'success' : 'tap');
      feedback.success(action === 'accept' ? `You can now message ${name}` : `Request from ${name} declined`);
      await loadConversations();
    } catch (err: any) {
      console.error(`[Messages] ${action} request failed:`, err?.message || err);
      feedback.error(action === 'accept' ? 'Couldn’t accept this request. Try again.' : 'Couldn’t decline this request. Try again.');
    } finally {
      setRequestBusy((b) => { const next = { ...b }; delete next[c.id]; return next; });
    }
  };

  // ★ Pin / unpin a chat. Optimistic, rolled back if the server says no.
  const togglePin = useCallback(async (c: any) => {
    if (!c || c._draft || c.lane !== 'chats' || pinBusy.current.has(c.id)) return;
    const pinning = !c.pinnedAt;
    const name = c.otherUsername || 'this chat';
    if (pinning && conversationsRef.current.filter((x) => x.lane === 'chats' && x.pinnedAt).length >= PIN_LIMIT) {
      haptic('error');
      feedback.info(`You can pin up to ${PIN_LIMIT} chats. Unpin one first.`, { id: 'dm-pin' });
      return;
    }
    const before = c.pinnedAt || null;
    const setPinnedAt = (value: string | null) => setConversations((prev) => prev.map((x) => (x.id === c.id ? { ...x, pinnedAt: value } : x)));
    pinBusy.current.add(c.id);
    setPinnedAt(pinning ? new Date().toISOString() : null);
    try {
      const res = await axiosInstance.put(`/v1/conversations/${c.id}/pin`, { pinned: pinning });
      if (pinning && res.data?.pinnedAt) setPinnedAt(res.data.pinnedAt);
      haptic('success');
      feedback.success(pinning ? `Pinned ${name}` : `Unpinned ${name}`, { id: 'dm-pin' });
    } catch (err: any) {
      setPinnedAt(before);
      console.error(`[Messages] ${pinning ? 'pin' : 'unpin'} failed:`, err?.response?.status, err?.message);
      feedback.error(err?.response?.data?.error || (pinning ? 'Couldn’t pin this chat. Try again.' : 'Couldn’t unpin this chat. Try again.'), { id: 'dm-pin' });
    } finally {
      pinBusy.current.delete(c.id);
    }
  }, [feedback]);

  const messageArtist = (a: any) => { haptic('tap'); openWithUser({ userId: a.id, username: a.name, photoUrl: a.photoUrl }); };

  const pickPerson = (person: PickResult) => {
    setPickerOpen(false);
    setTimeout(() => openWithUser({ userId: person.id, username: person.name, photoUrl: person.artworkUrl }), 250);
  };

  const onThreadActivity = useCallback((saved: any) => {
    const known = saved && conversationsRef.current.some((c) => c.id === saved.conversationId);
    if (!known) { loadConversations(); return; }
    patchRow(saved, { mine: true, open: true });
    scheduleRefresh();
  }, [loadConversations, patchRow, scheduleRefresh]);

  const subline = loading
    ? ' '
    : conversations.length === 0
      ? 'No conversations yet'
      : [
        unreadThreads > 0 ? `${unreadThreads} unread` : 'All caught up',
        requests.length > 0 ? `${requests.length} request${requests.length === 1 ? '' : 's'}` : null,
      ].filter(Boolean).join(' · ');

  const emptyActions = (
    <View style={styles.emptyActions}>
      <Pressable onPress={() => { haptic('tap'); setPickerOpen(true); }} style={[styles.newBtn, { backgroundColor: t.primary }]}>
        <ComposeIcon size={18} tone="on" color="#fff" />
        <Text style={styles.newText}>New message</Text>
      </Pressable>
      <Pressable onPress={() => openScreen('Find')} style={styles.ghost}>
        <FindIcon size={17} color="rgba(255,255,255,0.8)" />
        <Text style={styles.ghostText}>Find artists near you</Text>
      </Pressable>
    </View>
  );

  const avatarRow = (c: any) => {
    const unread = c.unreadCount > 0;
    const typing = !!typingMap[c.id];
    const online = isOnline(c);
    const isRequest = c.lane === 'requests';
    const pinned = !isRequest && !!c.pinnedAt;
    const busy = requestBusy[c.id];
    const row = (
      <Pressable
        key={c.id}
        onPressIn={() => prefetchThread(me, c.id)}
        onPress={() => openExisting(c)}
        onLongPress={c.lane === 'chats' ? () => { haptic('press'); setPinMenu(c); } : undefined}
        delayLongPress={480}
        style={({ pressed }) => [styles.conv, pressed && { backgroundColor: 'rgba(255,255,255,0.05)' }]}
        accessibilityLabel={`${c.otherUsername || 'Unknown'}${pinned ? ', pinned' : ''}${c.otherJurisdictionName ? `, ${c.otherJurisdictionName}` : ''}${online ? ', active now' : ''}${unread ? `, ${c.unreadCount} unread` : ''}`}
        accessibilityHint={c.lane === 'chats' ? 'Long-press to pin or unpin' : undefined}
      >
        <DmAvatar name={c.otherUsername} photoUrl={c.otherPhotoUrl} ring={c.otherSupportsMe} online={online} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text style={[styles.convName, unread && { fontWeight: '800' }]} numberOfLines={1}>{c.otherUsername || 'Unknown'}</Text>
            {c.otherRole === 'artist' && <VerifiedCheck />}
            {!!c.otherJurisdictionName && <Text style={styles.place} numberOfLines={1}>{c.otherJurisdictionName}</Text>}
          </View>
          <Preview conv={c} typing={typing} accent={t.textAccent} />
        </View>
        <View style={styles.side}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {pinned && <PinGlyph />}
            <Text style={[styles.time, unread && { color: t.textAccent }]}>{relativeTime(c.lastMessageAt, now)}</Text>
          </View>
          {unread ? (
            <View style={[styles.badge, { backgroundColor: t.primary }]}><Text style={styles.badgeText}>{c.unreadCount}</Text></View>
          ) : c.lastMessageSeen ? (
            <DmAvatar name={c.otherUsername} photoUrl={c.otherPhotoUrl} size={18} />
          ) : (
            <View style={{ height: 18 }} />
          )}
        </View>
      </Pressable>
    );
    if (!isRequest) return row;
    return (
      <View key={c.id}>
        {row}
        <View style={styles.reqActions}>
          <Pressable onPress={() => answerRequest(c, 'accept')} disabled={!!busy} style={[styles.reqBtn, { backgroundColor: t.primary }, !!busy && { opacity: 0.6 }]}>
            <Text style={styles.reqBtnText}>{busy === 'accept' ? 'Accepting…' : 'Accept'}</Text>
          </Pressable>
          <Pressable onPress={() => answerRequest(c, 'decline')} disabled={!!busy} style={[styles.reqBtn, { backgroundColor: 'rgba(255,255,255,0.1)' }, !!busy && { opacity: 0.6 }]}>
            <Text style={styles.reqBtnText}>{busy === 'decline' ? 'Declining…' : 'Decline'}</Text>
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <View style={[styles.glow, { backgroundColor: t.glow1 }]} pointerEvents="none" />
      {releasesOpen ? (
        <NewReleasesView onBack={() => { haptic('tap'); setReleasesOpen(false); }} />
      ) : (
        <>
          {tab === 'requests' ? (
            <View style={[styles.head, styles.subHead]}>
              <Pressable style={styles.round} onPress={closeRequests} accessibilityLabel="Back to messages"><ArrowBackIcon size={22} color="#fff" /></Pressable>
              <Text style={styles.subTitle}>{showFiltered ? 'Filtered requests' : 'Requests'}</Text>
            </View>
          ) : (
            <View style={styles.head}>
              <View style={styles.titlerow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title} accessibilityRole="header">Messages</Text>
                  <Text style={styles.sub}>
                    {unreadThreads > 0 && !loading ? <><Text style={{ color: '#fff', fontWeight: '800' }}>{unreadThreads} unread</Text>{subline.replace(/^\d+ unread/, '')}</> : subline}
                  </Text>
                </View>
                <Pressable style={styles.round} onPress={() => { haptic('tap'); setSettingsOpen(true); }} accessibilityLabel="Message settings"><SlidersIcon size={21} color="#fff" /></Pressable>
                <Pressable onPress={() => { haptic('tap'); setPickerOpen(true); }} style={[styles.round, { backgroundColor: t.primary }]} accessibilityLabel="New message"><ComposeIcon size={19} tone="on" color="#fff" /></Pressable>
              </View>
              {conversations.length > 0 || loading ? (
                <View style={styles.search}>
                  <SearchIcon size={18} color="rgba(255,255,255,0.6)" />
                  <TextInput value={filter} onChangeText={setFilter} placeholder="Search messages" placeholderTextColor="rgba(255,255,255,0.4)" style={styles.searchField} autoCorrect={false} returnKeyType="search" accessibilityLabel="Search messages" />
                  {!!filter && <Pressable onPress={() => setFilter('')} hitSlop={8} accessibilityLabel="Clear search"><CloseIcon size={15} tone="on" color="#fff" /></Pressable>}
                </View>
              ) : (
                <Pressable onPress={() => { haptic('tap'); setPickerOpen(true); }} style={styles.search}>
                  <SearchIcon size={18} color="rgba(255,255,255,0.6)" />
                  <Text style={styles.searchPlaceholder}>Search anyone on Unis</Text>
                </Pressable>
              )}
            </View>
          )}

          <ScrollView
            contentContainerStyle={{ paddingBottom: lift + 120 }}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={refreshing} tintColor="#fff" onRefresh={() => { setRefreshing(true); loadConversations(); }} />}
          >
            {tab === 'chats' && <TeamInviteCards />}
            {tab === 'chats' && <NewReleasesRow onOpen={() => { haptic('tap'); setReleasesOpen(true); }} />}

            {tab === 'chats' && !loading && requests.length > 0 && (
              <Pressable onPress={openRequests} style={[styles.reqCard, { borderColor: rgba(t.primary, 0.5) }]}>
                <DmAvatar name={requests[0].otherUsername} photoUrl={requests[0].otherPhotoUrl} size={40} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.reqTitle}>Message requests</Text>
                  <Text style={styles.reqSub} numberOfLines={1}>
                    {requests[0].otherUsername || 'Someone'}{requests.length > 1 ? ` and ${requests.length - 1} other${requests.length > 2 ? 's' : ''} want` : ' wants'} to message you
                  </Text>
                </View>
                <View style={[styles.badge, { backgroundColor: t.primary }]}><Text style={styles.badgeText}>{requests.length}</Text></View>
              </Pressable>
            )}

            {tab === 'chats' && activeNow.length > 0 && (
              <View style={styles.active}>
                <View style={styles.activeLabelRow}>
                  <View style={styles.pulse} />
                  <Text style={styles.activeLabel}>Active now</Text>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingHorizontal: 18 }}>
                  {activeNow.map((c) => (
                    <Pressable key={c.id} onPressIn={() => prefetchThread(me, c.id)} onPress={() => openExisting(c)} style={styles.activeItem} accessibilityLabel={`${c.otherUsername || 'Unknown'}, active now`}>
                      <DmAvatar name={c.otherUsername} photoUrl={c.otherPhotoUrl} size={62} ring={c.otherSupportsMe} online />
                      <Text style={styles.activeName} numberOfLines={1}>{(c.otherUsername || 'Unknown').split(' ')[0]}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            )}

            {tab === 'chats' && !loading && chats.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityRole="tablist">
                {([['all', 'All', null], ['unread', 'Unread', unreadThreads || null], ['artists', 'Artists', null], ['supporters', 'Supporters', null]] as const).map(([id, label, count]) => (
                  <Pressable key={id} onPress={() => pickChip(id)} style={[styles.chip, chip === id && { backgroundColor: '#fff', borderColor: '#fff' }]} accessibilityRole="tab" accessibilityState={{ selected: chip === id }}>
                    <Text style={[styles.chipText, chip === id && { color: '#07090f' }]}>{label}</Text>
                    {count != null && chip !== id && <View style={[styles.chipCount, { backgroundColor: t.primary }]}><Text style={styles.badgeText}>{count}</Text></View>}
                  </Pressable>
                ))}
              </ScrollView>
            )}

            {tab === 'requests' && !showFiltered && !loading && requests.length > 0 && (
              <Text style={styles.note}>People you don’t follow yet. They won’t know you’ve seen it until you accept.</Text>
            )}

            {loading &&
              [58, 72, 46, 64, 52, 68, 40].map((w) => (
                <View key={w} style={styles.skelRow}>
                  <View style={styles.skelCircle} />
                  <View style={{ flex: 1, gap: 7 }}>
                    <View style={[styles.skelLine, { width: `${w}%` }]} />
                    <View style={[styles.skelLine, { width: `${Math.min(95, w + 18)}%`, opacity: 0.5 }]} />
                  </View>
                </View>
              ))}

            {/* First visit: the artists around you */}
            {!loading && tab === 'chats' && chats.length === 0 && !draft && (
              <View style={styles.first}>
                <Text style={styles.firstTitle}>Say hi to the artists <Text style={styles.em}>around you</Text></Text>
                <Text style={styles.emptySub}>Tell an artist you like their music. It’s how a lot of Unis friendships start.</Text>
                {suggestions.status === 'ready' && (
                  <View style={{ alignSelf: 'stretch', marginTop: 14 }}>
                    <Text style={styles.suggestLabel}>Top in {homeName} {suggestions.live ? 'this week' : 'last week'}</Text>
                    {suggestions.items.slice(0, 5).map((a, i) => (
                      <View key={a.id} style={styles.suggestRow}>
                        <Text style={styles.suggestRank}>{a.rank || i + 1}</Text>
                        <DmAvatar name={a.name} photoUrl={a.photoUrl} size={44} />
                        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 }}>
                          <Text style={styles.convName} numberOfLines={1}>{a.name}</Text>
                          <VerifiedCheck />
                        </View>
                        <Pressable onPress={() => messageArtist(a)} style={[styles.suggestMsg, { backgroundColor: t.primary }]} accessibilityLabel={`Message ${a.name}`}><Text style={styles.reqBtnText}>Message</Text></Pressable>
                      </View>
                    ))}
                  </View>
                )}
                {suggestions.status === 'ready' ? (
                  <Pressable onPress={() => openScreen('Find')} style={styles.ghost}><FindIcon size={17} color="rgba(255,255,255,0.8)" /><Text style={styles.ghostText}>See more artists near you</Text></Pressable>
                ) : suggestions.status !== 'loading' && emptyActions}
              </View>
            )}

            {!loading && tab === 'requests' && laneRows.length === 0 && (
              <View style={styles.empty}>
                <View style={[styles.emptyIcon, { backgroundColor: 'rgba(255,255,255,0.06)' }]}>
                  {showFiltered ? <FilterIcon size={30} color="#fff" /> : <MessagesIcon size={30} color="#fff" />}
                </View>
                <Text style={styles.emptyTitle}>{showFiltered ? <>Nothing <Text style={styles.em}>filtered</Text></> : <>No <Text style={styles.em}>requests</Text></>}</Text>
                <Text style={styles.emptySub}>{showFiltered ? 'Bulk and low-quality requests would show up here.' : 'Messages from people you don’t know yet wait here. They never notify you.'}</Text>
              </View>
            )}

            {!loading && laneRows.length > 0 && visible.length === 0 && (
              <Text style={styles.hint}>{filter.trim() ? `No conversations match “${filter.trim()}”.` : 'Nothing here right now.'}</Text>
            )}

            {!loading && visible.map(avatarRow)}

            {tab === 'requests' && !showFiltered && !loading && (
              <Pressable style={styles.folder} onPress={() => { haptic('tap'); setShowFiltered(true); }}>
                <FilterIcon size={19} color="rgba(255,255,255,0.75)" />
                <Text style={[styles.folderText, { flex: 1 }]}>Filtered requests</Text>
                <Text style={styles.folderCount}>{filtered.length}</Text>
              </Pressable>
            )}
            {tab === 'requests' && showFiltered && (
              <Pressable style={styles.folder} onPress={() => setShowFiltered(false)}>
                <ArrowBackIcon size={18} tone="on" color="#fff" />
                <Text style={styles.folderText}>Back to requests</Text>
              </Pressable>
            )}
          </ScrollView>
        </>
      )}

      <Modal visible={!!selected} animationType="slide" onRequestClose={closeThread} statusBarTranslucent>
        {selected && (
          <MessageThread
            key={selected.otherUserId}
            conversation={selected}
            currentUserId={me}
            incomingMessage={incoming}
            incomingReaction={liveReaction}
            incomingRead={liveRead}
            otherTyping={!!typingMap[selected.id]}
            otherOnline={selected._draft ? false : isOnline(selected)}
            sendTyping={sendTyping}
            onBack={closeThread}
            onActivity={onThreadActivity}
            onAccepted={() => { setTab('chats'); setShowFiltered(false); loadConversations(); }}
            onRequestGone={() => { closeThread(); loadConversations(); }}
          />
        )}
      </Modal>

      {/* Pin / Unpin — from a long-press on a chat row */}
      <Sheet visible={!!pinMenu} onClose={() => setPinMenu(null)} title={pinMenu?.otherUsername || 'Chat'}>
        {pinMenu && (
          <Pressable onPress={() => { const c = pinMenu; setPinMenu(null); togglePin(c); }} style={styles.pinItem}>
            <PinGlyph size={18} color="#fff" />
            <Text style={styles.pinText}>{pinMenu.pinnedAt ? 'Unpin chat' : 'Pin chat'}</Text>
          </Pressable>
        )}
      </Sheet>

      <MessagePickerSheet open={pickerOpen} mode="people" onClose={() => setPickerOpen(false)} onPick={pickPerson} excludeUserId={me} />
      <MessageSettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} onChanged={scheduleRefresh} />
    </View>
  );
};

const styles = StyleSheet.create({
  subHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 6 },
  subTitle: { color: '#fff', fontSize: 24, fontWeight: '800' },
  place: { color: 'rgba(255,255,255,0.45)', fontSize: 12, flexShrink: 1 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.07)', marginTop: 12, marginBottom: 4 },
  searchField: { flex: 1, color: '#fff', fontSize: 15 },
  searchPlaceholder: { color: 'rgba(255,255,255,0.45)', fontSize: 15 },
  reqCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 18, marginTop: 12, padding: 12, borderRadius: 16, borderWidth: 1, backgroundColor: 'rgba(255,255,255,0.04)' },
  reqTitle: { color: '#fff', fontSize: 15, fontWeight: '800' },
  reqSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 1 },
  chips: { gap: 8, paddingHorizontal: 18, marginTop: 14, marginBottom: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34, borderRadius: 17, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  chipText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  chipCount: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  reqActions: { flexDirection: 'row', gap: 10, paddingLeft: 86, paddingRight: 18, marginTop: -4, marginBottom: 8 },
  reqBtn: { flex: 1, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  reqBtnText: { color: '#fff', fontSize: 13.5, fontWeight: '800' },
  first: { alignItems: 'center', paddingHorizontal: 18, paddingTop: 30, gap: 8 },
  firstTitle: { color: '#fff', fontSize: 24, fontWeight: '800', textAlign: 'center' },
  suggestLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 6 },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  suggestRank: { width: 18, color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '800', textAlign: 'center' },
  suggestMsg: { height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  pinItem: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 52, paddingHorizontal: 12, borderRadius: 12 },
  pinText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  root: { flex: 1, backgroundColor: '#07090f' },
  glow: { position: 'absolute', top: -120, left: -80, width: 320, height: 320, borderRadius: 160 },
  head: { paddingHorizontal: 18, paddingTop: 8 },
  toprow: { flexDirection: 'row', justifyContent: 'space-between' },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  titlerow: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 14, marginBottom: 6 },
  title: { color: '#fff', fontSize: 32, fontWeight: '800', letterSpacing: -0.8 },
  sub: { color: 'rgba(255,255,255,0.5)', fontSize: 13.5, marginTop: 2 },
  newBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, height: 42, borderRadius: 21 },
  newText: { color: '#fff', fontWeight: '700', fontSize: 14.5 },
  active: { marginTop: 14 },
  activeLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 18, marginBottom: 10 },
  pulse: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#22c55e' },
  activeLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  activeItem: { alignItems: 'center', width: 68, gap: 5 },
  activeName: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  tabs: { flexDirection: 'row', marginHorizontal: 18, marginTop: 16, marginBottom: 8, padding: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.05)', alignSelf: 'flex-start' },
  tabInd: { position: 'absolute', top: 4, bottom: 4, borderRadius: 999, borderWidth: 1 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 18, paddingVertical: 8 },
  tabText: { color: 'rgba(255,255,255,0.55)', fontWeight: '700', fontSize: 14 },
  tabOn: { color: '#fff' },
  tabCount: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  tabCountText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  folder: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 18, marginTop: 10, padding: 14, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.04)' },
  folderText: { color: '#fff', fontWeight: '600', fontSize: 14.5 },
  folderCount: { color: 'rgba(255,255,255,0.5)', fontWeight: '700' },
  skelRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 10 },
  skelCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.06)' },
  skelLine: { height: 11, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.07)' },
  empty: { alignItems: 'center', paddingHorizontal: 30, paddingTop: 50, gap: 8 },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  emptyTitle: { color: '#fff', fontSize: 22, fontWeight: '800' },
  em: { fontStyle: 'italic', fontWeight: '400' },
  emptySub: { color: 'rgba(255,255,255,0.55)', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  emptyActions: { gap: 10, marginTop: 14, alignItems: 'center' },
  ghost: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10 },
  ghostText: { color: 'rgba(255,255,255,0.8)', fontWeight: '600' },
  hint: { color: 'rgba(255,255,255,0.5)', textAlign: 'center', padding: 20 },
  conv: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 10 },
  convName: { color: '#fff', fontSize: 15.5, fontWeight: '600', flexShrink: 1 },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  preview: { color: 'rgba(255,255,255,0.5)', fontSize: 13.5, marginTop: 3, flexShrink: 1 },
  previewUnread: { color: '#fff', fontWeight: '600' },
  side: { alignItems: 'flex-end', gap: 6 },
  time: { color: 'rgba(255,255,255,0.45)', fontSize: 12 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  note: { color: 'rgba(255,255,255,0.45)', fontSize: 12.5, textAlign: 'center', paddingHorizontal: 30, paddingTop: 14 },
  float: { position: 'absolute', alignSelf: 'center', bottom: 108, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, height: 46, borderRadius: 23, backgroundColor: 'rgba(30,31,38,0.96)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  floatText: { color: '#fff', fontWeight: '700', fontSize: 14.5 },
  floatInput: { position: 'absolute', left: 18, right: 18, bottom: 108, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 48, borderRadius: 24, backgroundColor: 'rgba(30,31,38,0.98)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  floatField: { flex: 1, color: '#fff', fontSize: 15 },
});

export default MessageScreen;
