import { createContext, useContext, useState, useCallback, useMemo, useEffect, createElement } from "react";

const ThemeContext = createContext(null);

const THEME_KEY = "theme";

function detectTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
  } catch {
    // localStorage unavailable
  }
  return "system";
}

/** 根据当前模式解析出实际主题（system 时查询媒体查询） */
function resolveActualTheme(mode) {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  // system
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

export function ThemeProvider({ children }) {
  const [mode, setModeState] = useState(detectTheme);
  const [actual, setActual] = useState(() => resolveActualTheme(detectTheme()));

  const setMode = useCallback((newMode) => {
    setModeState(newMode);
    try {
      localStorage.setItem(THEME_KEY, newMode);
    } catch {
      // ignore
    }
  }, []);

  // 监听系统主题变化（仅 system 模式时需要）
  useEffect(() => {
    if (mode !== "system") {
      setActual(resolveActualTheme(mode));
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => setActual(resolveActualTheme("system"));
    setActual(resolveActualTheme("system"));
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [mode]);

  // 同步 data-theme 到 <html>
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", actual);
  }, [actual]);

  const value = useMemo(() => ({ mode, actual, setMode }), [mode, actual, setMode]);

  return createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme() must be used within <ThemeProvider>");
  return ctx;
}
