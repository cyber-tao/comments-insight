import { useState, useEffect, useCallback } from 'react';
import { STORAGE, THEME } from '@/config/constants';
import { ExtensionAPI } from '@/utils/extension-api';
import { applyThemeToDocument, ThemeMode, ResolvedTheme } from '@/utils/theme-applier';

function isValidThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(THEME.DEFAULT);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>('light');

  const applyTheme = useCallback((mode: ThemeMode) => {
    const effectiveTheme = applyThemeToDocument(mode);
    setResolvedTheme(effectiveTheme);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadTheme = async () => {
      try {
        const settings = await ExtensionAPI.getSettings();
        const savedTheme = isValidThemeMode(settings?.theme) ? settings.theme : THEME.DEFAULT;
        if (cancelled) {
          return;
        }
        setTheme(savedTheme);
        applyTheme(savedTheme);
      } catch {
        if (!cancelled) {
          applyTheme(THEME.DEFAULT);
        }
      }
    };

    void loadTheme();

    return () => {
      cancelled = true;
    };
  }, [applyTheme]);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
      return;
    }

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== 'local' || !changes[STORAGE.SETTINGS_KEY]) {
        return;
      }
      const nextSettings = changes[STORAGE.SETTINGS_KEY].newValue as
        | { theme?: unknown }
        | undefined;
      if (isValidThemeMode(nextSettings?.theme)) {
        setTheme(nextSettings.theme);
        applyTheme(nextSettings.theme);
      }
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, [applyTheme]);

  useEffect(() => {
    if (theme !== 'system') return;

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => applyTheme('system');

    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [theme, applyTheme]);

  const updateTheme = useCallback(
    (newTheme: ThemeMode) => {
      setTheme(newTheme);
      applyTheme(newTheme);
    },
    [applyTheme],
  );

  return {
    theme,
    resolvedTheme,
    setTheme: updateTheme,
    isDark: resolvedTheme === 'dark',
  };
}
