// src/services/axiosInstance.ts
// Ported from web - adapted for React Native with SecureStore

import axios, { AxiosInstance, InternalAxiosRequestConfig, AxiosResponse } from 'axios';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { clearAllQueueState } from '../utils/queuePersistence';
import { getActing, setActing } from '../utils/teamActing';

// API Base URL Configuration
// - Android Emulator uses 10.0.2.2 to reach host's localhost
// - iOS Simulator uses localhost directly
// - Physical devices need your computer's actual IP address
const getBaseUrl = (): string => {
  if (__DEV__) {
    // Development mode
    if (Platform.OS === 'android') {
      // Android Emulator
      return 'http://10.0.2.2:8080/api';
    } else if (Platform.OS === 'ios') {
      // iOS Simulator
      return 'http://localhost:8080/api';
    } else {
      // Physical device - UPDATE THIS to your computer's local IP
      // Find it with: ifconfig | grep "inet " (Mac) or ipconfig (Windows)
      // Example: return 'http://192.168.1.100:8080/api';
      return 'http://localhost:8080/api';
    }
  }
  
  // Production - update this when you deploy
  return 'https://your-production-api.com/api';
};

const API_BASE_URL = 'https://unismvp-production.up.railway.app/api'; 

const axiosInstance: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,  // Increased default timeout (was 10000)
});

// ── Helper: Detect FormData reliably in React Native ──────────────────────────
// In React Native, FormData is a polyfill and `instanceof FormData` can fail
// depending on the JS engine / bundler. We check multiple signals to be safe.
const isFormData = (data: any): boolean => {
  if (!data) return false;
  // Standard check (works in browsers, may fail in RN)
  if (typeof FormData !== 'undefined' && data instanceof FormData) return true;
  // Duck-type check: RN's FormData polyfill has _parts array
  if (data._parts && Array.isArray(data._parts)) return true;
  // Constructor name check as fallback
  if (data.constructor && data.constructor.name === 'FormData') return true;
  return false;
};

// Request interceptor: Attach token
axiosInstance.interceptors.request.use(
  async (config: InternalAxiosRequestConfig): Promise<InternalAxiosRequestConfig> => {
    try {
      const token = await SecureStore.getItemAsync('token');
      
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }

      // A team member working on an artist's page (utils/teamActing.ts). The
      // backend honours this on dashboard requests only.
      const acting = token ? getActing() : null;
      if (acting?.artistId) {
        config.headers['X-Unis-Act-As'] = acting.artistId;
      }

      // Tells the server which app made the request, so plays and activity can
      // be split by platform in the admin Metrics page (web sends 'web').
      config.headers['X-Unis-Platform'] = Platform.OS === 'ios' ? 'ios' : 'android';

      // Let React Native / browser set Content-Type for FormData (file uploads)
      // This is CRITICAL: manually setting 'multipart/form-data' omits the
      // boundary string, which corrupts the request so the server never
      // receives it (shows as "Network Error" in Axios).
      if (isFormData(config.data)) {
        // Delete any Content-Type so the runtime auto-sets it WITH boundary
        delete config.headers['Content-Type'];
        
        // Log for debugging in dev
        if (__DEV__) {
          console.log('[API Request] FormData detected — Content-Type will be set automatically');
        }
      } else {
        config.headers['Content-Type'] = 'application/json';
      }

      // Log requests in development
      if (__DEV__) {
        console.log(`[API Request] ${config.method?.toUpperCase()} ${config.url}`);
      }

      return config;
    } catch (error) {
      console.error('Request interceptor error:', error);
      return config;
    }
  },
  (error) => Promise.reject(error)
);

// Response interceptor: Handle 401s
axiosInstance.interceptors.response.use(
  (response: AxiosResponse): AxiosResponse => {
    if (__DEV__) {
      console.log(`[API Response] ${response.status} ${response.config.url}`);
    }
    return response;
  },
  async (error) => {
    if (error.response?.status === 401) {
      // Same rule as web: a 401 while holding a session means the session is
      // dead — clear it and tell AuthContext, which returns to sign-in.
      let hadSession = false;
      try { hadSession = !!(await SecureStore.getItemAsync('token')); } catch { /* ignore */ }
      if (hadSession) {
        console.log('[API] 401 Unauthorized - session ended');
        await SecureStore.deleteItemAsync('token');
        // The saved play queue is per-user: the next account to sign in on
        // this phone must not inherit it.
        clearAllQueueState();
        setActing(null);
        sessionExpiredListeners.forEach((fn) => {
          try { fn(); } catch { /* ignore */ }
        });
      }
    }

    if (__DEV__) {
      console.error(`[API Error] ${error.response?.status || 'Network'} ${error.config?.url}`, 
        error.response?.data || error.message
      );
    }

    return Promise.reject(error);
  }
);

// ── Session-expired signal (web: window 'unis:session-expired') ──
const sessionExpiredListeners = new Set<() => void>();
export const onSessionExpired = (fn: () => void): (() => void) => {
  sessionExpiredListeners.add(fn);
  return () => { sessionExpiredListeners.delete(fn); };
};

// Helper function to get current base URL (useful for debugging)
export const getApiBaseUrl = (): string => API_BASE_URL;

// function to call the local server
export const getMediaUrl = (path: string | null | undefined): string | undefined => {
  if (!path) return undefined;
  if (path.startsWith('http')) return path; 
  return `https://unismvp-production.up.railway.app${path}`;
};

// Logout helper
export const logoutUser = async (): Promise<void> => {
  try {
    await axiosInstance.post('/auth/logout');
  } catch (err) {
    console.warn('Logout request failed', err);
  } finally {
    await SecureStore.deleteItemAsync('token');
    setActing(null);
    clearAllQueueState();
  }
};

export default axiosInstance;