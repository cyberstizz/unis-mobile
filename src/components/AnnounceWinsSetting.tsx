// src/components/AnnounceWinsSetting.tsx — mobile port of web
// src/AnnounceWinsSetting.jsx. Artist dashboard → Settings → Announce my wins.
//
// On (the default): when the artist or one of their songs wins an award, Unis
// can post it on its Instagram and TikTok. Off: Unis doesn't post their wins.
// Their award page and winner email still happen, so they can share it
// themselves. Saves through PATCH /v1/users/{userId}/preferences { announceWins }.
import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import axiosInstance from '../services/axiosInstance';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { SettingSwitch, settingStyles as styles } from './ReleaseAlertSettings';

export default function AnnounceWinsSetting({ userId, initial = true }: { userId?: string | null; initial?: boolean | null }) {
  const feedback = useFeedback();
  const [on, setOn] = useState(initial !== false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setOn(initial !== false); }, [initial]);

  const save = async (value: boolean) => {
    if (!userId) return;
    const before = on;
    setOn(value);
    setSaving(true);
    try {
      await axiosInstance.patch(`/v1/users/${userId}/preferences`, { announceWins: value });
      feedback.success(value ? 'Unis can announce your wins' : 'Unis won’t announce your wins');
    } catch (err) {
      setOn(before);
      feedback.error(errorMessage(err, 'Couldn’t save that. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.panel}>
      <Text style={styles.h}>Announce <Text style={styles.em}>my wins</Text></Text>
      <SettingSwitch
        title="Post my awards on Unis’s socials"
        sub="When you or your songs win, Unis can share it on its Instagram and TikTok. Turn this off and it won’t. You still get your award page to share yourself."
        on={on}
        label="Announce my wins on Unis's social accounts"
        disabled={saving}
        onChange={save}
      />
    </View>
  );
}
