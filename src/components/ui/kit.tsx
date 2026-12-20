// src/components/ui/kit.tsx — small shared pieces for the Dec 2026 screens.
//
//   SERIF            the platform serif italic standing in for Instrument Serif
//   <Em>             the serif-italic accent word ("What's *Harlem* playing")
//   <Wash>           a blurred copy of artwork behind a card (web: the
//                    blurred background-image "wash" every card uses)
//   <PlayDot>        the round theme-coloured ▶ on covers and rows
//   <NoteArt>        the empty-cover placeholder
//   <SectionHead>    a section title with an optional "See all"
//   <Shelf>          a horizontal row of cards (web: .hm-shelf on phones)
//   PlayGlyph / VoteGlyph / CheckGlyph / ChevronGlyph / PersonGlyph /
//   TrophyGlyph / SparkGlyph — the stroke icons the web pages draw inline
import React from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useUnisTheme, mix } from '../../theme/unisTheme';

export const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: undefined });

export const Em: React.FC<{ children: React.ReactNode; style?: StyleProp<TextStyle>; color?: string }> = ({ children, style, color }) => {
  const t = useUnisTheme();
  return <Text style={[{ fontFamily: SERIF, fontStyle: 'italic', fontWeight: '400', color: color || mix(t.primary, '#ffffff', 0.42) }, style]}>{children}</Text>;
};

/** Blurred artwork behind a card, with a dark veil so text stays readable. */
export const Wash: React.FC<{ uri?: string | null; opacity?: number; veil?: number; blur?: number; radius?: number }> = ({ uri, opacity = 0.85, veil = 0.42, blur = 40, radius }) => {
  if (!uri) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden', borderRadius: radius }]}>
      <Image source={{ uri }} style={[StyleSheet.absoluteFill, { opacity, transform: [{ scale: 1.6 }] }]} blurRadius={blur} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(7,9,15,${veil})` }]} />
    </View>
  );
};

export const PlayGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 18, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M8.6 6.32v11.36a1.3 1.3 0 001.97 1.11l9.27-5.68a1.3 1.3 0 000-2.22L10.57 5.21A1.3 1.3 0 008.6 6.32z" fill={color} /></Svg>
);
export const VoteGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 19, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round">
    <Rect x={4} y={4.5} width={16} height={15} rx={3.4} /><Path d="M8.4 12l2.4 2.4L15.6 9.4" />
  </Svg>
);
export const CheckGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 14, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><Path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>
);
export const ChevronGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 15, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><Path d="M9 5l7 7-7 7" /></Svg>
);
export const PersonGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 22, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <Circle cx={12} cy={8.5} r={3.6} /><Path d="M5 20c.9-3.6 3.6-5.6 7-5.6s6.1 2 7 5.6" />
  </Svg>
);
export const TrophyGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 18, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M8 4.5h8v5a4 4 0 0 1-8 0v-5zM8 6.5H5.2a2.6 2.6 0 0 0 2.9 3.6M16 6.5h2.8a2.6 2.6 0 0 1-2.9 3.6M12 13.5v3.5M8.5 20h7M9.5 17h5" />
  </Svg>
);
export const SparkGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 18, color = '#fff' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9L12 3.5zM18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z" />
  </Svg>
);
export const NoteGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 22, color = 'rgba(255,255,255,0.45)' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M9 18V5l12-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM21 16a3 3 0 11-6 0 3 3 0 016 0z" />
  </Svg>
);

/** Artwork, or the note placeholder when there's none. */
export const Art: React.FC<{ uri?: string | null; style: StyleProp<any>; round?: boolean; letter?: string }> = ({ uri, style, letter }) => {
  if (uri) return <Image source={{ uri }} style={style} />;
  return (
    <View style={[style, { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' }]}>
      {letter ? <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800' }}>{letter}</Text> : <NoteGlyph />}
    </View>
  );
};

/** The round theme-coloured ▶. */
export const PlayDot: React.FC<{ onPress: () => void; size?: number; label: string; style?: StyleProp<ViewStyle> }> = ({ onPress, size = 38, label, style }) => {
  const t = useUnisTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [{
        width: size, height: size, borderRadius: size / 2, backgroundColor: t.primary,
        alignItems: 'center', justifyContent: 'center',
        shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 4,
      }, pressed && { transform: [{ scale: 0.94 }] }, style]}
    >
      <PlayGlyph size={Math.round(size * 0.47)} />
    </Pressable>
  );
};

export const SectionHead: React.FC<{ children: React.ReactNode; onSeeAll?: () => void; seeAllLabel?: string; style?: StyleProp<ViewStyle> }> = ({ children, onSeeAll, seeAllLabel = 'See all', style }) => (
  <View style={[kit.head, style]}>
    <Text style={kit.h2} accessibilityRole="header">{children}</Text>
    {onSeeAll && (
      <Pressable onPress={onSeeAll} hitSlop={8} accessibilityRole="button">
        <Text style={kit.seeAll}>{seeAllLabel}</Text>
      </Pressable>
    )}
  </View>
);

export const Shelf: React.FC<{ children: React.ReactNode; gap?: number; contentStyle?: StyleProp<ViewStyle> }> = ({ children, gap = 12, contentStyle }) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    contentContainerStyle={[{ paddingHorizontal: 16, gap }, contentStyle]}
    style={{ marginHorizontal: -12 }}
  >
    {children}
  </ScrollView>
);

export const kit = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 26, marginBottom: 12, marginHorizontal: 4, gap: 12 },
  h2: { flex: 1, color: '#fff', fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  seeAll: { color: 'rgba(255,255,255,0.7)', fontSize: 13.5, fontWeight: '700', paddingBottom: 3 },
});
