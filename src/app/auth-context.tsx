import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiRequest,
  getAuthToken,
  setActiveOrganisationId,
  setAuthToken,
} from './api-client.ts';
import type { OrgPermission, OrgRole, PlatformRole } from '../shared/permissions.ts';
import { resolveOrgPermissions } from '../shared/permissions.ts';
import type { SupportedLocale } from '../shared/i18n.ts';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  platformRole: PlatformRole;
}

export interface OrgSummary {
  id: string;
  name: string;
  orgType: string;
  currency: string;
  countryCode: string;
  verificationStatus: string;
  isBuyer: boolean;
  isSupplier: boolean;
  isDemo: boolean;
  role: OrgRole;
  customPermissions?: { grant?: OrgPermission[]; revoke?: OrgPermission[] };
}

export interface ToastMessage {
  id: string;
  tone: 'success' | 'error' | 'info';
  title: string;
  detail?: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  organisations: OrgSummary[];
  demoOrganisations: OrgSummary[];
  activeOrg: OrgSummary | null;
  activePermissions: Set<OrgPermission>;
  platformAdminClaimed: boolean;
  isOnline: boolean;
  theme: 'dark' | 'light';
  locale: SupportedLocale;
  density: 'comfortable' | 'compact';
  toasts: ToastMessage[];
  setTheme: (t: 'dark' | 'light') => void;
  setLocale: (l: SupportedLocale) => void;
  setDensity: (d: 'comfortable' | 'compact') => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  loginWithToken: (token: string) => Promise<void>;
  refreshSession: () => Promise<void>;
  selectOrganisation: (orgId: string) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [organisations, setOrganisations] = useState<OrgSummary[]>([]);
  const [demoOrganisations, setDemoOrganisations] = useState<OrgSummary[]>([]);
  const [activeOrgId, setActiveOrgIdState] = useState<string | null>(null);
  const [platformAdminClaimed, setPlatformAdminClaimed] = useState(true);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // UI preferences only in localStorage
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('mtaanex_ui_theme') : null;
    return saved === 'light' ? 'light' : 'dark';
  });
  const [locale, setLocaleState] = useState<SupportedLocale>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('mtaanex_ui_locale') : null;
    return saved === 'sw-KE' ? 'sw-KE' : 'en-KE';
  });
  const [density, setDensityState] = useState<'comfortable' | 'compact'>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('mtaanex_ui_density') : null;
    return saved === 'compact' ? 'compact' : 'comfortable';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('mtaanex_ui_theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const setTheme = (next: 'dark' | 'light') => setThemeState(next);
  const setLocale = (next: SupportedLocale) => {
    setLocaleState(next);
    try {
      localStorage.setItem('mtaanex_ui_locale', next);
    } catch {
      // ignore
    }
  };
  const setDensity = (next: 'comfortable' | 'compact') => {
    setDensityState(next);
    try {
      localStorage.setItem('mtaanex_ui_density', next);
    } catch {
      // ignore
    }
  };

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `tst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const selectOrganisation = useCallback((orgId: string) => {
    setActiveOrgIdState(orgId);
    setActiveOrganisationId(orgId);
  }, []);

  const refreshSession = useCallback(async () => {
    if (!getAuthToken()) {
      setUser(null);
      setOrganisations([]);
      setDemoOrganisations([]);
      setActiveOrgIdState(null);
      setActiveOrganisationId(null);
      return;
    }

    const me = await apiRequest<{
      user: UserProfile;
      platformAdminClaimed: boolean;
      organisations: OrgSummary[];
      demoOrganisations: OrgSummary[];
    }>('/api/auth/me', { orgId: null });

    setUser(me.user);
    setPlatformAdminClaimed(me.platformAdminClaimed);
    setOrganisations(me.organisations);
    setDemoOrganisations(me.demoOrganisations);

    const allOrgs = [...me.organisations, ...me.demoOrganisations];
    setActiveOrgIdState((prev) => {
      if (prev && allOrgs.some((o) => o.id === prev)) {
        setActiveOrganisationId(prev);
        return prev;
      }
      const fallback = me.organisations[0]?.id ?? me.demoOrganisations[0]?.id ?? null;
      setActiveOrganisationId(fallback);
      return fallback;
    });
  }, []);

  const loginWithToken = useCallback(
    async (token: string) => {
      setAuthToken(token);
      await refreshSession();
    },
    [refreshSession]
  );

  const logout = useCallback(async () => {
    try {
      if (getAuthToken()) {
        await apiRequest('/api/auth/logout', { method: 'POST', orgId: null });
      }
    } catch {
      // clear local session regardless
    }
    setAuthToken(null);
    setActiveOrganisationId(null);
    setActiveOrgIdState(null);
    setUser(null);
    setOrganisations([]);
    setDemoOrganisations([]);
  }, []);

  const allOrgs = [...organisations, ...demoOrganisations];
  const activeOrg = allOrgs.find((o) => o.id === activeOrgId) ?? null;
  const activePermissions = activeOrg
    ? resolveOrgPermissions(activeOrg.role, activeOrg.customPermissions)
    : new Set<OrgPermission>();

  return (
    <AuthContext.Provider
      value={{
        user,
        organisations,
        demoOrganisations,
        activeOrg,
        activePermissions,
        platformAdminClaimed,
        isOnline,
        theme,
        locale,
        density,
        toasts,
        setTheme,
        setLocale,
        setDensity,
        pushToast,
        dismissToast,
        loginWithToken,
        refreshSession,
        selectOrganisation,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
