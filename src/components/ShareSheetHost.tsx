// src/components/ShareSheetHost.tsx — mobile port of web src/components/ShareSheetHost.jsx.
//
// The one share sheet for songs, artists, playlists and releases, with a
// scannable Unis Code (utils/shareCode). Mounted once (in the Player layer);
// any screen opens it with openShareSheet({...}).
//   The code card, then Share link (the phone's share sheet), Copy link,
//   Save picture (this card as an image, through the share sheet so it can go
//   to Photos or a story) and, on an artist's own song or page, Poster.
// The link and the code carry the sharer's referral when signed in.
import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import Svg, { Path } from 'react-native-svg';
import { Copy, Download, Printer, Share2 } from 'lucide-react-native';
import Sheet from './ui/Sheet';
import { shareUrl } from '../utils/shareLink';
import { qrPath, codeInk, onShareSheet, slug, QUIET, type ShareItem } from '../utils/shareCode';
import { useFeedback, errorMessage } from '../context/FeedbackContext';
import { useAuth } from '../context/AuthContext';
import { useUnisTheme, mix } from '../theme/unisTheme';
import { openScreen } from '../navigation/navigationRef';

const KIND_LABEL: Record<string, string> = { song: 'song', video: 'video', artist: 'page', playlist: 'playlist', release: 'release', user: 'profile' };

export default function ShareSheetHost() {
  const t = useUnisTheme();
  const feedback = useFeedback();
  const { user, isGuest } = useAuth();
  const [item, setItem] = useState<ShareItem | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<View>(null);

  useEffect(() => onShareSheet((payload) => { setUrl(''); setItem(payload); }), []);
  useEffect(() => {
    if (!item || item.blocked) return undefined;
    let alive = true;
    shareUrl(item.kind, item.id).then((u) => { if (alive) setUrl(u); });
    return () => { alive = false; };
  }, [item]);

  const close = () => setItem(null);
  const signedIn = !!user && !isGuest;
  const label = item ? KIND_LABEL[item.kind] || 'page' : 'page';
  const ink = codeInk(t.primary);
  let code: { size: number; d: string } | null = null;
  try { code = url ? qrPath(url) : null; } catch { code = null; }
  const box = code ? code.size + QUIET * 2 : 1;

  const shareLink = async () => {
    if (!item || !url) return;
    try {
      await Share.share({ message: `${item.subtitle ? `${item.title} · ${item.subtitle}` : item.title} on Unis ${url}`, url });
    } catch (err: any) {
      console.warn('[Share] share sheet failed:', err?.message);
    }
  };
  const copyLink = async () => {
    if (!url) return;
    try {
      await Clipboard.setStringAsync(url);
      feedback.success('Link copied');
    } catch {
      feedback.info(`Copy this link: ${url}`);
    }
  };
  const savePicture = async () => {
    if (!item || busy || !cardRef.current) return;
    setBusy(true);
    try {
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, fileName: `${slug(item.title)}-unis-code` } as any);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: item.title, UTI: 'public.png' });
      } else {
        feedback.info('Saving pictures isn’t available on this phone.');
      }
    } catch (err) {
      feedback.error(errorMessage(err, 'The picture didn’t make it. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const openPoster = () => {
    if (!item) return;
    close();
    openScreen('Poster', { kind: item.kind, id: item.id });
  };

  const act = (key: string, icon: React.ReactNode, title: string, sub: string, onPress: () => void, main = false, disabled = false) => (
    <Pressable key={key} onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.act, main && { backgroundColor: t.primary }, (pressed || disabled) && { opacity: disabled ? 0.5 : 0.85 }]} accessibilityRole="button">
      <View style={[styles.actIc, main && { backgroundColor: 'rgba(255,255,255,0.18)' }]}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={styles.actT}>{title}</Text>
        <Text style={styles.actS}>{sub}</Text>
      </View>
    </Pressable>
  );

  return (
    <Sheet visible={!!item} onClose={close} title={item?.kind === 'artist' && item?.canPoster ? 'Share your page' : 'Share'}>
      {item && (
        <View style={{ gap: 14 }}>
          <View ref={cardRef} collapsable={false} style={styles.card}>
            <LinearGradient colors={[t.primary, mix(t.primary, '#0b0f1c', 0.6)]} start={{ x: 0, y: 0 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
            <View style={styles.cardTop}>
              <View style={[styles.art, item.round && { borderRadius: 30 }]}>
                {!!item.artUrl && <Image source={{ uri: item.artUrl }} style={StyleSheet.absoluteFill} />}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>
                {!!item.subtitle && <Text style={styles.cardSub} numberOfLines={1}>{item.subtitle}</Text>}
              </View>
            </View>
            {item.blocked ? (
              <Text style={styles.blocked}>{item.blocked}</Text>
            ) : (
              <View style={styles.code}>
                {code ? (
                  <Svg width={180} height={180} viewBox={`${-QUIET} ${-QUIET} ${box} ${box}`} accessibilityLabel={`Scan code for ${item.title}`}>
                    <Path d={`M${-QUIET} ${-QUIET}h${box}v${box}h${-box}z`} fill="#fff" />
                    <Path d={code.d} fill={ink} />
                  </Svg>
                ) : <View style={styles.codeWait} />}
                <Text style={styles.codeAddr} numberOfLines={1}>unismusic.com · {item.title}</Text>
              </View>
            )}
            <Text style={styles.cardFoot}>Scan with your phone camera</Text>
          </View>

          <Text style={styles.note}>
            {signedIn ? 'Anyone who joins from your code or link counts as your referral.' : 'Sign in to get credit when people join from your code. The code still works.'}
          </Text>
          {!item.blocked && (
            <View style={{ gap: 8 }}>
              {act('share', <Share2 size={19} color="#fff" />, 'Share link', 'Messages, WhatsApp, Instagram…', shareLink, true, !url)}
              {act('copy', <Copy size={19} color="#fff" />, 'Copy link', `The link to this ${label}`, copyLink, false, !url)}
              {act('pic', <Download size={19} color="#fff" />, busy ? 'Making it…' : 'Save picture', 'This card, for stories and flyers', savePicture, false, !url || busy)}
              {item.canPoster && act('poster', <Printer size={19} color="#fff" />, 'Poster', 'Letter size, prints at home, with tear-off tabs', openPoster)}
            </View>
          )}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, overflow: 'hidden', padding: 16, alignItems: 'stretch' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  art: { width: 60, height: 60, borderRadius: 10, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.15)' },
  cardTitle: { color: '#fff', fontSize: 18, fontWeight: '800' },
  cardSub: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, marginTop: 2 },
  code: { alignSelf: 'center', alignItems: 'center', marginTop: 16, padding: 12, borderRadius: 16, backgroundColor: '#fff' },
  codeWait: { width: 180, height: 180, borderRadius: 8, backgroundColor: '#eef0f4' },
  codeAddr: { color: '#0b0d14', fontSize: 11.5, fontWeight: '700', marginTop: 6, maxWidth: 200 },
  cardFoot: { color: 'rgba(255,255,255,0.75)', fontSize: 12, fontWeight: '600', textAlign: 'center', marginTop: 12 },
  blocked: { color: '#fff', fontSize: 14, lineHeight: 20, marginTop: 16 },
  note: { color: 'rgba(255,255,255,0.65)', fontSize: 13, lineHeight: 18 },
  act: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.07)' },
  actIc: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  actT: { color: '#fff', fontSize: 15, fontWeight: '700' },
  actS: { color: 'rgba(255,255,255,0.62)', fontSize: 12.5, marginTop: 1 },
});
