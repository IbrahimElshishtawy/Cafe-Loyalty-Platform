'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';

export type Locale = 'ar' | 'en';
export type Theme = 'light' | 'dark';

interface AppPreferencesContextValue {
  locale: Locale;
  dir: 'rtl' | 'ltr';
  theme: Theme;
  toggleLocale: () => void;
  toggleTheme: () => void;
  t: (ar: string, en: string) => string;
}

const AppPreferencesContext = createContext<AppPreferencesContextValue | null>(
  null,
);

export function AppPreferencesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [locale, setLocale] = useState<Locale>('ar');
  const [theme, setTheme] = useState<Theme>('light');

  useEffect(() => {
    const savedLocale = localStorage.getItem('cl_locale') as Locale | null;
    const savedTheme = localStorage.getItem('cl_theme') as Theme | null;
    if (savedLocale === 'ar' || savedLocale === 'en') setLocale(savedLocale);
    if (savedTheme === 'light' || savedTheme === 'dark') setTheme(savedTheme);
  }, []);

  useEffect(() => {
    const dir = locale === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    localStorage.setItem('cl_locale', locale);
  }, [locale]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('cl_theme', theme);
  }, [theme]);

  const toggleLocale = useCallback(
    () => setLocale((prev) => (prev === 'ar' ? 'en' : 'ar')),
    [],
  );
  const toggleTheme = useCallback(
    () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light')),
    [],
  );
  const t = useCallback(
    (ar: string, en: string) => (locale === 'ar' ? ar : en),
    [locale],
  );

  return (
    <AppPreferencesContext.Provider
      value={{
        locale,
        dir: locale === 'ar' ? 'rtl' : 'ltr',
        theme,
        toggleLocale,
        toggleTheme,
        t,
      }}
    >
      {children}
    </AppPreferencesContext.Provider>
  );
}

export function useAppPreferences() {
  const ctx = useContext(AppPreferencesContext);
  if (!ctx) {
    throw new Error('useAppPreferences must be used inside AppPreferencesProvider');
  }
  return ctx;
}
