// src/components/ReleaseAlertSettings.tsx — mobile port of web
// src/ReleaseAlertSettings.jsx. Settings → Release alerts (artist dashboard
// and listener settings).
//
//   In Unis            the "New releases" row in Messages, NEW tags
//   By email           at most one email a day, only when there's something new
//   Choose per artist  every followed artist's bell in one list
//
// Also exports SettingSwitch, the on/off row used by AnnounceWinsSetting.
import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { buildUrl } from '../utils/buildUrl';
import {
  ALERT_LEVELS, fetchAlertSettings, fetchFollowedArtists, levelLabel, saveAlertSettings, saveFollowLevel, type AlertLevel,
} from '../utils/releaseAlerts';
import { useUnisTheme } from '../theme/unisTheme';
import Sheet from './ui/Sheet';
import { SERIF } from './ui/kit';

const SHORT: Record<AlertLevel, string> = { ALL: 'Every', MAJOR: 'Big only', OFF: 'Off' };

export function SettingSwitch({ title, sub, on, label, onChange, disabled }: {
  title: string; sub: string; on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  const t = useUnisTheme();
  return (
    <View style={styles.setting}>
      <View style={{ flex: 1 }}>
        <Text style={styles.strong}>{title}</Text>
        <Text style={styles.sub}>{sub}</Text>
      </View>
      <Switch
        value={on}
        onValueChange={onChange}
        disabled={disabled}
        accessibilityLabel={label}
        trackColor={{ false: 'rgba(255,255,255,0.2)', true: t.primary }}
        thumbColor="#fff"
        ios_backgroundColor="rgba(255,255,255,0.2)"
      />
    </View>
  );
}

function PerArtistSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const feedback = useFeedback();
  const t = useUnisTheme();
  const [artists, setArtists] = useState<any[] | null>(null);
  const [error, setError] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    setArtists(null);
    setError(false);
    fetchFollowedArtists()
      .then((list) => { if (active) setArtists(list); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [visible]);

  const change = async (a: any, level: AlertLevel) => {
    if (a.level === level) return;
    setSavingId(a.artistId);
    setArtists((list) => (list || []).map((x) => (x.artistId === a.artistId ? { ...x, level } : x)));
    try {
      await saveFollowLevel(a.artistId, level);
      feedback.success(level === 'OFF' ? `Alerts from ${a.name} are off` : `${levelLabel(level)} from ${a.name}`);
    } catch (err) {
      setArtists((list) => (list || []).map((x) => (x.artistId === a.artistId ? { ...x, level: a.level } : x)));
      feedback.error(errorMessage(err, "Couldn't change that. Try again."));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Alerts per artist" subtitle="Every release, big releases only (albums, EPs, mixtapes), or off." fullHeight>
      {error ? <Text style={styles.empty}>Couldn’t load the artists you follow. Try again later.</Text>
        : artists === null ? <Text style={styles.empty}>Loading…</Text>
          : artists.length === 0 ? <Text style={styles.empty}>You don’t follow any artists yet. Follow one from their page and their new music shows up here.</Text>
            : artists.map((a) => (
              <View key={a.artistId} style={styles.perRow}>
                {a.photoUrl
                  ? <Image source={{ uri: buildUrl(a.photoUrl) || undefined }} style={styles.face} />
                  : <View style={[styles.face, { alignItems: 'center', justifyContent: 'center' }]}><Text style={styles.faceText}>{(a.name || '?').charAt(0).toUpperCase()}</Text></View>}
                <Text style={styles.perName} numberOfLines={1}>{a.name}</Text>
                <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel={`Alerts from ${a.name}`}>
                  {ALERT_LEVELS.map((l) => {
                    const on = a.level === l.key;
                    return (
                      <Pressable key={l.key} onPress={() => change(a, l.key)} disabled={savingId === a.artistId} style={[styles.segBtn, on && { backgroundColor: t.primary }]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                        <Text style={[styles.segText, on && { color: '#fff' }]}>{SHORT[l.key]}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
    </Sheet>
  );
}

export default function ReleaseAlertSettings({ accountEmailsOff = false }: { accountEmailsOff?: boolean }) {
  const feedback = useFeedback();
  const [settings, setSettings] = useState<any>(null);
  const [perOpen, setPerOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetchAlertSettings()
      .then((s: any) => { if (active) setSettings(s || { inApp: true, email: true }); })
      .catch(() => { if (active) setSettings({ inApp: true, email: true, failed: true }); });
    return () => { active = false; };
  }, []);

  const save = async (patch: { inApp?: boolean; email?: boolean }, message: string) => {
    const before = settings;
    setSettings((s: any) => ({ ...s, ...patch }));
    try {
      const saved = await saveAlertSettings(patch);
      if (saved) setSettings(saved);
      feedback.success(message);
    } catch (err) {
      setSettings(before);
      feedback.error(errorMessage(err, "Couldn't save that. Try again."));
    }
  };

  return (
    <View style={styles.panel}>
      <Text style={styles.h}>Release <Text style={styles.em}>alerts</Text></Text>
      <SettingSwitch
        title="In Unis"
        sub="New music from artists you follow, in Messages."
        on={Boolean(settings?.inApp)}
        label="Release alerts in Unis"
        disabled={!settings}
        onChange={(v) => save({ inApp: v }, v ? 'Release alerts are on in Unis' : 'Release alerts are off in Unis')}
      />
      <SettingSwitch
        title="By email"
        sub={`One email a day at most, only when there’s something new.${accountEmailsOff ? ' Turn on email notifications below to get it.' : ''}`}
        on={Boolean(settings?.email)}
        label="Release alerts by email"
        disabled={!settings}
        onChange={(v) => save({ email: v }, v ? 'Release emails are on' : 'Release emails are off')}
      />
      <Pressable onPress={() => setPerOpen(true)} style={styles.linkRow} accessibilityRole="button">
        <Text style={styles.linkText}>Choose per artist</Text><ChevronRight size={16} color="rgba(255,255,255,0.6)" />
      </Pressable>
      <PerArtistSheet visible={perOpen} onClose={() => setPerOpen(false)} />
    </View>
  );
}

export const settingStyles = StyleSheet.create({
  panel: { padding: 16, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', marginBottom: 14 },
  h: { color: '#fff', fontSize: 20, fontWeight: '800', marginBottom: 4 },
  em: { fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400' },
});

const styles = StyleSheet.create({
  ...settingStyles,
  setting: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  strong: { color: '#fff', fontSize: 15, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 18, marginTop: 2 },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 48 },
  linkText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  empty: { color: 'rgba(255,255,255,0.65)', fontSize: 14, lineHeight: 20, paddingVertical: 16 },
  perRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  face: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)' },
  faceText: { color: '#fff', fontWeight: '800' },
  perName: { flex: 1, color: '#fff', fontSize: 14.5, fontWeight: '700' },
  seg: { flexDirection: 'row', padding: 2, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  segBtn: { paddingHorizontal: 9, height: 30, borderRadius: 999, justifyContent: 'center' },
  segText: { color: 'rgba(255,255,255,0.75)', fontSize: 12, fontWeight: '800' },
});
