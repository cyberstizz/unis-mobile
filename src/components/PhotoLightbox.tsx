// src/components/PhotoLightbox.tsx — a full-screen photo viewer (web:
// PhotoLightbox in artistpage.jsx). Swipe between photos; the counter and
// caption sit at the bottom; ✕ or the back button closes it.
import React, { useEffect, useRef, useState } from 'react';
import { FlatList, Image, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { buildUrl } from '../utils/buildUrl';

interface Props {
  photos: { photoId?: string; photoUrl: string; caption?: string | null }[];
  /** The open photo, or null when closed. */
  index: number | null;
  artistName?: string;
  onClose: () => void;
  onIndex?: (i: number) => void;
}

export default function PhotoLightbox({ photos, index, artistName, onClose, onIndex }: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList>(null);
  const [at, setAt] = useState(index ?? 0);
  useEffect(() => { if (index != null) setAt(index); }, [index]);

  if (index == null || !photos.length) return null;
  const photo = photos[at] || photos[0];
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <FlatList
          ref={listRef}
          data={photos}
          horizontal
          pagingEnabled
          initialScrollIndex={index}
          getItemLayout={(_d, i) => ({ length: width, offset: width * i, index: i })}
          keyExtractor={(p, i) => p.photoId || String(i)}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => {
            const i = Math.round(e.nativeEvent.contentOffset.x / width);
            setAt(i);
            onIndex?.(i);
          }}
          renderItem={({ item }) => (
            <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
              <Image source={{ uri: buildUrl(item.photoUrl) || undefined }} style={{ width, height: height * 0.8 }} resizeMode="contain" accessibilityLabel={item.caption || `Photo of ${artistName || 'the artist'}`} />
            </View>
          )}
        />
        <Pressable onPress={onClose} style={[styles.close, { top: insets.top + 10 }]} hitSlop={10} accessibilityLabel="Close photos">
          <X size={22} color="#fff" />
        </Pressable>
        <View style={[styles.foot, { paddingBottom: insets.bottom + 16 }]} pointerEvents="none">
          {!!photo.caption && <Text style={styles.caption}>{photo.caption}</Text>}
          <Text style={styles.count}>{at + 1} of {photos.length}{artistName ? ` · ${artistName}` : ''}</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(3,4,8,0.96)' },
  close: { position: 'absolute', right: 14, width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, alignItems: 'center', gap: 6 },
  caption: { color: '#fff', fontSize: 15, textAlign: 'center' },
  count: { color: 'rgba(255,255,255,0.65)', fontSize: 13, fontWeight: '600' },
});
