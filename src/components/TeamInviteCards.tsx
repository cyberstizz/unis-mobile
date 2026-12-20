// src/components/TeamInviteCards.tsx — mobile port of web src/TeamInviteCards.jsx.
// Team invites, pinned at the top of Messages. Accept opens the artist's
// dashboard as their team member; Decline removes it.
import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTeam } from '../context/TeamContext';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { buildUrl } from '../utils/buildUrl';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, rgba } from '../theme/unisTheme';

export default function TeamInviteCards() {
  const t = useUnisTheme();
  const { invites, acceptInvite, declineInvite, startActing } = useTeam();
  const feedback = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  if (!invites?.length) return null;

  const accept = async (inv: any) => {
    setBusy(inv.inviteId);
    try {
      const managed = await acceptInvite(inv);
      feedback.success(`You're on ${inv.username}'s team`);
      startActing(managed || { artistId: inv.artistId, username: inv.username, photoUrl: inv.photoUrl, role: inv.role });
      openScreen('ArtistDashboard');
    } catch (err) {
      feedback.error(errorMessage(err, "Couldn't accept the invite. Try again."));
    } finally {
      setBusy(null);
    }
  };
  const decline = async (inv: any) => {
    setBusy(inv.inviteId);
    try {
      await declineInvite(inv);
      feedback.info('Invite declined');
    } catch (err) {
      feedback.error(errorMessage(err, "Couldn't decline the invite. Try again."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: 10, paddingHorizontal: 18, marginTop: 12 }} accessibilityLabel="Team invites">
      {invites.map((inv: any) => {
        const manager = inv.role === 'MANAGER';
        return (
          <View key={inv.inviteId} style={[styles.card, { borderColor: rgba(t.primary, 0.5), backgroundColor: rgba(t.primary, 0.14) }]} accessibilityLabel={`Team invite from ${inv.username}`}>
            <View style={styles.head}>
              {inv.photoUrl
                ? <Image source={{ uri: buildUrl(inv.photoUrl) || undefined }} style={styles.avatar} />
                : <View style={[styles.avatar, styles.initial, { backgroundColor: t.primary }]}><Text style={styles.initialText}>{(inv.username || '?').charAt(0).toUpperCase()}</Text></View>}
              <Text style={styles.headText}><Text style={styles.b}>{inv.username}</Text> invited you to their team as <Text style={styles.b}>{manager ? 'Manager' : 'Viewer'}</Text></Text>
            </View>
            <Text style={styles.text}>
              {manager ? 'You’ll be able to upload music, edit their page and see their stats. Payouts stay with them.' : 'You’ll be able to see their stats, fans and earnings.'}
            </Text>
            <View style={styles.actions}>
              <Pressable onPress={() => accept(inv)} disabled={busy === inv.inviteId} style={[styles.btn, { backgroundColor: t.primary }, busy === inv.inviteId && { opacity: 0.6 }]}><Text style={styles.btnText}>Accept</Text></Pressable>
              <Pressable onPress={() => decline(inv)} disabled={busy === inv.inviteId} style={[styles.btn, styles.ghost, busy === inv.inviteId && { opacity: 0.6 }]}><Text style={styles.btnText}>Decline</Text></Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, borderRadius: 16, borderWidth: 1, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  initial: { alignItems: 'center', justifyContent: 'center' },
  initialText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  headText: { flex: 1, color: 'rgba(255,255,255,0.85)', fontSize: 14, lineHeight: 19 },
  b: { color: '#fff', fontWeight: '800' },
  text: { color: 'rgba(255,255,255,0.7)', fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  ghost: { backgroundColor: 'rgba(255,255,255,0.1)' },
  btnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
