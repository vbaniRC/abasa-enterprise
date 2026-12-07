"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_UI_THEME,
  UI_THEME_STORAGE_KEY,
  resolveUiTheme,
  type UiTheme,
} from "@/lib/theme";

type ThemeContextValue = {
  theme: UiTheme;
  setTheme: (theme: UiTheme) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyUiTheme(theme: UiTheme) {
  document.documentElement.setAttribute("data-ui-theme", theme);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<UiTheme>(DEFAULT_UI_THEME);

  useEffect(() => {
    const stored = window.localStorage.getItem(UI_THEME_STORAGE_KEY);
    const resolved = resolveUiTheme(stored);
    setThemeState(resolved);
    applyUiTheme(resolved);
  }, []);

  const setTheme = useCallback((next: UiTheme) => {
    const resolved = resolveUiTheme(next);
    setThemeState(resolved);
    applyUiTheme(resolved);
    window.localStorage.setItem(UI_THEME_STORAGE_KEY, resolved);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useUiTheme() {
  const context = useContext(ThemeContext);

  if (!context) {
    throw new Error("useUiTheme must be used within ThemeProvider");
  }

  return context;
}
