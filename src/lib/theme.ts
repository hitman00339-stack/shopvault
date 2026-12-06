import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'shapvault-theme';
const THEME_EVENT = 'shapvault-theme-change';

function getSystemTheme(): Theme {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getTheme(): Theme {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') {
      return attr;
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored === 'light' || stored === 'dark') {
        return stored;
      }
    } catch {
      // Ignore storage access errors in restricted environments
    }
  }
  return getSystemTheme();
}

export function setTheme(theme: Theme, persist = true): Theme {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
  }
  if (persist && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: theme }));
  }
  return theme;
}

export function initTheme(): Theme {
  let stored: string | null = null;
  if (typeof window !== 'undefined') {
    try {
      stored = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      stored = null;
    }
  }
  const initial: Theme =
    stored === 'light' || stored === 'dark' ? stored : getSystemTheme();
  return setTheme(initial, false);
}

export function toggleTheme(): Theme {
  const next: Theme = getTheme() === 'dark' ? 'light' : 'dark';
  return setTheme(next, true);
}

export function useTheme(): { theme: Theme; toggle: () => void; setTheme: (t: Theme) => void } {
  const [theme, setLocalTheme] = useState<Theme>(() => getTheme());

  useEffect(() => {
    const handleEvent = (e: Event) => {
      const custom = e as CustomEvent<Theme>;
      if (custom.detail === 'light' || custom.detail === 'dark') {
        setLocalTheme(custom.detail);
      } else {
        setLocalTheme(getTheme());
      }
    };

    window.addEventListener(THEME_EVENT, handleEvent);
    return () => window.removeEventListener(THEME_EVENT, handleEvent);
  }, []);

  const toggle = useCallback(() => {
    toggleTheme();
  }, []);

  const applyTheme = useCallback((next: Theme) => {
    setTheme(next, true);
  }, []);

  return { theme, toggle, setTheme: applyTheme };
}
