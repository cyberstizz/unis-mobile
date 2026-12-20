// src/navigation/AppNavigator.tsx
// ─────────────────────────────────────────────────────────────
// Routes, mirroring web App.jsx (Dec 2026).
//
//   Drawer entries            Stack inside "Home" (web page routes)
//   ─────────────────────     ────────────────────────────────────
//   Home        /             Feed            /feed
//   Find        /findpage     Song            /song/:songId
//   Discover    /discover     Artist          /artist/:artistId
//   Vote        /voteawards   Playlist        /playlist/:playlistId
//   Charts      /charts       Video           /video/:videoId
//   Messages    /messages     Jurisdiction    /jurisdiction/:j
//   Playlists   /playlists    Winners         /jurisdiction/:j/winners
//   Earnings    /earnings     BrowseTag       /browse/:kind/:slug
//   Plus        /plus         Listener        /user/:userId
//   Settings    /profile or   Award           /award/:awardId
//               /artistDashboard              Profile, ArtistDashboard
//                             Release         /release/:releaseId
//                             Stats           /stats
//                             Rewind          /rewind/:year
//                             Poster          /poster/:kind/:id
//   Help        /help
//
// Getting around (web on phones, Dec 2026):
//   • the bottom bar: Home · Feed · Vote · Search · Library (BottomBar)
//   • the menu, opened by the logo pill in the header (CustomDrawer): your
//     account, your neighborhood, Charts, Messages, Find, Earnings, Plus,
//     Settings, Help, Log out
// Leaderboards and Awards (Milestones) are gone: Charts is the one rankings
// page, as on web.
//
// Web-only, deliberately not in the app: admin pages, the pre-launch Coming
// soon gate, and the public pitch pages (/sponsor, /waitlist, /team, /join),
// which are link targets for posters and flyers.
// ─────────────────────────────────────────────────────────────
import React, { useState, useCallback } from 'react';
import { View, StyleSheet } from 'react-native';
import { createDrawerNavigator } from '@react-navigation/drawer';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainer } from '@react-navigation/native';

import { useAuth } from '../context/AuthContext';
import { navigationRef } from './navigationRef';
import { useUnisTheme } from '../theme/unisTheme';

// Screens
import LoginScreen from '../screens/Loginscreen';
import HomeScreen from '../screens/HomeScreen';
import { LikedSongsScreen, RecentlyPlayedScreen } from '../screens/LibraryLists';
import FeedScreen from '../screens/FeedScreen';
import VoteAwardsScreen from '../screens/VoteAwardsScreen';
import FindScreen from '../screens/FindScreen';
import DiscoverScreen from '../screens/DiscoverScreen';
import SongScreen from '../screens/SongScreen';
import ArtistScreen from '../screens/ArtistScreen';
import JurisdictionScreen from '../screens/JurisdictionScreen';
import WinnersScreen from '../screens/WinnersScreen';
import ArtistDashboardScreen from '../screens/ArtistdashboardScreen';
import ProfileScreen from '../screens/ProfileScreen';
import EarningsScreen from '../screens/Earningsscreen';
import MessageScreen from '../screens/MessageScreen';
import ChartsScreen from '../screens/ChartsScreen';
import PlaylistsScreen from '../screens/PlaylistsScreen';
import PlaylistScreen from '../screens/PlaylistScreen';
import VideoScreen from '../screens/VideoScreen';
import BrowseTagScreen from '../screens/BrowseTagScreen';
import ListenerScreen from '../screens/ListenerScreen';
import AwardScreen from '../screens/AwardScreen';
import PlusScreen from '../screens/PlusScreen';
import HelpScreen from '../screens/HelpScreen';
import ReleaseScreen from '../screens/ReleaseScreen';
import StatsScreen from '../screens/StatsScreen';
import RewindScreen from '../screens/RewindScreen';
import PosterScreen from '../screens/PosterScreen';

// Components
import CustomDrawer from '../components/CustomDrawer';
import Layout from '../components/Layout';
import BottomBar from '../components/BottomBar';
import UnisLoader from '../components/UnisLoader';

export type RootStackParamList = {
  HomeMain: undefined;
  Liked: undefined;
  Recent: undefined;
  Feed: undefined;
  Song: { songId: string; type?: string };
  Artist: { artistId: string };
  Profile: undefined;
  ArtistDashboard: { tab?: string } | undefined;
  // Both accept `jurisdictionName` (JurisdictionScreen reads first) and
  // `jurisdiction` (WinnersScreen reads first), so either caller works.
  Jurisdiction: { jurisdictionName?: string; jurisdiction?: string; jurisdictionId?: string } | undefined;
  Winners:
    | {
        jurisdiction?: string;
        jurisdictionName?: string;
        jurisdictionId?: string | null;
        interval?: 'day' | 'week' | 'month' | 'quarter' | 'midterm' | 'year';
        category?: 'song' | 'artist';
      }
    | undefined;
  Playlist: { playlistId: string };
  Video: { videoId: string };
  BrowseTag: { kind: 'subgenre' | 'mood' | string; slug: string };
  Listener: { userId: string };
  Award: { awardId: string };
  Release: { releaseId: string };
  Stats: undefined;
  Rewind: { year: number | string };
  Poster: { kind: 'song' | 'artist' | 'release'; id: string };
};

export type DrawerParamList = {
  Home: undefined;
  Vote: undefined;
  Find: undefined;
  Discover: { q?: string } | undefined;
  Charts: undefined;
  Messages: { recipientId?: string; recipientName?: string; recipientPhoto?: string; composeTo?: any } | undefined;
  Playlists: undefined;
  Settings: undefined;
  Earnings: undefined;
  Plus: undefined;
  Help: { section?: string } | undefined;
};

const Drawer = createDrawerNavigator<DrawerParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

const MainStack = () => (
  <Stack.Navigator
    screenOptions={{
      headerShown: false,
      contentStyle: { backgroundColor: '#07090f' },
      animation: 'slide_from_right',
    }}
  >
    <Stack.Screen name="HomeMain" component={HomeScreen} />
    <Stack.Screen name="Feed" component={FeedScreen} />
    <Stack.Screen name="Liked" component={LikedSongsScreen} />
    <Stack.Screen name="Recent" component={RecentlyPlayedScreen} />
    <Stack.Screen name="Song" component={SongScreen} />
    <Stack.Screen name="Artist" component={ArtistScreen} />
    <Stack.Screen name="Playlist" component={PlaylistScreen} />
    <Stack.Screen name="Video" component={VideoScreen} />
    <Stack.Screen name="Jurisdiction" component={JurisdictionScreen} />
    <Stack.Screen name="Winners" component={WinnersScreen} />
    <Stack.Screen name="BrowseTag" component={BrowseTagScreen} />
    <Stack.Screen name="Listener" component={ListenerScreen} />
    <Stack.Screen name="Award" component={AwardScreen} />
    <Stack.Screen name="Release" component={ReleaseScreen} />
    <Stack.Screen name="Stats" component={StatsScreen} />
    <Stack.Screen name="Rewind" component={RewindScreen} options={{ animation: 'fade' }} />
    <Stack.Screen name="Poster" component={PosterScreen} />
    <Stack.Screen name="ArtistDashboard" component={ArtistDashboardScreen} />
    <Stack.Screen name="Profile" component={ProfileScreen} />
  </Stack.Navigator>
);

// Each drawer entry gets the app shell (Header above the screen).
const withLayout = (Screen: React.ComponentType<any>, opts: { hideFooter?: boolean } = {}) => {
  const Wrapped: React.FC<any> = (props) => (
    <Layout hideFooter={opts.hideFooter}>
      <Screen {...props} />
    </Layout>
  );
  Wrapped.displayName = `WithLayout(${Screen.displayName || Screen.name || 'Screen'})`;
  return Wrapped;
};

const HomeWithLayout = withLayout(MainStack);
const VoteWithLayout = withLayout(VoteAwardsScreen);
const FindWithLayout = withLayout(FindScreen);
const DiscoverWithLayout = withLayout(DiscoverScreen);
const ChartsWithLayout = withLayout(ChartsScreen);
const MessagesWithLayout = withLayout(MessageScreen, { hideFooter: true });
const PlaylistsWithLayout = withLayout(PlaylistsScreen);
const EarningsWithLayout = withLayout(EarningsScreen);
const PlusWithLayout = withLayout(PlusScreen);
const HelpWithLayout = withLayout(HelpScreen);
const ArtistDashboardWithLayout = withLayout(ArtistDashboardScreen);
const ProfileWithLayout = withLayout(ProfileScreen);

const LoadingScreen = () => (
  <View style={styles.loadingContainer}>
    <UnisLoader label="Loading..." />
  </View>
);

const findDrawerOpen = (navState: any): boolean => {
  if (!navState) return false;
  if (navState.history) return navState.history.some((entry: any) => entry.type === 'drawer');
  if (navState.routes) return navState.routes.some((route: any) => findDrawerOpen(route.state));
  return false;
};

// The focused screen, all the way down (the bottom bar lights its tab from
// it). "Home" before its stack has a state means its first screen, HomeMain.
const focusedRouteName = (navState: any): string => {
  let route = navState?.routes?.[navState.index ?? 0];
  while (route?.state?.routes) route = route.state.routes[route.state.index ?? 0];
  const name = route?.name || 'HomeMain';
  return name === 'Home' ? 'HomeMain' : name;
};

const MainAppNavigator = () => {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [activeRoute, setActiveRoute] = useState('HomeMain');
  const { user } = useAuth();
  const t = useUnisTheme();

  const syncState = useCallback((state: any) => {
    setIsDrawerOpen(findDrawerOpen(state));
    setActiveRoute(focusedRouteName(state));
  }, []);

  // Settings = Artist Dashboard for artists, Profile for listeners (web sidebar rule).
  const SettingsScreen = user?.role === 'artist' || user?.isArtist ? ArtistDashboardWithLayout : ProfileWithLayout;

  return (
    <View style={styles.navigatorContainer}>
      <NavigationContainer
        ref={navigationRef}
        theme={{
          dark: true,
          colors: { primary: t.primary, background: '#07090f', card: '#07090f', text: '#fff', border: 'rgba(255,255,255,0.08)', notification: t.primary },
          fonts: {
            regular: { fontFamily: 'System', fontWeight: '400' },
            medium: { fontFamily: 'System', fontWeight: '500' },
            bold: { fontFamily: 'System', fontWeight: '700' },
            heavy: { fontFamily: 'System', fontWeight: '800' },
          },
        }}
        onReady={() => syncState(navigationRef.getRootState())}
        onStateChange={syncState}
      >
        <Drawer.Navigator
          drawerContent={(props) => <CustomDrawer {...props} />}
          screenOptions={{
            headerShown: false,
            drawerType: 'front',
            drawerStyle: { backgroundColor: 'transparent', width: 284 },
            overlayColor: 'rgba(0, 0, 0, 0.7)',
            swipeEnabled: true,
            swipeEdgeWidth: 50,
          }}
        >
          <Drawer.Screen name="Home" component={HomeWithLayout} />
          <Drawer.Screen name="Find" component={FindWithLayout} />
          <Drawer.Screen name="Discover" component={DiscoverWithLayout} />
          <Drawer.Screen name="Vote" component={VoteWithLayout} />
          <Drawer.Screen name="Charts" component={ChartsWithLayout} />
          <Drawer.Screen name="Messages" component={MessagesWithLayout} />
          <Drawer.Screen name="Playlists" component={PlaylistsWithLayout} />
          <Drawer.Screen name="Earnings" component={EarningsWithLayout} />
          <Drawer.Screen name="Plus" component={PlusWithLayout} />
          <Drawer.Screen name="Settings" component={SettingsScreen} />
          <Drawer.Screen name="Help" component={HelpWithLayout} />
        </Drawer.Navigator>
      </NavigationContainer>

      <BottomBar activeRoute={activeRoute} drawerOpen={isDrawerOpen} />
    </View>
  );
};

const AppNavigator = () => {
  const { user, loading } = useAuth();

  if (loading) return <LoadingScreen />;

  if (!user) {
    return (
      <NavigationContainer>
        <LoginScreen />
      </NavigationContainer>
    );
  }

  return <MainAppNavigator />;
};

const styles = StyleSheet.create({
  navigatorContainer: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000' },
});

export default AppNavigator;
