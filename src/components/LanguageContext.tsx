import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  formatCurrencyLocalized,
  formatDateLocalized,
  formatNumberLocalized,
  getAppDocumentTitle,
  loadStoredLanguage,
  saveStoredLanguage,
  tx as translatePair,
  type AppLanguage,
} from '../lib/i18n.ts';

interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (next: AppLanguage) => void;
  toggleLang: () => void;
  tx: (idText: string, enText: string) => string;
  formatDate: (dateISO: string, withDayName?: boolean) => string;
  formatMoney: (value: number, symbol?: string) => string;
  formatNum: (value: number) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(() => loadStoredLanguage());

  const setLang = useCallback((next: AppLanguage) => {
    setLangState(next);
    saveStoredLanguage(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: AppLanguage = prev === 'id' ? 'en' : 'id';
      saveStoredLanguage(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.title = getAppDocumentTitle(lang);
    }
  }, [lang]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      setLang,
      toggleLang,
      tx: (idText: string, enText: string) => translatePair(lang, idText, enText),
      formatDate: (dateISO: string, withDayName = false) =>
        formatDateLocalized(dateISO, lang, withDayName),
      formatMoney: (val: number, symbol = '$') => formatCurrencyLocalized(val, symbol, lang),
      formatNum: (val: number) => formatNumberLocalized(val, lang),
    }),
    [lang, setLang, toggleLang]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (ctx) return ctx;
  return {
    lang: 'id',
    setLang: saveStoredLanguage,
    toggleLang: () => {},
    tx: (idText: string) => idText,
    formatDate: (dateISO: string, withDayName = false) =>
      formatDateLocalized(dateISO, 'id', withDayName),
    formatMoney: (val: number, symbol = '$') => formatCurrencyLocalized(val, symbol, 'id'),
    formatNum: (val: number) => formatNumberLocalized(val, 'id'),
  };
}
