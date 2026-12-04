import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, setMemorySessionToken } from '../lib/api.ts';
import type { SafeUser } from '../types/banking.ts';

type ThemeMode = 'light' | 'dark';

interface AuthContextValue {
  user: SafeUser | null;
  loading: boolean;
  theme: ThemeMode;
  hideBalances: boolean;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
  toggleHideBalances: () => void;
  refreshUser: () => Promise<void>;
  setAuthenticatedUser: (user: SafeUser, token: string) => void;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [hideBalances, setHideBalances] = useState(false);
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    }
    return 'light';
  });

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    try {
      localStorage.setItem('vespera_theme', next);
    } catch {
      // Ignore storage errors
    }
    if (next === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  const toggleHideBalances = useCallback(() => {
    setHideBalances((prev) => !prev);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: SafeUser }>('/api/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const setAuthenticatedUser = useCallback((nextUser: SafeUser, token: string) => {
    setMemorySessionToken(token);
    setUser(nextUser);
    setLoading(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setMemorySessionToken(null);
      setUser(null);
    }
  }, []);

  const logoutAll = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout-all', { method: 'POST' });
    } finally {
      setMemorySessionToken(null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        theme,
        hideBalances,
        setTheme,
        toggleTheme,
        toggleHideBalances,
        refreshUser,
        setAuthenticatedUser,
        logout,
        logoutAll,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
