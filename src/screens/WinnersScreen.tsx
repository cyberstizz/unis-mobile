// src/screens/WinnersScreen.tsx
// The old full archive route ('Winners', web /jurisdiction/:name/winners).
// Since Dec 2026 the archive is the Charts screen's Winners tab (web
// chartsRedirects.jsx), so this route forwards there with the same filters.
// Params: { jurisdiction, jurisdictionId?, interval?, category? }
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { placeKey } from '../utils/winners';
import { openScreen } from '../navigation/navigationRef';
import UnisLoader from '../components/UnisLoader';

const INTERVAL_KEY: Record<string, string> = { day: 'daily', week: 'weekly', month: 'monthly', quarter: 'quarterly', midterm: 'midterm', year: 'annual' };

export default function WinnersScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  useEffect(() => {
    const p = route.params || {};
    const period = INTERVAL_KEY[p.interval] || (Object.values(INTERVAL_KEY).includes(p.interval) ? p.interval : 'weekly');
    const type = p.category === 'artist' ? 'artist' : 'song';
    const place = placeKey(p.jurisdiction || p.jurisdictionName) || undefined;
    if (nav.canGoBack()) nav.goBack();
    openScreen('Charts', { tab: 'winners', period, type, place });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <View style={styles.root}><UnisLoader label="Opening winners..." /></View>;
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: '#07090f', alignItems: 'center', justifyContent: 'center' } });
