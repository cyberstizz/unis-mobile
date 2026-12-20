// src/hooks/useRegionProgress.ts — mobile copy of web src/hooks/useRegionProgress.js.
// How close a city is to opening: GET /v1/waitlist/region-progress (public).
// Returns { loading, progress } where progress is
// { signupCount, threshold, progressPercent, readyToActivate } or null.
import { useEffect, useState } from 'react';
import axiosInstance from '../services/axiosInstance';

export interface RegionProgress {
  signupCount: number;
  threshold: number;
  progressPercent: number;
  readyToActivate?: boolean;
}

export default function useRegionProgress(stateCode?: string | null, city?: string | null) {
  const [state, setState] = useState<{ loading: boolean; progress: RegionProgress | null }>({ loading: false, progress: null });

  useEffect(() => {
    if (!stateCode || !city) { setState({ loading: false, progress: null }); return undefined; }
    let cancelled = false;
    setState((prev) => ({ loading: true, progress: prev.progress }));
    axiosInstance.get(`/v1/waitlist/region-progress?state=${encodeURIComponent(stateCode)}&metro=${encodeURIComponent(city)}`)
      .then((res) => {
        if (cancelled) return;
        const d = res?.data;
        setState({ loading: false, progress: d && typeof d === 'object' && 'threshold' in d ? d : null });
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('[RegionProgress] load failed:', err?.response?.status, err?.message);
        setState({ loading: false, progress: null });
      });
    return () => { cancelled = true; };
  }, [stateCode, city]);

  return state;
}
