// src/screens/PosterScreen.tsx — mobile port of web src/PosterPage.jsx.
// Poster — route 'Poster' { kind: 'song' | 'artist' | 'release', id }.
//
// A letter-size page an artist prints: their art, a 3-inch Unis Code (scans
// from about 2.5 ft, by the 10:1 rule) and 8 tear-off tabs, each with its own
// 2.2 cm code, for corkboards, barbershops and bodegas. "Scan to listen": the
// code opens the song (or artist, or release) page with the artist's
// referral, like every share link. Opened from Poster in the share sheet on
// an artist's own song or page.
//
// On the phone the sheet is shown scaled to fit, and Print builds the same
// page as HTML for expo-print (the system print dialog, which can also save
// a PDF). Save PDF makes the file and opens the share sheet.
import React, { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { ArrowLeft, FileDown, Printer } from 'lucide-react-native';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { shareUrl } from '../utils/shareLink';
import { qrPath, codeInk, QUIET } from '../utils/shareCode';
import { nameOf } from '../utils/displayName';
import { useUnisTheme } from '../theme/unisTheme';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { openScreen } from '../navigation/navigationRef';

const TABS = [0, 1, 2, 3, 4, 5, 6, 7];
interface Poster { title: string; by: string; area: string; art: string | null; round: boolean }

async function loadPoster(kind: string, id: string): Promise<Poster> {
  if (kind === 'song') {
    const { data } = await axiosInstance.get(`/v1/media/song/${id}`);
    return { title: data?.title || 'Untitled', by: nameOf(data?.artist) || '', area: data?.jurisdiction?.name || '', art: buildUrl(data?.artworkUrl) || null, round: false };
  }
  if (kind === 'artist') {
    const { data } = await axiosInstance.get(`/v1/users/profile/${id}`);
    return { title: data?.username || 'Artist', by: '', area: data?.jurisdiction?.name || '', art: buildUrl(data?.photoUrl) || null, round: true };
  }
  if (kind === 'release') {
    const { data } = await axiosInstance.get(`/v1/releases/${id}`);
    const rel = data?.release;
    if (!rel) throw new Error('This release isn’t available.');
    const first = (data?.tracks || [])[0];
    return { title: rel.title || 'Release', by: rel.artistName || '', area: rel.jurisdictionName || first?.jurisdiction?.name || '', art: buildUrl(rel.coverUrl) || buildUrl(first?.artworkUrl) || null, round: false };
  }
  throw new Error('There’s no poster for this page.');
}

const esc = (s: string) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** The printable page. Letter size, no margins; sizes in inches so the code prints at 3 in. */
function posterHtml(p: Poster, code: { size: number; d: string }, ink: string): string {
  const box = code.size + QUIET * 2;
  const svg = (cls: string) => `<svg class="${cls}" viewBox="${-QUIET} ${-QUIET} ${box} ${box}" shape-rendering="crispEdges"><path d="${code.d}" fill="${ink}"/></svg>`;
  const area = p.area || 'your neighborhood';
  const tabs = TABS.map(() => `<div class="tab">${svg('tabcode')}<span class="tabt">${esc(p.title)}</span></div>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page { size: letter; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 8.5in; height: 11in; font-family: -apple-system, 'Helvetica Neue', Roboto, Arial, sans-serif; color: #111; background: #fff; }
.sheet { width: 8.5in; height: 11in; display: flex; flex-direction: column; }
.main { flex: 1; padding: 0.6in 0.6in 0.3in; display: flex; flex-direction: column; gap: 0.4in; }
.top { display: flex; gap: 0.35in; align-items: center; }
.art { width: 3in; height: 3in; flex: none; background: #eee; overflow: hidden; border-radius: 0.12in; }
.art.round { border-radius: 50%; }
.art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.kicker { font-size: 13pt; font-weight: 800; letter-spacing: 0.08em; color: ${ink}; }
.title { font-size: 40pt; line-height: 1.05; font-weight: 800; margin-top: 0.08in; }
.by { font-size: 18pt; color: #444; margin-top: 0.08in; }
.mid { display: flex; gap: 0.4in; align-items: center; }
.code { width: 3in; flex: none; text-align: center; }
.code svg { width: 3in; height: 3in; display: block; }
.addr { font-size: 11pt; font-weight: 700; color: #555; margin-top: 0.05in; }
.head { font-size: 34pt; font-weight: 800; font-style: italic; font-family: Georgia, 'Times New Roman', serif; }
.body { font-size: 14pt; line-height: 1.4; margin-top: 0.12in; color: #222; }
.free { display: flex; gap: 0.12in; align-items: center; margin-top: 0.2in; font-size: 11pt; color: #444; }
.logo { font-weight: 900; font-size: 18pt; color: ${ink}; letter-spacing: -0.02em; }
.tabs { height: 2.1in; display: flex; border-top: 1.5px dashed #999; }
.tab { flex: 1; border-left: 1.5px dashed #999; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; padding: 0.12in 0.04in; gap: 0.06in; }
.tab:first-child { border-left: none; }
.tabcode { width: 2.2cm; height: 2.2cm; }
.tabt { font-size: 8pt; font-weight: 700; text-align: center; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; }
</style></head><body><div class="sheet">
<div class="main">
<div class="top"><div class="art${p.round ? ' round' : ''}">${p.art ? `<img src="${esc(p.art)}"/>` : ''}</div>
<div>${p.area ? `<div class="kicker">${esc(p.area.toUpperCase())}’S OWN</div>` : ''}<div class="title">${esc(p.title)}</div>${p.by ? `<div class="by">${esc(p.by)}</div>` : ''}</div></div>
<div class="mid"><div class="code">${svg('big')}<div class="addr">unismusic.com</div></div>
<div><div class="head">Scan to listen</div><p class="body">Hear ${esc(p.title)} on Unis, where ${esc(area)} decides what’s next. Then vote for it in ${esc(area)}’s daily race.</p>
<div class="free"><span class="logo">unis</span><span>Free. Point your phone camera at the code.</span></div></div></div>
</div>
<div class="tabs">${tabs}</div>
</div></body></html>`;
}

export default function PosterScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const { kind, id } = route.params || {};
  const t = useUnisTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const feedback = useFeedback();
  const [poster, setPoster] = useState<Poster | null>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'print' | 'pdf'>('');

  useEffect(() => {
    let alive = true;
    Promise.all([loadPoster(String(kind), String(id)), shareUrl(String(kind), String(id))])
      .then(([p, u]) => { if (alive) { setPoster(p); setUrl(u); } })
      .catch((err) => {
        console.warn('[Poster] action=load status=fail', err?.message);
        if (alive) setError(err?.response?.data?.error || err?.message || 'The poster didn’t load.');
      });
    return () => { alive = false; };
  }, [kind, id]);

  const ink = codeInk(t.primary);
  const code = url ? qrPath(url) : null;
  const box = code ? code.size + QUIET * 2 : 1;
  const area = poster?.area || 'your neighborhood';

  const print = async () => {
    if (!poster || !code || busy) return;
    setBusy('print');
    try { await Print.printAsync({ html: posterHtml(poster, code, ink), width: 612, height: 792 }); } catch (err) { feedback.error(errorMessage(err, 'Printing didn’t start. Try again.')); } finally { setBusy(''); }
  };
  const savePdf = async () => {
    if (!poster || !code || busy) return;
    setBusy('pdf');
    try {
      const { uri } = await Print.printToFileAsync({ html: posterHtml(poster, code, ink), width: 612, height: 792 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Poster · ${poster.title}`, UTI: 'com.adobe.pdf' });
      else feedback.info('The PDF is ready, but sharing isn’t available on this phone.');
    } catch (err) { feedback.error(errorMessage(err, 'The PDF didn’t make it. Try again.')); } finally { setBusy(''); }
  };

  // On-screen preview: the 8.5 × 11 sheet scaled to the screen width.
  const sheetW = Math.min(width - 32, 520);
  const inch = sheetW / 8.5;
  const Code = ({ size }: { size: number }) => (code ? (
    <Svg width={size} height={size} viewBox={`${-QUIET} ${-QUIET} ${box} ${box}`} accessibilityLabel="Scan code">
      <Path d={code.d} fill={ink} />
    </Svg>
  ) : null);

  return (
    <View style={styles.root}>
      <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => (nav.canGoBack() ? nav.goBack() : openScreen('Home'))} style={styles.btn} accessibilityLabel="Back"><ArrowLeft size={17} color="#fff" /><Text style={styles.btnText}>Back</Text></Pressable>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable onPress={savePdf} disabled={!poster || !code || !!busy} style={[styles.btn, (!poster || !code) && { opacity: 0.5 }]} accessibilityLabel="Save as PDF"><FileDown size={17} color="#fff" /><Text style={styles.btnText}>{busy === 'pdf' ? 'Making…' : 'PDF'}</Text></Pressable>
          <Pressable onPress={print} disabled={!poster || !code || !!busy} style={[styles.btn, { backgroundColor: t.primary }, (!poster || !code) && { opacity: 0.5 }]}><Printer size={17} color="#fff" /><Text style={styles.btnText}>{busy === 'print' ? 'Opening…' : 'Print'}</Text></Pressable>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, alignItems: 'center' }}>
        <Text style={styles.hint}>Letter size. In the print window, choose no margins and 100% scale.</Text>
        {!!error && <Text style={styles.msg}>{error}</Text>}
        {!error && !poster && <Text style={styles.msg}>Making your poster…</Text>}
        {poster && (
          <View style={[styles.sheet, { width: sheetW, height: inch * 11 }]} accessibilityLabel={`Poster for ${poster.title}`}>
            <View style={{ flex: 1, padding: inch * 0.6, paddingBottom: inch * 0.3, gap: inch * 0.4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: inch * 0.35 }}>
                <View style={{ width: inch * 3, height: inch * 3, borderRadius: poster.round ? inch * 1.5 : inch * 0.12, overflow: 'hidden', backgroundColor: '#eee' }}>
                  {poster.art ? <Image source={{ uri: poster.art }} style={StyleSheet.absoluteFill} /> : null}
                </View>
                <View style={{ flex: 1 }}>
                  {!!poster.area && <Text style={{ color: ink, fontWeight: '800', fontSize: inch * 0.18, letterSpacing: 0.6 }}>{poster.area.toUpperCase()}’S OWN</Text>}
                  <Text style={{ color: '#111', fontWeight: '800', fontSize: inch * 0.55, lineHeight: inch * 0.6 }} numberOfLines={3}>{poster.title}</Text>
                  {!!poster.by && <Text style={{ color: '#444', fontSize: inch * 0.25 }}>{poster.by}</Text>}
                </View>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: inch * 0.4 }}>
                <View style={{ alignItems: 'center' }}>
                  <Code size={inch * 3} />
                  <Text style={{ color: '#555', fontWeight: '700', fontSize: inch * 0.15 }}>unismusic.com</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#111', fontWeight: '800', fontStyle: 'italic', fontSize: inch * 0.4 }}>Scan to listen</Text>
                  <Text style={{ color: '#222', fontSize: inch * 0.17, lineHeight: inch * 0.24, marginTop: inch * 0.1 }}>Hear {poster.title} on Unis, where {area} decides what’s next. Then vote for it in {area}’s daily race.</Text>
                  <Text style={{ color: '#444', fontSize: inch * 0.14, marginTop: inch * 0.15 }}><Text style={{ color: ink, fontWeight: '900' }}>unis </Text>Free. Point your phone camera at the code.</Text>
                </View>
              </View>
            </View>
            <View style={[styles.tabs, { height: inch * 2.1 }]}>
              {TABS.map((n) => (
                <View key={n} style={[styles.tab, n === 0 && { borderLeftWidth: 0 }, { padding: inch * 0.06 }]}>
                  <Code size={inch * 0.87} />
                  <Text style={{ color: '#111', fontSize: Math.max(6, inch * 0.11), fontWeight: '700', textAlign: 'center' }} numberOfLines={3}>{poster.title}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090f' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)' },
  btnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  hint: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, textAlign: 'center', marginVertical: 10 },
  msg: { color: '#fff', fontSize: 15, marginTop: 40, textAlign: 'center' },
  sheet: { backgroundColor: '#fff', borderRadius: 4, overflow: 'hidden' },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderStyle: 'dashed', borderColor: '#999' },
  tab: { flex: 1, alignItems: 'center', gap: 4, borderLeftWidth: 1, borderStyle: 'dashed', borderColor: '#999' },
});
