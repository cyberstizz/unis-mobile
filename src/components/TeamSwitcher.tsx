// src/components/TeamSwitcher.tsx — mobile port of web src/TeamSwitcher.jsx.
// The "Managing Nia Brooks" bar on the artist dashboard, and the switch sheet.
//
// Shown to anyone who helps run another artist's page. The bar, in the
// user's theme, says whose page is open; tapping it lists their own account
// and every page they help with.
import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowLeftRight, Check } from 'lucide-react-native';
import { useTeam, type TeamMembership } from '../context/TeamContext';
import { buildUrl } from '../utils/buildUrl';
import { useUnisTheme } from '../theme/unisTheme';
import Sheet from './ui/Sheet';

export const TeamAvatar = ({ src, name, size = 36 }: { src?: string | null; name?: string; size?: number }) => (
  src
    ? <Image source={{ uri: buildUrl(src) || undefined }} style={{ width: size, height: size, borderRadius: size / 2 }} />
    : <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.42 }}>{(name || '?').charAt(0).toUpperCase()}</Text>
    </View>
);

export default function TeamSwitcher({ me }: { me?: { username?: string; photoUrl?: string | null } | null }) {
  const { managing, acting, startActing, stopActing } = useTeam();
  const t = useUnisTheme();
  const [open, setOpen] = useState(false);
  if (!managing.length && !acting) return null;

  const pickMe = () => { stopActing(); setOpen(false); };
  const pick = (m: TeamMembership) => { startActing(m); setOpen(false); };

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[styles.bar, { borderColor: t.border, backgroundColor: acting ? t.primary : t.soft }]}
        accessibilityRole="button"
        accessibilityLabel={acting ? `Managing ${acting.username}. Switch page` : 'Your page. Switch to an artist you help'}
      >
        {acting ? <TeamAvatar src={acting.photoUrl} name={acting.username} size={30} /> : <TeamAvatar src={me?.photoUrl} name={me?.username} size={30} />}
        <Text style={styles.text} numberOfLines={1}>
          {acting ? (
            <>
              <Text style={styles.dim}>Managing </Text><Text style={styles.b}>{acting.username}</Text>
              {acting.role === 'VIEWER' && <Text style={styles.dim}> · View only</Text>}
            </>
          ) : (
            <><Text style={styles.dim}>Your page · </Text><Text style={styles.b}>switch to an artist you help</Text></>
          )}
        </Text>
        <ArrowLeftRight size={18} color="#fff" />
      </Pressable>

      <Sheet visible={open} onClose={() => setOpen(false)} title="Switch to">
        <View style={{ gap: 4 }}>
          <Pressable onPress={pickMe} style={[styles.row, !acting && { backgroundColor: t.soft }]} accessibilityState={{ selected: !acting }}>
            <TeamAvatar src={me?.photoUrl} name={me?.username} size={42} />
            <View style={{ flex: 1 }}><Text style={styles.b}>{me?.username}</Text><Text style={styles.em}>Your own account</Text></View>
            {!acting && <Check size={18} color={t.textAccent} />}
          </Pressable>
          {managing.map((m) => {
            const on = acting?.artistId === m.artistId;
            return (
              <Pressable key={m.artistId} onPress={() => pick(m)} style={[styles.row, on && { backgroundColor: t.soft }]} accessibilityState={{ selected: on }}>
                <TeamAvatar src={m.photoUrl} name={m.username} size={42} />
                <View style={{ flex: 1 }}><Text style={styles.b}>{m.username}</Text><Text style={styles.em}>{m.role === 'VIEWER' ? 'Viewer' : 'Manager'}</Text></View>
                {on && <Check size={18} color={t.textAccent} />}
              </Pressable>
            );
          })}
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1, marginBottom: 12 },
  text: { flex: 1, color: '#fff', fontSize: 14 },
  dim: { color: 'rgba(255,255,255,0.75)', fontWeight: '600' },
  b: { color: '#fff', fontWeight: '800', fontSize: 15 },
  em: { color: 'rgba(255,255,255,0.6)', fontSize: 13, marginTop: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14 },
});
