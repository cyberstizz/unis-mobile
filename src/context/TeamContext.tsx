// src/context/TeamContext.tsx — mobile port of web src/context/TeamContext.jsx.
//
// Artist teams. For the signed-in person: the artist pages they help run
// (managing), the team invites waiting for them (invites), and which page
// they're working on right now (acting; see utils/teamActing.ts).
//
// Differences from web: the list refreshes when the app returns to the
// foreground (web: window focus), and there's no response cache to clear
// when switching pages (the app doesn't cache API responses).
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from './AuthContext';
import axiosInstance from '../services/axiosInstance';
import { getActing, setActing, subscribeActing, Acting } from '../utils/teamActing';

export interface TeamMembership {
  artistId: string;
  username?: string;
  photoUrl?: string | null;
  role: 'MANAGER' | 'VIEWER';
  [k: string]: any;
}

export interface TeamInvite {
  inviteId: string;
  [k: string]: any;
}

interface TeamContextType {
  managing: TeamMembership[];
  invites: TeamInvite[];
  acting: Acting | null;
  loaded: boolean;
  refresh: () => Promise<any>;
  acceptInvite: (invite: TeamInvite) => Promise<any>;
  declineInvite: (invite: TeamInvite) => Promise<any>;
  startActing: (m: TeamMembership) => void;
  stopActing: () => void;
}

const noop = async () => null;

const TeamContext = createContext<TeamContextType>({
  managing: [],
  invites: [],
  acting: null,
  loaded: false,
  refresh: noop,
  acceptInvite: noop,
  declineInvite: noop,
  startActing: () => {},
  stopActing: () => {},
});

export const TeamProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isGuest } = useAuth();
  const userId = !isGuest ? user?.userId ?? null : null;

  const [managing, setManaging] = useState<TeamMembership[]>([]);
  const [invites, setInvites] = useState<TeamInvite[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [acting, setActingState] = useState<Acting | null>(getActing());

  useEffect(() => subscribeActing(setActingState), []);

  // A different account (or signed out): forget the page we were working on.
  useEffect(() => {
    const a = getActing();
    if (a && a.memberId !== userId) setActing(null);
  }, [userId]);

  const refresh = useCallback(async () => {
    if (!userId) {
      setManaging([]);
      setInvites([]);
      setLoaded(true);
      return null;
    }
    try {
      const res = await axiosInstance.get('/v1/artist-team/mine');
      const m: TeamMembership[] = Array.isArray(res.data?.managing) ? res.data.managing : [];
      setManaging(m);
      setInvites(Array.isArray(res.data?.invites) ? res.data.invites : []);
      // Removed from the team we were acting for: stop acting.
      const a = getActing();
      if (a && !m.some((x) => x.artistId === a.artistId)) setActing(null);
      else if (a) {
        const fresh = m.find((x) => x.artistId === a.artistId);
        if (fresh && fresh.role !== a.role) setActing({ ...a, role: fresh.role });
      }
      return res.data;
    } catch (err) {
      console.error('Team list failed to load:', err);
      return null;
    } finally {
      setLoaded(true);
    }
  }, [userId]);

  useEffect(() => {
    refresh();
    if (!userId) return undefined;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh, userId]);

  const startActing = useCallback((m: TeamMembership) => {
    if (!m || !userId) return;
    setActing({ artistId: m.artistId, username: m.username, photoUrl: m.photoUrl || null, role: m.role, memberId: userId });
  }, [userId]);

  const stopActing = useCallback(() => {
    if (!getActing()) return;
    setActing(null);
  }, []);

  const acceptInvite = useCallback(async (invite: TeamInvite) => {
    const res = await axiosInstance.post(`/v1/artist-team/invites/${invite.inviteId}/accept`);
    await refresh();
    return res.data;
  }, [refresh]);

  const declineInvite = useCallback(async (invite: TeamInvite) => {
    await axiosInstance.post(`/v1/artist-team/invites/${invite.inviteId}/decline`);
    setInvites((list) => list.filter((i) => i.inviteId !== invite.inviteId));
    return true;
  }, []);

  const value = useMemo(() => ({
    managing, invites, acting, loaded, refresh, acceptInvite, declineInvite, startActing, stopActing,
  }), [managing, invites, acting, loaded, refresh, acceptInvite, declineInvite, startActing, stopActing]);

  return <TeamContext.Provider value={value}>{children}</TeamContext.Provider>;
};

export const useTeam = (): TeamContextType => useContext(TeamContext);

export default TeamContext;
