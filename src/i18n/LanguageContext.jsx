import { createContext, useContext, useState, useCallback, useMemo } from "react";
import translations from "./translations";

const LanguageContext = createContext(null);

/**
 * 检测默认语言：localStorage > navigator.language > "en"
 * zh-* → 中文，其余 → 英文
 */
function detectLanguage() {
  try {
    const stored = localStorage.getItem("lang");
    if (stored === "zh" || stored === "en") return stored;
  } catch {
    // localStorage unavailable
  }
  if (typeof navigator !== "undefined" && navigator.language?.startsWith("zh")) {
    return "zh";
  }
  return "en";
}

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(detectLanguage);

  const setLang = useCallback((newLang) => {
    setLangState(newLang);
    try {
      localStorage.setItem("lang", newLang);
    } catch {
      // ignore
    }
  }, []);

  /**
   * 翻译函数，支持插值 {xxx}
   */
  const t = useCallback(
    (key, params = {}) => {
      const dict = translations[lang] ?? translations.en;
      let result = dict[key];
      if (result === undefined) {
        console.warn(`[i18n] Missing translation key: "${key}" for lang: "${lang}"`);
        return key;
      }
      // 插值替换 {name}, {message}, {n} 等
      for (const [k, v] of Object.entries(params)) {
        result = result.replace(`{${k}}`, String(v));
      }
      return result;
    },
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useLanguage() must be used within <LanguageProvider>");
  }
  return ctx;
}
