// src/components/NewReleaseWizard.tsx — mobile port of web src/NewReleaseWizard.jsx.
// Create or edit an album, EP, mixtape or single.
//
// Three steps: 1 details (cover, title, type), 2 songs (pick from the
// artist's songs or upload new, put them in order), 3 review + publish. Unis
// suggests the type from the length (store rules); the artist decides. Songs
// keep their own plays, likes, votes and races.
//
// Phone difference: web reorders by drag; here each song has up and down
// arrows (the app has no drag-list library, and arrows work with a screen
// reader too).
import React, { useEffect, useMemo, useState } from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { ArrowDown, ArrowUp, Check, ChevronRight, ImagePlus, Plus, Upload, X } from 'lucide-react-native';
import axiosInstance from '../services/axiosInstance';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { buildUrl } from '../utils/buildUrl';
import { RELEASE_TYPES, RELEASE_TYPE_LABEL, suggestReleaseType, toSeconds, formatReleaseLength, type ReleaseType } from '../utils/releases';
import { useUnisTheme } from '../theme/unisTheme';

const fmtTime = (d: any) => {
  const s = toSeconds(d);
  return s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '';
};

interface Props {
  open: boolean;
  onClose: () => void;
  songs?: any[];
  release?: any | null;
  onSaved?: (data: any) => void;
  onUploadNew?: () => void;
  followerCount?: number | null;
}

export default function NewReleaseWizard({ open, onClose, songs = [], release = null, onSaved, onUploadNew, followerCount = null }: Props) {
  const feedback = useFeedback();
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const editing = !!release;
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<ReleaseType>('SINGLE');
  const [typeTouched, setTypeTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [cover, setCover] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notify, setNotify] = useState(true);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open) return;
    setStep(1); setPicking(false); setSaving(false); setCover(null); setNotify(true); setNote('');
    if (release) {
      setTitle(release.title || '');
      setType(release.type || 'SINGLE');
      setTypeTouched(true);
      setDescription(release.description || '');
      setCoverPreview(buildUrl(release.coverUrl) || null);
      setOrder((release.trackIds || []).slice());
    } else {
      setTitle(''); setType('SINGLE'); setTypeTouched(false); setDescription(''); setCoverPreview(null); setOrder([]);
    }
  }, [open, release]);

  const byId = useMemo(() => Object.fromEntries(songs.map((s) => [s.songId, s])), [songs]);
  const chosen = order.map((id) => byId[id]).filter(Boolean);
  const totalSec = chosen.reduce((sum, s) => sum + toSeconds(s.duration), 0);
  const suggestion = suggestReleaseType(chosen.length, totalSec);
  const thisId = release?.releaseId || null;
  const available = songs.filter((s) => !order.includes(s.songId) && (!s.releaseId || s.releaseId === thisId));

  useEffect(() => { if (!typeTouched && chosen.length) setType(suggestion); }, [suggestion, typeTouched, chosen.length]);

  const pickCover = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, allowsEditing: true, aspect: [1, 1] });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    if (a.fileSize && a.fileSize > 10 * 1024 * 1024) { feedback.error('That image is over 10 MB. Choose a smaller one.'); return; }
    const ext = (a.uri.split('.').pop() || 'jpg').toLowerCase();
    setCover({ uri: a.uri, name: a.fileName || `cover.${ext}`, type: a.mimeType || `image/${ext === 'png' ? 'png' : 'jpeg'}` });
    setCoverPreview(a.uri);
  };

  const move = (i: number, dir: -1 | 1) => setOrder((list) => {
    const j = i + dir;
    if (j < 0 || j >= list.length) return list;
    const next = list.slice();
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  const publish = async () => {
    setSaving(true);
    try {
      const form = new FormData();
      form.append('release', JSON.stringify({
        title: title.trim(),
        type,
        description: description.trim() || null,
        songIds: order,
        ...(editing ? {} : { notifyFollowers: notify, followerNote: notify ? note.trim() || null : null }),
      }));
      if (cover) form.append('cover', cover as any);
      const res = editing
        ? await axiosInstance.patch(`/v1/releases/${release.releaseId}`, form)
        : await axiosInstance.post('/v1/releases', form);
      feedback.success(editing ? `Saved ${title.trim()}` : notify ? `Published ${title.trim()} · your followers are getting it` : `Published ${title.trim()}`);
      onSaved?.(res.data);
      onClose();
    } catch (err) {
      feedback.error(errorMessage(err, editing ? "Couldn't save the release. Try again." : "Couldn't publish the release. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const label = RELEASE_TYPE_LABEL[type] || 'Release';
  const lengthLine = `${chosen.length} song${chosen.length === 1 ? '' : 's'}${totalSec ? ` · ${formatReleaseLength(totalSec * 1000)}` : ''}`;
  const heading = step === 1 ? (editing ? 'Edit release' : 'New release') : step === 2 ? `Songs on ${title.trim() || 'this release'}` : 'Review';

  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => { if (!saving) onClose(); }}>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.head, { paddingTop: insets.top + 8 }]}>
          <Pressable onPress={onClose} disabled={saving} style={styles.close} accessibilityLabel="Close"><X size={20} color="#fff" /></Pressable>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{heading}</Text>
        </View>
        <View style={styles.steps}>{[1, 2, 3].map((n) => <View key={n} style={[styles.stepSeg, n <= step && { backgroundColor: t.primary }]} />)}</View>
        <Text style={styles.stepNote}>Step {step} of 3</Text>

        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
          {step === 1 && (
            <>
              <View style={styles.coverRow}>
                <Pressable onPress={pickCover} style={styles.coverPick} accessibilityLabel={coverPreview ? 'Change cover' : 'Add cover'}>
                  {coverPreview ? <Image source={{ uri: coverPreview }} style={StyleSheet.absoluteFill} /> : <><ImagePlus size={26} color="rgba(255,255,255,0.8)" /><Text style={styles.coverText}>Add cover</Text></>}
                </Pressable>
                <Text style={styles.hint}>Square, at least 1400 × 1400. It becomes the whole page’s colour.{!coverPreview && ' No cover? We use the first song’s artwork.'}</Text>
              </View>
              <Text style={styles.label}>Title</Text>
              <TextInput value={title} onChangeText={setTitle} maxLength={120} placeholder="Name your release" placeholderTextColor="rgba(255,255,255,0.4)" style={styles.input} />
              <Text style={styles.label}>Type</Text>
              <View style={styles.seg} accessibilityRole="radiogroup">
                {RELEASE_TYPES.map((k) => {
                  const on = type === k;
                  return (
                    <Pressable key={k} onPress={() => { setType(k); setTypeTouched(true); }} style={[styles.segBtn, on && { backgroundColor: t.primary }]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                      <Text style={[styles.segText, on && { color: '#fff' }]}>{RELEASE_TYPE_LABEL[k]}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={styles.hint}>We suggest a type from the length (4–6 songs under 30 min is an EP), but it’s your call.</Text>
              <Text style={styles.label}>About it <Text style={styles.optional}>(optional)</Text></Text>
              <TextInput value={description} onChangeText={setDescription} maxLength={2000} multiline placeholder="The story behind it, who you made it with…" placeholderTextColor="rgba(255,255,255,0.4)" style={[styles.input, styles.area]} />
            </>
          )}

          {step === 2 && (
            <>
              {chosen.length > 0 ? chosen.map((s, i) => (
                <View key={s.songId} style={styles.song}>
                  <Text style={styles.songNum}>{i + 1}</Text>
                  <Text style={styles.songTitle} numberOfLines={1}>{s.title}</Text>
                  <Text style={styles.songTime}>{fmtTime(s.duration)}</Text>
                  <Pressable onPress={() => move(i, -1)} disabled={i === 0} style={[styles.iconBtn, i === 0 && { opacity: 0.3 }]} accessibilityLabel={`Move ${s.title} up`}><ArrowUp size={16} color="#fff" /></Pressable>
                  <Pressable onPress={() => move(i, 1)} disabled={i === chosen.length - 1} style={[styles.iconBtn, i === chosen.length - 1 && { opacity: 0.3 }]} accessibilityLabel={`Move ${s.title} down`}><ArrowDown size={16} color="#fff" /></Pressable>
                  <Pressable onPress={() => setOrder((l) => l.filter((x) => x !== s.songId))} style={styles.iconBtn} accessibilityLabel={`Take ${s.title} off`}><X size={16} color="rgba(255,255,255,0.7)" /></Pressable>
                </View>
              )) : <Text style={styles.empty}>No songs yet. Add songs you’ve uploaded, or upload new ones.</Text>}

              <View style={styles.adders}>
                <Pressable onPress={() => setPicking((v) => !v)} style={[styles.chip, picking && { backgroundColor: t.soft, borderColor: t.primary }]} accessibilityState={{ expanded: picking }}>
                  <Plus size={16} color="#fff" /><Text style={styles.chipText}>From your songs</Text>
                </Pressable>
                {onUploadNew && (
                  <Pressable onPress={onUploadNew} style={styles.chip}><Upload size={16} color="#fff" /><Text style={styles.chipText}>Upload new</Text></Pressable>
                )}
              </View>
              {picking && (
                <View style={styles.pick}>
                  {available.length === 0 && <Text style={styles.empty}>Every song is already on a release.</Text>}
                  {available.map((s) => (
                    <Pressable key={s.songId} onPress={() => setOrder((l) => [...l, s.songId])} style={styles.pickRow} accessibilityLabel={`Add ${s.title}`}>
                      {s.artworkUrl ? <Image source={{ uri: buildUrl(s.artworkUrl) || undefined }} style={styles.pickArt} /> : <View style={[styles.pickArt, { backgroundColor: t.soft }]} />}
                      <Text style={styles.songTitle} numberOfLines={1}>{s.title}</Text>
                      <Text style={styles.songTime}>{fmtTime(s.duration)}</Text>
                      <Plus size={17} color={t.textAccent} />
                    </Pressable>
                  ))}
                </View>
              )}
              {chosen.length > 0 && (
                <Text style={styles.note}>{lengthLine} — most apps would call this <Text style={{ fontWeight: '800', color: '#fff' }}>{suggestion === 'ALBUM' ? 'an album' : suggestion === 'EP' ? 'an EP' : 'a single'}</Text>. Use the arrows to reorder.</Text>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <View style={styles.review}>
                {coverPreview || chosen[0]?.artworkUrl
                  ? <Image source={{ uri: coverPreview || buildUrl(chosen[0]?.artworkUrl) || undefined }} style={styles.reviewArt} />
                  : <View style={[styles.reviewArt, { backgroundColor: t.soft }]} />}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.reviewType, { color: t.textAccent }]}>{label.toUpperCase()}</Text>
                  <Text style={styles.reviewTitle} numberOfLines={2}>{title.trim()}</Text>
                  <Text style={styles.songTime}>{lengthLine}</Text>
                </View>
              </View>
              <View style={styles.toggle}>
                <View style={{ flex: 1 }}><Text style={styles.toggleB}>Out now</Text><Text style={styles.toggleS}>Goes live the moment you publish.</Text></View>
                <Switch value disabled trackColor={{ false: 'rgba(255,255,255,0.2)', true: t.primary }} thumbColor="#fff" accessibilityLabel="Out now" />
              </View>
              {!editing && (
                <>
                  <View style={styles.toggle}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.toggleB}>Tell my followers</Text>
                      <Text style={styles.toggleS}>
                        {followerCount === 0
                          ? 'No followers yet. Anyone who follows you later sees what you put out next.'
                          : `${followerCount ? `${Number(followerCount).toLocaleString('en-US')} ${followerCount === 1 ? 'follower gets' : 'followers get'}` : 'Your followers get'} it in Messages; those with email on get it in tonight’s email.`}
                      </Text>
                    </View>
                    <Switch value={notify} onValueChange={setNotify} disabled={saving} trackColor={{ false: 'rgba(255,255,255,0.2)', true: t.primary }} thumbColor="#fff" accessibilityLabel="Tell my followers" />
                  </View>
                  {notify && (
                    <>
                      <Text style={styles.label}>A note for your followers <Text style={styles.optional}>(optional)</Text></Text>
                      <TextInput value={note} onChangeText={(v) => setNote(v.slice(0, 280))} maxLength={280} multiline editable={!saving} placeholder="What should they know about it?" placeholderTextColor="rgba(255,255,255,0.4)" style={[styles.input, styles.area]} />
                      <Text style={styles.count}>{note.length} / 280</Text>
                    </>
                  )}
                </>
              )}
              <Text style={styles.dashed}>Songs keep their own plays, likes and votes. Putting them on a release never resets anything.</Text>
            </>
          )}
        </ScrollView>

        <View style={[styles.foot, { paddingBottom: insets.bottom + 12 }]}>
          {step > 1 && <Pressable onPress={() => setStep(step - 1)} disabled={saving} style={styles.back}><Text style={styles.backText}>Back</Text></Pressable>}
          {step === 1 && <Pressable onPress={() => setStep(2)} disabled={!title.trim()} style={[styles.go, { backgroundColor: t.primary, opacity: title.trim() ? 1 : 0.5 }]}><ChevronRight size={18} color="#fff" /><Text style={styles.goText}>Next: pick songs</Text></Pressable>}
          {step === 2 && <Pressable onPress={() => setStep(3)} disabled={!chosen.length} style={[styles.go, { backgroundColor: t.primary, opacity: chosen.length ? 1 : 0.5 }]}><ChevronRight size={18} color="#fff" /><Text style={styles.goText}>Next: review</Text></Pressable>}
          {step === 3 && <Pressable onPress={publish} disabled={saving} style={[styles.go, { backgroundColor: t.primary, opacity: saving ? 0.6 : 1 }]}><Check size={18} color="#fff" /><Text style={styles.goText}>{saving ? (editing ? 'Saving…' : 'Publishing…') : (editing ? 'Save changes' : `Publish ${label}`)}</Text></Pressable>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  title: { flex: 1, color: '#fff', fontSize: 19, fontWeight: '800' },
  steps: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, marginTop: 12 },
  stepSeg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.15)' },
  stepNote: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '700', paddingHorizontal: 16, marginTop: 6 },
  coverRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 8 },
  coverPick: { width: 112, height: 112, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 4, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.3)' },
  coverText: { color: 'rgba(255,255,255,0.8)', fontSize: 12.5, fontWeight: '700' },
  label: { color: '#fff', fontSize: 14, fontWeight: '800', marginTop: 16, marginBottom: 6 },
  optional: { color: 'rgba(255,255,255,0.5)', fontWeight: '500', fontStyle: 'italic' },
  input: { color: '#fff', fontSize: 16, minHeight: 48, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.07)' },
  area: { minHeight: 96, textAlignVertical: 'top' },
  hint: { flex: 1, color: 'rgba(255,255,255,0.55)', fontSize: 12.5, lineHeight: 17, marginTop: 6 },
  seg: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  segBtn: { paddingHorizontal: 14, height: 38, borderRadius: 19, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  segText: { color: 'rgba(255,255,255,0.8)', fontSize: 14, fontWeight: '800' },
  song: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  songNum: { width: 22, color: 'rgba(255,255,255,0.55)', fontSize: 14, fontWeight: '800', textAlign: 'center' },
  songTitle: { flex: 1, color: '#fff', fontSize: 14.5, fontWeight: '700' },
  songTime: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5 },
  iconBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  empty: { color: 'rgba(255,255,255,0.6)', fontSize: 14, lineHeight: 20, paddingVertical: 12 },
  adders: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  chipText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  pick: { marginTop: 10, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.04)', paddingHorizontal: 8 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  pickArt: { width: 40, height: 40, borderRadius: 6 },
  note: { color: 'rgba(255,255,255,0.7)', fontSize: 13, lineHeight: 19, marginTop: 14 },
  review: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  reviewArt: { width: 110, height: 110, borderRadius: 10 },
  reviewType: { fontSize: 11.5, fontWeight: '800', letterSpacing: 1 },
  reviewTitle: { color: '#fff', fontSize: 22, fontWeight: '800', marginVertical: 2 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  toggleB: { color: '#fff', fontSize: 15, fontWeight: '800' },
  toggleS: { color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 18, marginTop: 2 },
  count: { color: 'rgba(255,255,255,0.5)', fontSize: 12, textAlign: 'right', marginTop: 4 },
  dashed: { color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 18, marginTop: 16, padding: 12, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.2)' },
  foot: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
  back: { height: 50, paddingHorizontal: 20, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  backText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  go: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 50, borderRadius: 25 },
  goText: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
});
