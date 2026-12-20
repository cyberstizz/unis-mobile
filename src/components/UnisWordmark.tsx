// src/components/UnisWordmark.tsx — mobile port of web src/components/UnisWordmark.jsx.
// ─────────────────────────────────────────────────────────────────────────────
// The UNIS wordmark, drawn in the user's theme (see utils/wordmarkArt.ts for
// the drawing itself, shared with web), rendered by react-native-svg.
//
//   <UnisWordmark height={20} />                 header size, follows the theme
//   <UnisWordmark height={15} theme="blue" />    force a theme
//   <UnisWordmark height={40} />                 big: the full drawing with its edge
//
// `height` is the letter height in px; the width follows (about 4.5×).
// 15 and 20 use the pixel-tuned cuts, 28 and up the full drawing.
// Signed out, the logo is always blue, so the last user's theme never shows.
// ─────────────────────────────────────────────────────────────────────────────
import React, { useMemo } from 'react';
import { View, StyleProp, ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useAuth } from '../context/AuthContext';
import { wordmarkSvg, pickCut, themeKey, CUTS, CutKey } from '../utils/wordmarkArt';

// The theme the logo should be drawn in: the signed-in user's, blue otherwise.
export const useWordmarkTheme = (): string => {
  try {
    const auth = useAuth();
    if (!auth || auth.isGuest || !auth.user) return 'blue';
    return auth.theme || 'blue';
  } catch {
    return 'blue'; // rendered outside AuthProvider
  }
};

// The web markup carries browser-only attributes (a CSS display rule and
// accessibility flags); React Native styles reject `display: block`.
const forNative = (svg: string): string =>
  svg.replace(' style="display:block"', '').replace(' aria-hidden="true" focusable="false"', '');

let idSeq = 0;

interface Props {
  height?: number;
  theme?: string;
  cut?: CutKey;
  /** The master cut's lit bevel edge (only drawn at 28px and up). */
  edge?: boolean;
  title?: string;
  decorative?: boolean;
  style?: StyleProp<ViewStyle>;
}

export default function UnisWordmark({
  height = 20,
  theme: forcedTheme,
  cut: forcedCut,
  edge = true,
  title = 'Unis',
  decorative = false,
  style,
}: Props) {
  const signedInTheme = useWordmarkTheme();
  const theme = themeKey(forcedTheme || signedInTheme);
  const cut = forcedCut || pickCut(height);
  // Ids inside the SVG must not collide between logos on screen.
  const id = useMemo(() => `uw${(idSeq += 1)}`, []);

  const xml = useMemo(() => forNative(wordmarkSvg({ theme, cut, id, edge })), [theme, cut, id, edge]);
  const c = CUTS[String(cut)];
  const width = (height * c.w) / c.h;

  return (
    <View
      style={[{ width, height }, style]}
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : 'image'}
      accessibilityLabel={decorative ? undefined : title}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'auto'}
    >
      <SvgXml xml={xml} width={width} height={height} />
    </View>
  );
}
