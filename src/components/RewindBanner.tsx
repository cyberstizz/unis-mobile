// src/components/RewindBanner.tsx — mobile port of web src/components/RewindBanner.jsx.
//
// Home's "Rewind 2026 is ready" banner. Shows Dec 1 – Jan 15 only, to
// signed-in listeners whose Rewind is ready. Outside those dates it renders
// nothing and makes no request. GET /v1/stats/rewind/status.
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import axiosInstance from '../services/axiosInstance';
import { useAuth } from '../context/AuthContext';
import { openScreen } from '../navigation/navigationRef';
import { useUnisTheme, mix } from '../theme/unisTheme';

// Same window as the server (America/New_York): December, or Jan 1–15.
export const inRewindWindow = (): boolean => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric' }).formatToParts(new Date());
    const month = Number(parts.find((p) => p.type === 'month')?.value);
    const day = Number(parts.find((p) => p.type === 'day')?.value);
    return month === 12 || (month === 1 && day <= 15);
  } catch {
    const d = new Date();
    return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 15);
  }
};

export default function RewindBanner() {
  const { user, isGuest } = useAuth();
  const t = useUnisTheme();
  const [year, setYear] = useState<number | null>(null);
  const signedIn = !!user && !isGuest;

  useEffect(() => {
    if (!signedIn || !inRewindWindow()) return undefined;
    let alive = true;
    axiosInstance.get('/v1/stats/rewind/status')
      .then((res) => { if (alive && res.data?.available) setYear(res.data.bannerYear); })
      .catch(() => {});
    return () => { alive = false; };
  }, [signedIn]);

  if (!year) return null;
  return (
    <View style={styles.wrap} accessibilityLabel={`Rewind ${year}`}>
      <LinearGradient colors={[mix(t.primary, '#07090f', 0.2), '#2a0f3d']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>Rewind {year}</Text>
        <Text style={styles.sub}>Your year on Unis is ready.</Text>
      </View>
      <Pressable onPress={() => openScreen('Rewind', { year })} style={styles.btn} accessibilityRole="button">
        <Text style={styles.btnText}>Watch</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 14, overflow: 'hidden', marginBottom: 12 },
  title: { color: '#fff', fontSize: 18, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, marginTop: 2 },
  btn: { height: 38, paddingHorizontal: 18, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#07090f', fontSize: 14, fontWeight: '800' },
});
