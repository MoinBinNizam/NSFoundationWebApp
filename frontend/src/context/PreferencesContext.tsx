import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Language, translateText } from '../i18n/translations';

export type Theme = 'dark' | 'light';
export type BanglaFont =
  | 'solaiman-lipi'
  | 'sutonnymj'
  | 'hind-siliguri'
  | 'noto-sans-bengali'
  | 'kalpurush'
  | 'tiro-bangla'
  | 'anek-bangla'
  | 'default';

export type EnglishFont =
  | 'plus-jakarta-sans'
  | 'inter'
  | 'outfit'
  | 'roboto'
  | 'poppins'
  | 'lora'
  | 'default';

export type FontSize = 'small' | 'medium' | 'large' | 'xlarge';

export const BANGLA_PRIMARY_MAP: Record<BanglaFont, string> = {
  'solaiman-lipi': "'SolaimanLipi', 'Kalpurush', 'Noto Sans Bengali'",
  'sutonnymj': "'SutonnyMJ', 'SolaimanLipi', 'Kalpurush', 'Noto Sans Bengali'",
  'hind-siliguri': "'Hind Siliguri', 'Plus Jakarta Sans'",
  'noto-sans-bengali': "'Noto Sans Bengali', 'Plus Jakarta Sans'",
  'kalpurush': "'Kalpurush', 'SolaimanLipi', 'Noto Sans Bengali'",
  'tiro-bangla': "'Tiro Bangla', 'Noto Serif Bengali'",
  'anek-bangla': "'Anek Bangla', 'Plus Jakarta Sans'",
  default: "'Plus Jakarta Sans'",
};

export const ENGLISH_PRIMARY_MAP: Record<EnglishFont, string> = {
  'plus-jakarta-sans': "'Plus Jakarta Sans'",
  inter: "'Inter'",
  outfit: "'Outfit'",
  roboto: "'Roboto'",
  poppins: "'Poppins'",
  lora: "'Lora', Georgia",
  default: "'Plus Jakarta Sans'",
};

export const FONT_FAMILY_MAP: Record<BanglaFont, string> = {
  'solaiman-lipi': "'SolaimanLipi', 'Kalpurush', 'Noto Sans Bengali', sans-serif",
  'sutonnymj': "'SutonnyMJ', 'SolaimanLipi', 'Kalpurush', 'Noto Sans Bengali', sans-serif",
  'hind-siliguri': "'Hind Siliguri', 'Plus Jakarta Sans', system-ui, sans-serif",
  'noto-sans-bengali': "'Noto Sans Bengali', 'Plus Jakarta Sans', system-ui, sans-serif",
  'kalpurush': "'Kalpurush', 'SolaimanLipi', 'Noto Sans Bengali', sans-serif",
  'tiro-bangla': "'Tiro Bangla', 'Noto Serif Bengali', 'Plus Jakarta Sans', serif",
  'anek-bangla': "'Anek Bangla', 'Plus Jakarta Sans', system-ui, sans-serif",
  default: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
};

export const ENGLISH_FONT_FAMILY_MAP: Record<EnglishFont, string> = {
  'plus-jakarta-sans': "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
  inter: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
  outfit: "'Outfit', -apple-system, BlinkMacSystemFont, sans-serif",
  roboto: "'Roboto', -apple-system, BlinkMacSystemFont, sans-serif",
  poppins: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif",
  lora: "'Lora', Georgia, serif",
  default: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
};

const FONT_SIZE_MAP: Record<FontSize, string> = {
  small: '14px',
  medium: '16px',
  large: '18px',
  xlarge: '20px',
};

interface PreferencesContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  language: Language;
  setLanguage: (language: Language) => void;
  banglaFont: BanglaFont;
  setBanglaFont: (font: BanglaFont) => void;
  englishFont: EnglishFont;
  setEnglishFont: (font: EnglishFont) => void;
  fontSize: FontSize;
  setFontSize: (size: FontSize) => void;
  t: (english: string) => string;
  formatAmount: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string;
}

const PreferencesContext = createContext<PreferencesContextValue | undefined>(undefined);

const VALID_BANGLA_FONTS: BanglaFont[] = [
  'solaiman-lipi',
  'sutonnymj',
  'hind-siliguri',
  'noto-sans-bengali',
  'kalpurush',
  'tiro-bangla',
  'anek-bangla',
  'default',
];
const VALID_ENGLISH_FONTS: EnglishFont[] = [
  'plus-jakarta-sans',
  'inter',
  'outfit',
  'roboto',
  'poppins',
  'lora',
  'default',
];
const VALID_FONT_SIZES: FontSize[] = ['small', 'medium', 'large', 'xlarge'];

function getActiveUserScope(): string {
  try {
    const raw = sessionStorage.getItem('user') || localStorage.getItem('user');
    if (raw) {
      const parsed = JSON.parse(raw) as { id?: string; _id?: string; email?: string };
      return parsed.id || parsed._id || parsed.email || 'guest';
    }
  } catch {
    // Ignore malformed storage
  }
  return 'guest';
}

function readScopedLanguage(scope: string): Language {
  const saved = (localStorage.getItem(`language:${scope}`) || (scope === 'guest' ? localStorage.getItem('language') : null)) as Language | null;
  return saved === 'en' || saved === 'bn' ? saved : 'bn';
}

function readScopedBanglaFont(scope: string): BanglaFont {
  const saved = (localStorage.getItem(`banglaFont:${scope}`) || (scope === 'guest' ? localStorage.getItem('banglaFont') : null)) as BanglaFont | null;
  return saved && VALID_BANGLA_FONTS.includes(saved) ? saved : 'solaiman-lipi';
}

function readScopedEnglishFont(scope: string): EnglishFont {
  const saved = (localStorage.getItem(`englishFont:${scope}`) || (scope === 'guest' ? localStorage.getItem('englishFont') : null)) as EnglishFont | null;
  return saved && VALID_ENGLISH_FONTS.includes(saved) ? saved : 'plus-jakarta-sans';
}

function readScopedFontSize(scope: string): FontSize {
  const saved = (localStorage.getItem(`fontSize:${scope}`) || (scope === 'guest' ? localStorage.getItem('fontSize') : null)) as FontSize | null;
  return saved && VALID_FONT_SIZES.includes(saved) ? saved : 'medium';
}

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Color theme switching is disabled; enforce default Dark Mode across all devices
  const theme: Theme = 'dark';
  const setTheme = (_next: Theme) => {};
  const [userScope, setUserScope] = useState<string>(() => getActiveUserScope());
  const [language, setLanguage] = useState<Language>(() => readScopedLanguage(getActiveUserScope()));
  const [banglaFont, setBanglaFont] = useState<BanglaFont>(() => readScopedBanglaFont(getActiveUserScope()));
  const [englishFont, setEnglishFont] = useState<EnglishFont>(() => readScopedEnglishFont(getActiveUserScope()));
  const [fontSize, setFontSize] = useState<FontSize>(() => readScopedFontSize(getActiveUserScope()));

  useEffect(() => {
    const syncScopeFromAuth = () => {
      const nextScope = getActiveUserScope();
      setUserScope(nextScope);
      setLanguage(readScopedLanguage(nextScope));
      setBanglaFont(readScopedBanglaFont(nextScope));
      setEnglishFont(readScopedEnglishFont(nextScope));
      setFontSize(readScopedFontSize(nextScope));
    };
    window.addEventListener('auth:user-changed', syncScopeFromAuth);
    window.addEventListener('auth:unauthorized', syncScopeFromAuth);
    return () => {
      window.removeEventListener('auth:user-changed', syncScopeFromAuth);
      window.removeEventListener('auth:unauthorized', syncScopeFromAuth);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.lang = language === 'bn' ? 'bn' : 'en';
    localStorage.setItem('theme', 'dark');
  }, [language]);

  useEffect(() => {
    localStorage.setItem(`language:${userScope}`, language);
    localStorage.setItem('language', language);
  }, [language, userScope]);

  // Dynamically apply selected font to root and body based on current language
  // Ensures user's selected Bangla font is ALWAYS the fallback for Bengali text, even in English mode!
  useEffect(() => {
    document.documentElement.setAttribute('data-language', language);
    document.documentElement.setAttribute('data-bangla-font', banglaFont);
    document.documentElement.setAttribute('data-english-font', englishFont);

    const banglaPrimary = BANGLA_PRIMARY_MAP[banglaFont] || BANGLA_PRIMARY_MAP['solaiman-lipi'];
    const englishPrimary = ENGLISH_PRIMARY_MAP[englishFont] || ENGLISH_PRIMARY_MAP['plus-jakarta-sans'];

    const activeFont =
      language === 'bn'
        ? `${banglaPrimary}, ${englishPrimary}, system-ui, sans-serif`
        : `${englishPrimary}, -apple-system, BlinkMacSystemFont, ${banglaPrimary}, system-ui, sans-serif`;

    document.documentElement.style.setProperty('--font-bangla-selected', `${banglaPrimary}, system-ui, sans-serif`);
    document.documentElement.style.setProperty('--font-sans', activeFont);
    document.body.style.setProperty('font-family', activeFont, 'important');

    localStorage.setItem(`banglaFont:${userScope}`, banglaFont);
    localStorage.setItem(`englishFont:${userScope}`, englishFont);
    localStorage.setItem('banglaFont', banglaFont);
    localStorage.setItem('englishFont', englishFont);
  }, [language, banglaFont, englishFont, userScope]);

  // Dynamically apply selected font size to root html
  useEffect(() => {
    document.documentElement.setAttribute('data-font-size', fontSize);
    const chosenSize = FONT_SIZE_MAP[fontSize] || '16px';
    document.documentElement.style.setProperty('font-size', chosenSize, 'important');
    localStorage.setItem(`fontSize:${userScope}`, fontSize);
    localStorage.setItem('fontSize', fontSize);
  }, [fontSize, userScope]);

  const locale = language === 'bn' ? 'bn-BD' : 'en-BD';
  // Financial and reference numbers remain in Latin digits in every language
  // so member IDs, totals, and statements are unambiguous.
  const numericLocale = 'en-BD';
  const value = useMemo(
    () => ({
      theme,
      setTheme,
      language,
      setLanguage,
      banglaFont,
      setBanglaFont,
      englishFont,
      setEnglishFont,
      fontSize,
      setFontSize,
      t: (english: string) => translateText(english, language),
      formatAmount: (amount: number, options: Intl.NumberFormatOptions = {}) =>
        new Intl.NumberFormat(numericLocale, {
          minimumFractionDigits: 0,
          maximumFractionDigits: 2,
          ...options,
        }).format(Number(amount || 0)),
      formatNumber: (number: number, options: Intl.NumberFormatOptions = {}) =>
        new Intl.NumberFormat(numericLocale, options).format(Number(number || 0)),
      formatDate: (
        date: string | number | Date,
        options: Intl.DateTimeFormatOptions = {}
      ) => {
        const hasStyle = Boolean(options.dateStyle || options.timeStyle);
        const finalOptions: Intl.DateTimeFormatOptions = hasStyle
          ? options
          : {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
              ...options,
            };
        return new Intl.DateTimeFormat(locale, finalOptions).format(new Date(date));
      },
    }),
    [theme, language, banglaFont, englishFont, fontSize, locale, numericLocale]
  );
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
};

export const usePreferences = () => {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error('usePreferences must be used within PreferencesProvider.');
  return context;
};


