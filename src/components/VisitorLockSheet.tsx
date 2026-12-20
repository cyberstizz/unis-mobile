// src/components/VisitorLockSheet.tsx — mobile port of web components/VisitorLockSheet.jsx.
//
// What a visitor sees instead of the voting or upload wizard. Visitors joined
// from outside an open area (utils/visitor). They can't vote or upload until
// their own city opens; the server refuses both anyway (VISITOR_NO_VOTE /
// VISITOR_UPLOAD_LOCKED). This sheet says why, shows how close their city is,
// and turns the moment into a reason to share their code.
//
//   kind="vote"    "Harlem votes on Harlem."  Keep listening | Share my code
//   kind="upload"  "Uploads open with Dallas." Got it
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import useRegionProgress from '../hooks/useRegionProgress';
import { OPEN_AREA_NAME, shareVisitorCode, visitorCity, visitorPlace } from '../utils/visitor';
import { useUnisTheme } from '../theme/unisTheme';
import Sheet from './ui/Sheet';
import { Em } from './ui/kit';

const count = (n: any) => Number(n || 0).toLocaleString('en-US');

/** "312 of 1,000" with a bar, for the visitor's own city. */
export const VisitorMeter: React.FC<{ user: any }> = ({ user }) => {
  const t = useUnisTheme();
  const city = visitorCity(user);
  const { loading, progress } = useRegionProgress(user?.visitorStateCode, user?.visitorCity);
  if (!user?.visitorCity) return null;
  const pct = progress ? Math.max(0, Math.min(100, Number(progress.progressPercent) || 0)) : 0;
  const left = progress ? Math.max(0, Number(progress.threshold) - Number(progress.signupCount)) : 0;
  let line;
  if (loading && !progress) line = 'Counting…';
  else if (!progress) line = 'We couldn’t load the count just now.';
  else if (progress.readyToActivate) line = `${city} hit its number. It opens soon.`;
  else line = `${count(left)} more and ${city} opens. Your code brings it closer.`;
  return (
    <View style={styles.meter}>
      <View style={styles.meterTop}>
        <Text style={styles.meterCity}>{city}</Text>
        {progress && <Text style={styles.meterCount}>{count(progress.signupCount)} of {count(progress.threshold)}</Text>}
      </View>
      <View style={styles.bar} accessibilityRole="progressbar" accessibilityLabel={`${city} sign-ups`} accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}>
        <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: t.primary }]} />
      </View>
      <Text style={styles.meterLine} accessibilityLiveRegion="polite">{line}</Text>
    </View>
  );
};

const VisitorLockSheet: React.FC<{ visible?: boolean; kind?: 'vote' | 'upload'; nomineeName?: string; onClose: () => void }> = ({ visible = true, kind = 'vote', nomineeName = '', onClose }) => {
  const { user } = useAuth();
  const feedback = useFeedback();
  const t = useUnisTheme();
  const place = visitorPlace(user) || 'your city';
  const city = visitorCity(user);
  const isVote = kind === 'vote';
  return (
    <Sheet visible={visible} onClose={onClose} bare>
      <View style={{ alignItems: 'center', gap: 12, paddingTop: 8 }}>
        <View style={[styles.icon, { backgroundColor: t.soft }]}>
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
            <Rect x={5} y={11} width={14} height={10} rx={2} /><Path d="M8 11V8a4 4 0 018 0v3" />
          </Svg>
        </View>
        {isVote ? (
          <>
            <Text style={styles.title}>{OPEN_AREA_NAME} votes on <Em style={{ fontSize: 26 }} color="#fff">{OPEN_AREA_NAME}.</Em></Text>
            <Text style={styles.body}>
              You’re visiting from {place}. Your plays and likes still support{nomineeName ? ` ${nomineeName}` : ' this artist'}. Your vote opens the day {city} does.
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.title}>Uploads open with <Em style={{ fontSize: 26 }} color="#fff">{city}.</Em></Text>
            <Text style={styles.body}>
              Your artist name is held. Until {city} opens you can listen, follow, comment and message like everyone else, and your songs go up on day one.
            </Text>
          </>
        )}
        <VisitorMeter user={user} />
        {isVote ? (
          <View style={styles.actions}>
            <Pressable onPress={onClose} style={[styles.btn, styles.ghost]}><Text style={styles.btnText}>Keep listening</Text></Pressable>
            <Pressable onPress={() => shareVisitorCode(user, feedback)} style={[styles.btn, { backgroundColor: t.primary }]}><Text style={styles.btnText}>Share my code</Text></Pressable>
          </View>
        ) : (
          <Pressable onPress={onClose} style={[styles.btn, { backgroundColor: t.primary, alignSelf: 'stretch' }]}><Text style={styles.btnText}>Got it</Text></Pressable>
        )}
      </View>
    </Sheet>
  );
};

export default VisitorLockSheet;

const styles = StyleSheet.create({
  icon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#fff', fontSize: 24, fontWeight: '800', textAlign: 'center' },
  body: { color: 'rgba(255,255,255,0.75)', fontSize: 14.5, lineHeight: 21, textAlign: 'center' },
  meter: { alignSelf: 'stretch', padding: 14, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', gap: 8, marginTop: 4 },
  meterTop: { flexDirection: 'row', justifyContent: 'space-between' },
  meterCity: { color: '#fff', fontWeight: '800', fontSize: 14.5 },
  meterCount: { color: 'rgba(255,255,255,0.7)', fontSize: 13 },
  bar: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  meterLine: { color: 'rgba(255,255,255,0.7)', fontSize: 13 },
  actions: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 6 },
  btn: { flex: 1, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  ghost: { backgroundColor: 'rgba(255,255,255,0.08)' },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
