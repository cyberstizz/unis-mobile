// src/hooks/useReducedMotion.ts — true while the phone's Reduce Motion
// setting is on (web: prefers-reduced-motion). Shared by the logo, the light
// pulse and motion covers.
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

let known = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => { known = !!v; }).catch(() => {});

export function reducedMotionNow(): boolean {
  return known;
}

export default function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(known);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { known = !!v; if (alive) setReduced(!!v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => { known = !!v; setReduced(!!v); });
    return () => { alive = false; sub.remove(); };
  }, []);
  return reduced;
}
