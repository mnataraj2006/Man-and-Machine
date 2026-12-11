import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import authService from '../services/auth.js';
import settingsService from '../services/settingsService.js';
import { applyThemeTokensToRoot } from '../config/themePresets.js';

export const ALLOWED_THEMES = ['dark', 'light', 'system'];
export const DEFAULT_APPEARANCE = {
  preset: 'classic',
  customAccentColor: '',
  sidebarAppearance: 'match',
  density: 'comfortable',
  sidebarCollapsed: false,
  reducedMotion: false,
  fontSize: 'default',
};
const USER_THEMES_MAP_KEY = 'mm_user_themes';
const USER_APPEARANCE_MAP_KEY = 'mm_user_appearance';
const USER_KEY = 'mm_auth_user';

const normalizeAppearance = (val = {}) => ({
  preset: typeof val?.preset === 'string' && val.preset ? val.preset : 'classic',
  customAccentColor: typeof val?.customAccentColor === 'string' ? val.customAccentColor : '',
  sidebarAppearance: ['match', 'light', 'dark'].includes(val?.sidebarAppearance) ? val.sidebarAppearance : 'match',
  density: val?.density === 'compact' ? 'compact' : 'comfortable',
  sidebarCollapsed: Boolean(val?.sidebarCollapsed),
  reducedMotion: Boolean(val?.reducedMotion),
  fontSize: ['small', 'default', 'large'].includes(val?.fontSize) ? val.fontSize : 'default',
});

const normalizeTheme = (val) => (ALLOWED_THEMES.includes(val) ? val : 'dark');

const isDashboardPath = (path = '') => /^\/(admin|trainer|client|account)(\/|$)/.test(path);
const isPlatformPath = (path = '') => /^\/platform(\/|$)/.test(path);

const getSystemTheme = () => {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

const readUserThemesMap = () => {
  try {
    const raw = localStorage.getItem(USER_THEMES_MAP_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const getUserId = (user) => user?.id || user?._id || null;

const getCachedThemeForUser = (user) => {
  if (!user) return 'dark';
  const dbTheme = user?.preferences?.theme;
  if (ALLOWED_THEMES.includes(dbTheme)) return dbTheme;
  const id = getUserId(user);
  if (id) {
    const map = readUserThemesMap();
    if (ALLOWED_THEMES.includes(map[id])) return map[id];
  }
  return 'dark';
};

const persistCachedThemeForUser = (user, theme) => {
  const validTheme = normalizeTheme(theme);
  const id = getUserId(user);
  if (id) {
    try {
      const map = readUserThemesMap();
      map[id] = validTheme;
      localStorage.setItem(USER_THEMES_MAP_KEY, JSON.stringify(map));
    } catch {
      // ignore storage quota errors
    }
  }

  try {
    const rawUser = localStorage.getItem(USER_KEY);
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      parsed.preferences = { ...(parsed.preferences || {}), theme: validTheme };
      localStorage.setItem(USER_KEY, JSON.stringify(parsed));
    }
  } catch {
    // ignore storage errors
  }
};

const persistCachedAppearanceForUser = (user, appearance) => {
  const normalized = normalizeAppearance(appearance);
  const id = getUserId(user);
  if (id) {
    try {
      const map = JSON.parse(localStorage.getItem(USER_APPEARANCE_MAP_KEY) || '{}');
      map[id] = normalized;
      localStorage.setItem(USER_APPEARANCE_MAP_KEY, JSON.stringify(map));
    } catch {
      // ignore storage quota errors
    }
  }

  try {
    const rawUser = localStorage.getItem(USER_KEY);
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      parsed.preferences = { ...(parsed.preferences || {}), appearance: normalized };
      localStorage.setItem(USER_KEY, JSON.stringify(parsed));
    }
  } catch {
    // ignore storage errors
  }
};

const ThemeContext = createContext({
  theme: 'dark',
  resolvedTheme: 'dark',
  systemTheme: 'dark',
  isDashboardRoute: false,
  isSaving: false,
  saveStatus: null,
  error: null,
  appearance: DEFAULT_APPEARANCE,
  gymDefaultAppearance: null,
  setTheme: async () => {},
  updateAppearance: async () => {},
  resetAppearance: async () => {},
  restoreGymDefault: async () => {},
  setRoutePath: () => {},
  syncFromAuth: () => {},
});

export const useTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }) {
  const [routePath, setRoutePath] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [systemTheme, setSystemTheme] = useState(getSystemTheme);
  const [authUser, setAuthUser] = useState(() => authService.getUser());
  const [theme, setThemeState] = useState(() => getCachedThemeForUser(authService.getUser()));
  const [appearance, setAppearanceState] = useState(() => {
    const u = authService.getUser();
    const uid = getUserId(u);
    if (uid) {
      try {
        const map = JSON.parse(localStorage.getItem(USER_APPEARANCE_MAP_KEY) || '{}');
        if (map[uid]) return normalizeAppearance(map[uid]);
      } catch {
        // ignore
      }
    }
    return normalizeAppearance(u?.preferences?.appearance);
  });
  const [gymDefaultAppearance, setGymDefaultAppearance] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null);
  const [error, setError] = useState(null);
  const themeMutationSeqRef = useRef(0);
  const syncedUserIdRef = useRef(null);

  const isDashboardRoute = isDashboardPath(routePath);
  const resolvedTheme = theme === 'system' ? systemTheme : theme;

  // Subscribe to OS color scheme changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e) => {
      setSystemTheme(e.matches ? 'dark' : 'light');
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);

  // Keep DOM attribute synchronized: public/auth pages stay light, platform auth stays dark, dashboards & platform portal apply resolvedTheme
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const isPlatformPortal = isPlatformPath(routePath) && !routePath.startsWith('/platform/auth/');
    const effective = isDashboardRoute || isPlatformPortal ? resolvedTheme : isPlatformPath(routePath) ? 'dark' : 'light';
    root.dataset.theme = effective;
    root.classList.toggle('dark', effective === 'dark');
    root.dataset.density = appearance.density;
    root.dataset.fontSize = appearance.fontSize;
    root.dataset.reducedMotion = appearance.reducedMotion ? 'true' : 'false';
    applyThemeTokensToRoot({
      root,
      active: isDashboardRoute || isPlatformPortal,
      resolvedTheme: effective,
      presetId: appearance.preset,
      customAccentColor: appearance.customAccentColor,
      sidebarAppearance: appearance.sidebarAppearance,
    });
  }, [isDashboardRoute, routePath, resolvedTheme, appearance]);

  // Sync from localStorage auth user and remote MongoDB /api/settings
  const syncFromAuth = useCallback(async (forceRemote = false) => {
    const isAuthed = authService.isAuthenticated();
    const currentUser = authService.getUser();
    setAuthUser(currentUser);

    if (!isAuthed || !currentUser) {
      syncedUserIdRef.current = null;
      setThemeState('dark');
      return;
    }

    const userId = getUserId(currentUser);
    const initialTheme = getCachedThemeForUser(currentUser);
    setThemeState(initialTheme);
    persistCachedThemeForUser(currentUser, initialTheme);

    if (!forceRemote && userId && syncedUserIdRef.current === userId) {
      return;
    }

    const seqAtStart = themeMutationSeqRef.current;
    try {
      const data = await settingsService.getSettings();
      if (seqAtStart !== themeMutationSeqRef.current) {
        return;
      }
      if (userId) syncedUserIdRef.current = userId;
      const serverTheme = normalizeTheme(data?.preferences?.theme);
      setThemeState(serverTheme);
      persistCachedThemeForUser(currentUser, serverTheme);
      if (data?.gymDefaultAppearance !== undefined) {
        setGymDefaultAppearance(data.gymDefaultAppearance);
      }
      if (data?.preferences?.appearance) {
        const nextApp = normalizeAppearance(data.preferences.appearance);
        setAppearanceState(nextApp);
        persistCachedAppearanceForUser(currentUser, nextApp);
      }
    } catch {
      // Keep local cached user preference if offline/transient error
    }
  }, []);

  // Sync when auth user changes or when first entering a dashboard route
  useEffect(() => {
    syncFromAuth(false);
  }, [routePath, syncFromAuth]);

  useEffect(() => {
    const handleAuthOrStorage = () => {
      syncedUserIdRef.current = null;
      syncFromAuth(true);
    };
    window.addEventListener('mm-auth-changed', handleAuthOrStorage);
    window.addEventListener('storage', handleAuthOrStorage);
    return () => {
      window.removeEventListener('mm-auth-changed', handleAuthOrStorage);
      window.removeEventListener('storage', handleAuthOrStorage);
    };
  }, [syncFromAuth]);

  // Immediate theme update + MongoDB persistence
  const setTheme = useCallback(
    async (nextTheme) => {
      const validTheme = normalizeTheme(nextTheme);
      const previousTheme = theme;
      const currentUser = authService.getUser() || authUser;
      const seq = ++themeMutationSeqRef.current;

      setError(null);
      setSaveStatus(null);
      setThemeState(validTheme);
      if (currentUser) {
        persistCachedThemeForUser(currentUser, validTheme);
      }

      if (!authService.isAuthenticated()) {
        return;
      }

      try {
        setIsSaving(true);
        const res = await settingsService.updateSettings(validTheme);
        if (seq !== themeMutationSeqRef.current) {
          return;
        }
        const confirmed = normalizeTheme(res?.preferences?.theme || validTheme);
        const uid = getUserId(currentUser);
        if (uid) syncedUserIdRef.current = uid;
        setThemeState(confirmed);
        if (currentUser) {
          persistCachedThemeForUser(currentUser, confirmed);
        }
        setSaveStatus('Appearance preference saved.');
      } catch (err) {
        if (seq !== themeMutationSeqRef.current) {
          return;
        }
        // Roll back on persistence failure so UI matches persisted state
        setThemeState(previousTheme);
        if (currentUser) {
          persistCachedThemeForUser(currentUser, previousTheme);
        }
        setError(err.message || 'Unable to save theme preference.');
      } finally {
        if (seq === themeMutationSeqRef.current) {
          setIsSaving(false);
        }
      }
    },
    [theme, authUser]
  );

  const updateAppearance = useCallback(
    async (patch) => {
      const previous = appearance;
      const next = normalizeAppearance({ ...appearance, ...patch });
      const currentUser = authService.getUser() || authUser;
      setError(null);
      setSaveStatus(null);
      setAppearanceState(next);
      if (currentUser) {
        persistCachedAppearanceForUser(currentUser, next);
      }

      if (!authService.isAuthenticated()) return;

      try {
        setIsSaving(true);
        const res = await settingsService.updatePreferences({ appearance: next });
        const confirmed = normalizeAppearance(res?.preferences?.appearance || next);
        setAppearanceState(confirmed);
        if (currentUser) {
          persistCachedAppearanceForUser(currentUser, confirmed);
        }
        setSaveStatus('Appearance preference saved.');
      } catch (err) {
        setAppearanceState(previous);
        if (currentUser) {
          persistCachedAppearanceForUser(currentUser, previous);
        }
        setError(err.message || 'Unable to save appearance preference.');
      } finally {
        setIsSaving(false);
      }
    },
    [appearance, authUser]
  );

  const resetAppearance = useCallback(async () => {
    await setTheme('dark');
    await updateAppearance(DEFAULT_APPEARANCE);
  }, [setTheme, updateAppearance]);

  const restoreGymDefault = useCallback(async () => {
    if (!gymDefaultAppearance) {
      await resetAppearance();
      return;
    }
    if (gymDefaultAppearance.theme) {
      await setTheme(gymDefaultAppearance.theme);
    }
    await updateAppearance({
      preset: gymDefaultAppearance.preset || 'classic',
      customAccentColor: gymDefaultAppearance.customAccentColor || '',
      sidebarAppearance: gymDefaultAppearance.sidebarAppearance || 'match',
      density: gymDefaultAppearance.density || 'comfortable',
      fontSize: gymDefaultAppearance.fontSize || 'default',
    });
  }, [gymDefaultAppearance, resetAppearance, setTheme, updateAppearance]);

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      systemTheme,
      isDashboardRoute,
      isSaving,
      saveStatus,
      error,
      appearance,
      gymDefaultAppearance,
      setTheme,
      updateAppearance,
      resetAppearance,
      restoreGymDefault,
      setRoutePath,
      syncFromAuth,
    }),
    [theme, resolvedTheme, systemTheme, isDashboardRoute, isSaving, saveStatus, error, appearance, gymDefaultAppearance, setTheme, updateAppearance, resetAppearance, restoreGymDefault, syncFromAuth]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export default ThemeContext;
