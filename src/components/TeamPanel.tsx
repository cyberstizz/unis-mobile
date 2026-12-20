// src/components/TeamPanel.tsx — mobile port of web src/TeamPanel.jsx.
// Settings → Team on the artist dashboard (the artist only).
//
// Who helps run the page (with their own Unis accounts), their role, invites
// still waiting, an invite sheet that says exactly what each role can and
// can't do, and the team activity log.
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Check, ChevronLeft, ChevronRight, MoreHorizontal, Search, Users } from 'lucide-react-native';
import axiosInstance from '../services/axiosInstance';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { useUnisTheme } from '../theme/unisTheme';
import Sheet from './ui/Sheet';
import { TeamAvatar } from './TeamSwitcher';
import { SERIF } from './ui/kit';

const MAX_TEAM = 5;
const ROLES = [
  {
    id: 'MANAGER',
    name: 'Manager',
    can: 'Upload and edit songs, videos and releases · edit your profile, photos and bio · see all stats and earnings · message your supporters (signed “from the team”).',
    cant: 'Can’t touch payouts or your bank, cash out, invite people, read your messages or vote as you.',
  },
  { id: 'VIEWER', name: 'Viewer', can: 'See your stats, fans and earnings.', cant: 'Can’t change anything.' },
];
const roleName = (r?: string) => (r === 'MANAGER' ? 'Manager' : r === 'VIEWER' ? 'Viewer' : 'Owner');
const timeAgo = (iso: string) => {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m ago`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'Yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

function InviteSheet({ visible, onClose, onInvited }: { visible: boolean; onClose: () => void; onInvited: () => void }) {
  const feedback = useFeedback();
  const t = useUnisTheme();
  const [username, setUsername] = useState('');
  const [role, setRole] = useState('MANAGER');
  const [sending, setSending] = useState(false);
  useEffect(() => { if (visible) { setUsername(''); setRole('MANAGER'); } }, [visible]);

  const send = async () => {
    const name = username.trim().replace(/^@/, '');
    if (!name) { feedback.error('Enter their Unis username.'); return; }
    setSending(true);
    try {
      await axiosInstance.post('/v1/artist-team/invite', { username: name, role });
      feedback.success(`Invited @${name} as ${roleName(role)}`);
      onInvited();
      onClose();
    } catch (err) {
      feedback.error(errorMessage(err, "Couldn't send the invite. Try again."));
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Invite to your team">
      <View style={styles.search}>
        <Search size={18} color="rgba(255,255,255,0.6)" />
        <TextInput
          value={username}
          onChangeText={setUsername}
          placeholder="Their Unis username"
          placeholderTextColor="rgba(255,255,255,0.45)"
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
          returnKeyType="send"
          onSubmitEditing={send}
          accessibilityLabel="Their Unis username"
        />
      </View>
      <Text style={styles.fine}>They need a Unis account with a verified phone. They sign in with their own account — you never share your password.</Text>
      <View accessibilityRole="radiogroup" style={{ gap: 8, marginTop: 10 }}>
        {ROLES.map((r) => {
          const on = role === r.id;
          return (
            <Pressable key={r.id} onPress={() => setRole(r.id)} style={[styles.role, on && { borderColor: t.primary, backgroundColor: t.soft }]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={[styles.radio, on && { borderColor: t.primary }]}>{on && <View style={[styles.radioDot, { backgroundColor: t.primary }]} />}</View>
                <Text style={styles.roleName}>{r.name}</Text>
              </View>
              <Text style={styles.can}>{r.can}</Text>
              <Text style={styles.cant}>{r.cant}</Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable onPress={send} disabled={sending} style={[styles.go, { backgroundColor: t.primary, opacity: sending ? 0.6 : 1 }]}>
        <Check size={18} color="#fff" /><Text style={styles.goText}>{sending ? 'Sending…' : 'Send invite'}</Text>
      </Pressable>
    </Sheet>
  );
}

export default function TeamPanel({ owner }: { owner?: { username?: string; photoUrl?: string | null } }) {
  const feedback = useFeedback();
  const t = useUnisTheme();
  const [members, setMembers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviting, setInviting] = useState(false);
  const [menuFor, setMenuFor] = useState<any>(null);
  const [view, setView] = useState<'team' | 'activity'>('team');
  const [activity, setActivity] = useState<any[] | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await axiosInstance.get('/v1/artist-team/members');
      setMembers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.warn('[Team] action=load status=fail', (err as any)?.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const openActivity = async () => {
    setView('activity');
    try {
      const res = await axiosInstance.get('/v1/artist-team/activity');
      setActivity(Array.isArray(res.data) ? res.data : []);
    } catch {
      setActivity([]);
      feedback.error("Couldn't load team activity. Try again.");
    }
  };
  const changeRole = async (m: any, role: string) => {
    setMenuFor(null);
    try {
      await axiosInstance.patch(`/v1/artist-team/members/${m.memberId}`, { role });
      feedback.success(`${m.username} is now a ${roleName(role)}`);
      load();
    } catch (err) {
      feedback.error(errorMessage(err, "Couldn't change their role. Try again."));
    }
  };
  const remove = async (m: any) => {
    setMenuFor(null);
    const pending = m.status === 'PENDING';
    const ok = await feedback.confirm({
      title: pending ? `Cancel the invite for ${m.username}?` : `Remove ${m.username}?`,
      message: pending ? 'They won’t be able to accept it.' : 'They lose access right away. Anything they uploaded stays on your page.',
      confirmLabel: pending ? 'Cancel invite' : 'Remove',
      danger: true,
    });
    if (!ok) return;
    try {
      await axiosInstance.delete(`/v1/artist-team/members/${m.memberId}`);
      feedback.success(pending ? 'Invite cancelled' : `Removed ${m.username}`);
      load();
    } catch (err) {
      feedback.error(errorMessage(err, "Couldn't remove them. Try again."));
    }
  };

  if (view === 'activity') {
    return (
      <View style={styles.panel}>
        <Pressable onPress={() => setView('team')} style={styles.back} accessibilityRole="button"><ChevronLeft size={18} color={t.textAccent} /><Text style={[styles.backText, { color: t.textAccent }]}>Team</Text></Pressable>
        <Text style={styles.title}>Team <Text style={styles.em}>activity</Text></Text>
        <Text style={styles.lede}>Everything your team does on your page, kept for a year.</Text>
        {activity === null ? <Text style={styles.lede}>Loading…</Text>
          : activity.length === 0 ? <Text style={styles.empty}>Nothing yet. Changes your team makes will show up here.</Text>
            : activity.map((a, i) => (
              <View key={`${a.createdAt}-${i}`} style={styles.log}>
                <View style={[styles.dot, { backgroundColor: t.primary }]} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.logText}><Text style={{ fontWeight: '800' }}>{a.actorName}</Text> {a.action}</Text>
                  <Text style={styles.when}>{timeAgo(a.createdAt)}</Text>
                </View>
              </View>
            ))}
      </View>
    );
  }

  const full = members.length >= MAX_TEAM;
  return (
    <View style={styles.panel}>
      <Text style={[styles.title, styles.em]}>Team</Text>
      <Text style={styles.lede}>People who help run your page. They sign in with their own Unis account — you never share your password.</Text>
      <View style={styles.person}>
        <TeamAvatar src={owner?.photoUrl} name={owner?.username} size={44} />
        <View style={{ flex: 1 }}><Text style={styles.name}>{owner?.username}</Text><Text style={styles.meta}>You</Text></View>
        <View style={[styles.pill, { backgroundColor: t.soft, borderColor: t.border }]}><Text style={[styles.pillText, { color: t.textAccent }]}>Owner</Text></View>
        <View style={{ width: 36 }} />
      </View>
      {loading && <Text style={styles.lede}>Loading your team…</Text>}
      {members.map((m) => (
        <View key={m.memberId} style={styles.person}>
          <TeamAvatar src={m.photoUrl} name={m.username} size={44} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.name} numberOfLines={1}>{m.username}</Text>
            <Text style={styles.meta}>{m.status === 'PENDING' ? 'Invite sent · waiting' : `Joined ${m.acceptedAt ? new Date(m.acceptedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}`}</Text>
          </View>
          <View style={styles.pill}><Text style={styles.pillText}>{roleName(m.role)}</Text></View>
          <Pressable onPress={() => setMenuFor(m)} style={styles.icon} hitSlop={6} accessibilityLabel={`Options for ${m.username}`}><MoreHorizontal size={18} color="rgba(255,255,255,0.75)" /></Pressable>
        </View>
      ))}
      <Pressable onPress={() => setInviting(true)} disabled={full} style={[styles.go, { backgroundColor: t.primary, opacity: full ? 0.5 : 1 }]}>
        <Users size={18} color="#fff" /><Text style={styles.goText}>Invite someone</Text>
      </Pressable>
      <Pressable onPress={openActivity} style={styles.rowLink} accessibilityRole="button">
        <Text style={styles.rowLinkText}>Team activity</Text><ChevronRight size={18} color="rgba(255,255,255,0.6)" />
      </Pressable>
      <Text style={styles.fine}>Up to {MAX_TEAM} people. Only you can invite, change roles or remove someone.</Text>

      <InviteSheet visible={inviting} onClose={() => setInviting(false)} onInvited={load} />
      <Sheet visible={!!menuFor} onClose={() => setMenuFor(null)} title={menuFor?.username}>
        {menuFor && (
          <View style={{ gap: 4 }}>
            {menuFor.status === 'ACCEPTED' && menuFor.role !== 'MANAGER' && (
              <Pressable onPress={() => changeRole(menuFor, 'MANAGER')} style={styles.menuRow}><Text style={styles.menuText}>Make Manager</Text></Pressable>
            )}
            {menuFor.status === 'ACCEPTED' && menuFor.role !== 'VIEWER' && (
              <Pressable onPress={() => changeRole(menuFor, 'VIEWER')} style={styles.menuRow}><Text style={styles.menuText}>Make Viewer</Text></Pressable>
            )}
            <Pressable onPress={() => remove(menuFor)} style={styles.menuRow}><Text style={[styles.menuText, { color: '#ff6b6b' }]}>{menuFor.status === 'PENDING' ? 'Cancel invite' : 'Remove from team'}</Text></Pressable>
          </View>
        )}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 16, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', marginBottom: 14 },
  title: { color: '#fff', fontSize: 22, fontWeight: '800' },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
  lede: { color: 'rgba(255,255,255,0.65)', fontSize: 13.5, lineHeight: 19, marginTop: 6, marginBottom: 8 },
  empty: { color: 'rgba(255,255,255,0.6)', fontSize: 14, marginTop: 10 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  name: { color: '#fff', fontSize: 15, fontWeight: '800' },
  meta: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 1 },
  pill: { paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'transparent' },
  pillText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  go: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 24, marginTop: 12 },
  goText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  rowLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 48, marginTop: 6 },
  rowLinkText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  fine: { color: 'rgba(255,255,255,0.5)', fontSize: 12.5, lineHeight: 17, marginTop: 6 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, marginBottom: 6 },
  backText: { fontSize: 14, fontWeight: '800' },
  log: { flexDirection: 'row', gap: 10, paddingVertical: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
  logText: { color: '#fff', fontSize: 14, lineHeight: 19 },
  when: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginTop: 2 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingHorizontal: 14, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.07)' },
  input: { flex: 1, color: '#fff', fontSize: 16 },
  role: { padding: 12, borderRadius: 14, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.12)' },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4 },
  roleName: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  can: { color: 'rgba(255,255,255,0.8)', fontSize: 13, lineHeight: 18, marginTop: 6 },
  cant: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, lineHeight: 17, marginTop: 4 },
  menuRow: { height: 50, borderRadius: 12, paddingHorizontal: 12, justifyContent: 'center' },
  menuText: { color: '#fff', fontSize: 15.5, fontWeight: '700' },
});
