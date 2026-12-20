// src/components/CustomDrawer.tsx
// ─────────────────────────────────────────────────────────────
// Mobile port of the phone menu in web src/sidebar.jsx (Dec 2026 redesign).
// Opened by the logo pill in the header (or a swipe from the left edge).
//
//   • Top: the same pill as the header's, now closing the menu.
//   • Your account card: picture, name, and "Your dashboard" / "View
//     profile" with lifetime earnings. Opens your dashboard (artists) or
//     profile (listeners).
//   • Your neighborhood, then the links the bottom bar doesn't have:
//     Charts, Messages (unread badge), Find on the map, Earnings, Unis Plus,
//     and Artist pages for someone on an artist's team.
//   • Foot: Settings, Help, Log out, and the legal links (they open the
//     web pages).
// Home, Feed, Vote, Search and Library live in the bottom bar. Charts is the
// one rankings page now (Leaderboards and Awards are gone, as on web).
// Admin pages stay web-only.
// ─────────────────────────────────────────────────────────────
import React, { useEffect, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DrawerContentComponentProps } from '@react-navigation/drawer';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useAuth } from '../context/AuthContext';
import { useTeam } from '../context/TeamContext';
import axiosInstance from '../services/axiosInstance';
import { buildUrl } from '../utils/buildUrl';
import { nameOf } from '../utils/displayName';
import { webUrl } from '../config/links';
import { useUnisTheme, mix } from '../theme/unisTheme';
import useUnreadMessages from '../hooks/useUnreadMessages';
import UnisWordmark from './UnisWordmark';

type IconKey = 'place' | 'charts' | 'messages' | 'find' | 'earnings' | 'plus' | 'team' | 'settings' | 'help' | 'logout' | 'close' | 'chevron';

/** The sidebar's icon set (web ICONS): `fs` shapes fill when active. */
const MenuIcon: React.FC<{ name: IconKey; active?: boolean; color: string; accent: string; size?: number }> = ({ name, active = false, color, accent, size = 20 }) => {
  const fs = { fill: active ? accent : 'none', stroke: active ? accent : color, fillOpacity: active ? 0.28 : 0 };
  const fs2 = { fill: active ? accent : color, stroke: 'none' as const };
  const line = { fill: 'none', stroke: active ? '#fff' : color };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      {name === 'place' && (<><Path d="M4.5 19.5V9.6L12 4.5l7.5 5.1v9.9z" {...fs} /><Path d="M9.5 19.5v-5h5v5" {...line} /></>)}
      {name === 'charts' && (<><Path d="M4.5 5h3v3h-3z" {...fs} /><Path d="M4.5 5h3v3h-3zM10.5 6.5h9M4.5 11h3M10.5 12.5h9M4.5 17h3M10.5 18.5h6" {...line} /></>)}
      {name === 'messages' && (<Path d="M5 5.6h14a1.5 1.5 0 0 1 1.5 1.5v7.8A1.5 1.5 0 0 1 19 16.4h-9l-4 3.2v-3.2H5A1.5 1.5 0 0 1 3.5 14.9V7.1A1.5 1.5 0 0 1 5 5.6z" {...fs} />)}
      {name === 'find' && (<><Path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" {...fs} /><Circle cx="12" cy="9.5" r="2.5" {...line} /></>)}
      {name === 'earnings' && (<><Circle cx="12" cy="12" r="8.4" {...fs} /><Path d="M12 7v10M14.6 9.3c0-1.2-1.2-1.9-2.6-1.9s-2.6.8-2.6 2 .9 1.7 2.6 2 2.6.9 2.6 2.1-1.2 2-2.6 2-2.6-.8-2.6-2" {...line} /></>)}
      {name === 'plus' && (<Path d="M12 3.6l2.5 5.1 5.6.8-4.05 3.95.95 5.6L12 16.4l-5 2.65.95-5.6L3.9 9.5l5.6-.8z" {...fs} />)}
      {name === 'team' && (<><Circle cx="9.5" cy="8.5" r="3.4" {...fs} /><Path d="M3.6 19c.7-3 3-4.8 5.9-4.8s5.2 1.8 5.9 4.8M15.6 5.4a3.3 3.3 0 0 1 0 6.3M17.4 14.6c1.6.6 2.6 2.2 3 4.4" {...line} /></>)}
      {name === 'settings' && (<><Path d="M12 2.9c.5 0 1 .06 1.45.18l.5 1.86c.57.22 1.1.53 1.58.92l1.86-.55c.6.58 1.1 1.28 1.5 2.04l-1.36 1.38c.1.5.16 1.03.16 1.57s-.06 1.07-.16 1.57l1.36 1.38c-.4.76-.9 1.46-1.5 2.04l-1.86-.55c-.48.39-1 .7-1.58.92l-.5 1.86c-.46.12-.95.18-1.45.18s-1-.06-1.45-.18l-.5-1.86a7.2 7.2 0 0 1-1.58-.92l-1.86.55a7.9 7.9 0 0 1-1.5-2.04l1.36-1.38A7.5 7.5 0 0 1 5.3 12c0-.54.06-1.07.16-1.57L4.1 9.05c.4-.76.9-1.46 1.5-2.04l1.86.55c.48-.39 1-.7 1.58-.92l.5-1.86C9.99 2.96 10.5 2.9 12 2.9z" {...fs} /><Circle cx="12" cy="12" r="3" {...line} /></>)}
      {name === 'help' && (<><Circle cx="12" cy="12" r="8.4" {...fs} /><Path d="M9.7 9.4a2.4 2.4 0 1 1 3.1 2.9c-.6.2-.8.7-.8 1.3v.5" {...line} /><Circle cx="12" cy="16.8" r="0.9" {...fs2} /></>)}
      {name === 'logout' && (<Path d="M14 4.5h3.6A1.4 1.4 0 0 1 19 5.9v12.2a1.4 1.4 0 0 1-1.4 1.4H14M10 16l-4-4 4-4M6 12h9" {...line} />)}
      {name === 'close' && (<Path d="M6 6l12 12M18 6 6 18" fill="none" stroke={color} strokeWidth={2.2} />)}
      {name === 'chevron' && (<Path d="M9.5 6.5 15 12l-5.5 5.5" {...line} />)}
    </Svg>
  );
};

interface Link {
  key: string;
  label: string;
  icon: IconKey;
  onPress: () => void;
  active: boolean;
  badge?: number;
}

const formatMoney = (amount: any) => {
  const n = typeof amount === 'number' ? amount : parseFloat(amount);
  if (!Number.isFinite(n)) return '$0.00';
  if (n >= 1000) return `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
  return `$${n.toFixed(2)}`;
};

// The legal pages live on the website (web: the foot of the menu).
const LEGAL = [
  { label: 'Privacy', path: '/privacy' },
  { label: 'Terms', path: '/terms' },
  { label: 'Cookies', path: '/cookie' },
  { label: 'Report infringement', path: '/report' },
];

const CustomDrawer: React.FC<DrawerContentComponentProps> = (props) => {
  const { navigation, state } = props;
  const insets = useSafeAreaInsets();
  const t = useUnisTheme();
  const { user, isGuest, logout } = useAuth();
  const { managing } = useTeam();
  const signedIn = !!user && !isGuest;
  const inboxCount = useUnreadMessages(signedIn);
  const [lifetime, setLifetime] = useState<number | null>(null);

  // Lifetime earnings for the account card.
  useEffect(() => {
    if (!signedIn) { setLifetime(null); return undefined; }
    let alive = true;
    (async () => {
      try {
        const res = await axiosInstance.get('/v1/earnings/my-summary');
        if (!alive) return;
        const s = res?.data || {};
        const ref = Number(s?.referralEarnings?.lifetime) || 0;
        const sup = Number(s?.supporterEarnings?.lifetime) || 0;
        const explicit = Number(s?.totalEarnings?.lifetime);
        setLifetime(Number.isFinite(explicit) && explicit > 0 ? explicit : ref + sup);
      } catch (err: any) {
        console.error('[Menu] lifetime earnings failed (figure hidden):', err?.message || err);
      }
    })();
    return () => { alive = false; };
  }, [signedIn]);

  // Where we are: the drawer entry, and inside "Home" the stack screen.
  const drawerRoute = state.routes[state.index];
  const top = drawerRoute?.name;
  const nested = (drawerRoute as any)?.state;
  const inner = nested?.routes?.[nested.index ?? 0]?.name;
  const on = (name: string) => top === name || (top === 'Home' && inner === name);

  const go = (route: string, params?: any) => {
    (navigation as any).navigate(route, params);
    navigation.closeDrawer();
  };
  const goStack = (screen: string, params?: any) => go('Home', { screen, params });

  const isArtist = user?.role === 'artist' || !!user?.isArtist;
  const jName = user?.jurisdiction?.name || null;

  const links: Link[] = [
    ...(jName
      ? [{ key: 'turf', label: jName, icon: 'place' as IconKey, onPress: () => goStack('Jurisdiction', { jurisdictionName: jName }), active: on('Jurisdiction') }]
      : []),
    { key: 'charts', label: 'Charts', icon: 'charts', onPress: () => go('Charts'), active: on('Charts') },
    { key: 'messages', label: 'Messages', icon: 'messages', onPress: () => go('Messages'), active: on('Messages'), badge: inboxCount },
    { key: 'find', label: 'Find on the map', icon: 'find', onPress: () => go('Find'), active: on('Find') },
    { key: 'earnings', label: 'Earnings', icon: 'earnings', onPress: () => go('Earnings'), active: on('Earnings') },
    { key: 'plus', label: 'Unis Plus', icon: 'plus', onPress: () => go('Plus'), active: on('Plus') },
    // Someone on an artist's team (and not an artist themself): their way into the dashboard.
    ...(signedIn && !isArtist && managing.length > 0
      ? [{ key: 'team', label: 'Artist pages', icon: 'team' as IconKey, onPress: () => goStack('ArtistDashboard'), active: on('ArtistDashboard') }]
      : []),
  ];

  const avatarUrl = buildUrl(user?.photoUrl);
  const initial = (user?.username || 'U').charAt(0).toUpperCase();
  const accountSub = lifetime != null ? `${formatMoney(lifetime)} earned` : `@${user?.username || 'you'}`;
  const panel = mix(t.primary, '#07090f', 0.93);
  const idle = 'rgba(255,255,255,0.62)';

  const onLogout = () => {
    navigation.closeDrawer();
    logout();
  };

  const renderLink = (it: Link) => (
    <Pressable
      key={it.key}
      onPress={it.onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: it.active }}
      accessibilityLabel={it.badge ? `${it.label}, ${it.badge} unread` : it.label}
      style={({ pressed }) => [styles.link, it.active && { backgroundColor: t.soft }, pressed && styles.pressed]}
    >
      <View style={styles.icon}>
        <MenuIcon name={it.icon} active={it.active} color={idle} accent={t.primary2} />
      </View>
      <Text style={[styles.linkText, it.active && styles.linkTextActive]} numberOfLines={1}>{it.label}</Text>
      {!!it.badge && it.badge > 0 && (
        <View style={[styles.badge, { backgroundColor: t.primary }]}>
          <Text style={styles.badgeText}>{it.badge > 99 ? '99+' : it.badge}</Text>
        </View>
      )}
    </Pressable>
  );

  return (
    <View style={[styles.container, { backgroundColor: panel, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
        {/* The same pill as the header's, now closing the menu */}
        <View style={styles.top}>
          <Pressable
            onPress={() => navigation.closeDrawer()}
            style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          >
            <MenuIcon name="close" color="#f3f5fa" accent="#f3f5fa" size={18} />
            <UnisWordmark height={15} edge={false} decorative />
          </Pressable>
        </View>

        {signedIn && (
          <Pressable
            style={({ pressed }) => [styles.me, pressed && styles.pressed]}
            onPress={() => go('Settings', isArtist ? { tab: 'home' } : undefined)}
            accessibilityRole="button"
            accessibilityLabel={isArtist ? 'Your dashboard' : 'View profile'}
          >
            <View style={[styles.avatar, { backgroundColor: t.soft }]}>
              {avatarUrl ? <Image source={{ uri: avatarUrl }} style={styles.avatarImg} /> : <Text style={styles.avatarText}>{initial}</Text>}
            </View>
            <View style={styles.meId}>
              <Text style={styles.meName} numberOfLines={1}>{nameOf(user, 'You')}</Text>
              <Text style={styles.meSub} numberOfLines={1}>
                {isArtist ? 'Your dashboard' : 'View profile'} · {accountSub}
              </Text>
            </View>
            <MenuIcon name="chevron" color="rgba(255,255,255,0.45)" accent="#fff" size={18} />
          </Pressable>
        )}

        <View style={styles.links}>{links.map(renderLink)}</View>

        <View style={styles.foot}>
          {signedIn && renderLink({
            key: 'settings',
            label: 'Settings',
            icon: 'settings',
            onPress: () => go('Settings', { tab: 'settings' }),
            active: false,
          })}
          {renderLink({ key: 'help', label: 'Help', icon: 'help', onPress: () => go('Help'), active: on('Help') })}
          {signedIn && (
            <Pressable
              onPress={onLogout}
              accessibilityRole="button"
              style={({ pressed }) => [styles.link, pressed && styles.pressed]}
            >
              <View style={styles.icon}><MenuIcon name="logout" color="#e07b7b" accent="#e07b7b" /></View>
              <Text style={[styles.linkText, styles.logoutText]}>Log out</Text>
            </Pressable>
          )}

          <View style={styles.legal}>
            {LEGAL.map((l) => (
              <Pressable key={l.path} onPress={() => Linking.openURL(webUrl(l.path)).catch(() => {})} accessibilityRole="link" hitSlop={4}>
                <Text style={styles.legalText}>{l.label}</Text>
              </Pressable>
            ))}
            <Text style={styles.legalCopy}>© {new Date().getFullYear()} Unis</Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, borderTopRightRadius: 18, borderBottomRightRadius: 18, borderRightWidth: 1, borderColor: 'rgba(255,255,255,0.07)' },
  top: { paddingHorizontal: 14, paddingBottom: 10 },
  pill: {
    alignSelf: 'flex-start',
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 11,
    paddingRight: 13,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  pillPressed: { backgroundColor: 'rgba(255,255,255,0.09)' },
  me: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 12,
    marginBottom: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  avatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImg: { width: 46, height: 46 },
  avatarText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  meId: { flex: 1, minWidth: 0 },
  meName: { color: '#fff', fontSize: 15, fontWeight: '700' },
  meSub: { color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 2 },
  links: { paddingTop: 2 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 12 },
  pressed: { backgroundColor: 'rgba(255,255,255,0.06)' },
  icon: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  linkText: { flex: 1, color: 'rgba(255,255,255,0.78)', fontSize: 14.5, fontWeight: '500' },
  linkTextActive: { color: '#fff', fontWeight: '700' },
  logoutText: { color: '#e07b7b' },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  foot: { marginTop: 14, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
  legal: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 6, paddingHorizontal: 22, paddingTop: 14 },
  legalText: { color: 'rgba(255,255,255,0.45)', fontSize: 11.5 },
  legalCopy: { color: 'rgba(255,255,255,0.3)', fontSize: 11.5, width: '100%' },
});

export default CustomDrawer;
