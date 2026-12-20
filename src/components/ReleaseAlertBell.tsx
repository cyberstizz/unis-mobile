// src/components/ReleaseAlertBell.tsx — mobile port of web src/ReleaseAlertBell.jsx.
//
// The bell next to Following on an artist's page. Following turns release
// alerts on (every release); the bell opens a sheet: Every release · Big
// releases only (albums, EPs, mixtapes) · Off. AlertLevelSheet is exported
// for Settings → "Choose per artist".
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Bell, BellOff, BellRing, Check } from 'lucide-react-native';
import Sheet from './ui/Sheet';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { ALERT_LEVELS, fetchFollowLevel, levelLabel, saveFollowLevel, type AlertLevel } from '../utils/releaseAlerts';
import { useUnisTheme, mix } from '../theme/unisTheme';

export const LevelIcon: React.FC<{ level: string; size?: number; color?: string }> = ({ level, size = 19, color = '#fff' }) => {
  if (level === 'OFF') return <BellOff size={size} color={color} />;
  if (level === 'MAJOR') return <Bell size={size} color={color} />;
  return <BellRing size={size} color={color} />;
};

export const AlertLevelSheet: React.FC<{ artistName: string; level: string; onPick: (l: AlertLevel) => void; onClose: () => void; saving?: boolean; visible?: boolean }> = ({ artistName, level, onPick, onClose, saving, visible = true }) => {
  const t = useUnisTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title={`Release alerts from ${artistName}`} subtitle="In Messages, and by email if you have it on.">
      <View style={{ gap: 8 }} accessibilityRole="radiogroup">
        {ALERT_LEVELS.map((l) => {
          const on = l.key === level;
          return (
            <Pressable key={l.key} onPress={() => onPick(l.key)} disabled={saving} style={[styles.level, on && { borderColor: t.primary, backgroundColor: t.soft }]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
              <View style={styles.levelIcon}><LevelIcon level={l.key} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.levelTitle}>{l.label}</Text>
                <Text style={styles.levelSub}>{l.sub}</Text>
              </View>
              {on && <Check size={18} color={mix(t.primary, '#ffffff', 0.45)} />}
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
};

export default function ReleaseAlertBell({ artistId, artistName, isFollowing, style }: { artistId: string; artistName: string; isFollowing: boolean; style?: any }) {
  const feedback = useFeedback();
  const [level, setLevel] = useState<AlertLevel>('ALL');
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    if (!artistId || !isFollowing) return undefined;
    let active = true;
    fetchFollowLevel(artistId)
      .then((d: any) => { if (active && d?.level) setLevel(d.level); })
      .catch((err: any) => console.error('Alert level failed:', err?.message));
    return () => { active = false; };
  }, [artistId, isFollowing]);

  useEffect(() => {
    if (!isFollowing) setLevel('ALL');
    return load();
  }, [isFollowing, load]);

  if (!isFollowing) return null;

  const pick = async (next: AlertLevel) => {
    if (next === level) { setOpen(false); return; }
    const before = level;
    setLevel(next);
    setSaving(true);
    try {
      await saveFollowLevel(artistId, next);
      feedback.success(next === 'OFF' ? `Release alerts from ${artistName} are off` : `${levelLabel(next)} from ${artistName}`);
      setOpen(false);
    } catch (err) {
      setLevel(before);
      feedback.error(errorMessage(err, "Couldn't change your alerts. Try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={[styles.bell, level === 'OFF' && { opacity: 0.6 }, style]} accessibilityLabel={`Release alerts: ${levelLabel(level)}`}>
        <LevelIcon level={level} />
      </Pressable>
      <AlertLevelSheet visible={open} artistName={artistName} level={level} saving={saving} onPick={pick} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  bell: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.07)' },
  level: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.1)' },
  levelIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  levelTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  levelSub: { color: 'rgba(255,255,255,0.62)', fontSize: 12.5, marginTop: 2 },
});
