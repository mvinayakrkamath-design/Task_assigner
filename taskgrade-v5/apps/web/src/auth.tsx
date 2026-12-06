import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, type ReactNode } from 'react';
import { api, setCsrfToken } from './api';
import type { User } from './types';

interface MeResponse {
  user: User;
  csrfToken: string;
}

interface AuthValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  refresh: () => Promise<unknown>;
}

export type LoginResult = { ok: true } | { ok: false; mfaRequired: true };

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        const res = await api<MeResponse>('/auth/me');
        setCsrfToken(res.csrfToken);
        return res.user;
      } catch {
        setCsrfToken(null);
        return null;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  useEffect(() => {
    const onExpired = () => {
      setCsrfToken(null);
      qc.setQueryData(['me'], null);
    };
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [qc]);

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResult> => {
      const res = await api<MeResponse & { mfaRequired?: boolean }>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });

      setCsrfToken(res.csrfToken);

      if (res.mfaRequired) return { ok: false, mfaRequired: true };

      await qc.cancelQueries();
      qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
      qc.setQueryData(['me'], res.user);

      return { ok: true };
    },
    [qc],
  );

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local authentication even if the server session has expired.
    } finally {
      setCsrfToken(null);
      await qc.cancelQueries();
      qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
      qc.setQueryData(['me'], null);
    }
  }, [qc]);

  const value: AuthValue = {
    user: me.data ?? null,
    loading: me.isLoading,
    login,
    logout,
    refresh: () => me.refetch(),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
