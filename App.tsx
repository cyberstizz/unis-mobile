import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import * as Font from 'expo-font';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { PlayerProvider } from './src/context/PlayerContext';
import { TeamProvider } from './src/context/TeamContext';
import { FeedbackProvider } from './src/context/FeedbackContext';
import { RewardProvider } from './src/context/RewardContext';
import AppNavigator from './src/navigation/AppNavigator';
import Player from './src/components/Player';
import SongNotification from './src/components/SongNotification';
import WinnersNotification from './src/components/WinnersNotification';
import * as NavigationBar from 'expo-navigation-bar';
import { hydrateDeviceStore } from './src/utils/deviceStore';



// Inner component that can use safe area hooks and auth context
const AppContent: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  // Sign-out clears the player inside PlayerContext (it also wipes the saved
  // queue), so nothing here needs to.

useEffect(() => {
  if (Platform.OS === 'android') {
    NavigationBar.setBackgroundColorAsync('#000000');
    NavigationBar.setButtonStyleAsync('light'); // white buttons on black bar
  }
}, []);



  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {/* Main app content (Header is inside Navigator) */}
      <View style={styles.content}>
        <AppNavigator />
      </View>

      {/* Only show notifications and Player when logged in */}
      {user && (
        <>
          <SongNotification />
          <WinnersNotification />
          <Player />
        </>
      )}

      {/* Bottom safe area fill - always black */}
      <View style={[styles.bottomSafeArea, { height: insets.bottom }]} />
    </View>
  );
};

export default function App() {
  const [fontsLoaded, setFontsLoaded] = useState(false);
  // Saved settings and the play queue (utils/deviceStore) are read before the
  // app renders, so screens and the player start with them in place.
  const [storeReady, setStoreReady] = useState(false);

  useEffect(() => {
    hydrateDeviceStore().finally(() => setStoreReady(true));
  }, []);

  useEffect(() => {
    async function loadFonts() {
      try {
        await Font.loadAsync({
          'BitcountGridDouble': require('./assets/fonts/BitcountGridDouble-VariableFont_CRSV,ELSH,ELXP,slnt,wght.ttf'),
        });
        console.log('Fonts loaded successfully');
      } catch (error) {
        console.warn('Font loading failed, continuing without custom font:', error);
      }
      setFontsLoaded(true);
    }
    loadFonts();
  }, []);

  if (!fontsLoaded || !storeReady) {
    return (
      <View style={styles.container}>
        <StatusBar style="light" />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={styles.container}>
      <SafeAreaProvider>
        <AuthProvider>
          {/* Feedback (toasts + confirm) and the reward pill read the theme
              from AuthContext, so they sit inside it (web: outside, reading
              [data-theme] off the DOM instead). */}
          <FeedbackProvider>
            <RewardProvider>
              <TeamProvider>
                <PlayerProvider>
                  <AppContent />
                </PlayerProvider>
              </TeamProvider>
            </RewardProvider>
          </FeedbackProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  content: {
    flex: 1,
  },
  bottomSafeArea: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#000',
    zIndex: 999,
  },
});