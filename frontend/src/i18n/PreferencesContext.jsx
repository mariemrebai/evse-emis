/**
 * Préférences de l'utilisateur : langue (fr / en / ar) et thème (clair / sombre).
 *
 * Usage dans un composant :
 *   const { t, lang, setLang, theme, setTheme, formatNumber } = usePreferences();
 *   t('home.title')                      -> texte dans la langue choisie
 *   t('result.okText', { name: 'Ali' })  -> avec remplacement de {name}
 *
 * Les choix sont mémorisés dans le navigateur (localStorage) et appliqués
 * sur <html> : attribut lang, dir="rtl" pour l'arabe, data-theme pour le thème.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DEFAULT_LANGUAGE, LANGUAGES, translations } from './translations.js';

export const THEMES = ['dark', 'light'];
const DEFAULT_THEME = 'dark';
const STORAGE_KEYS = { lang: 'evse.lang', theme: 'evse.theme' };

function loadChoice(key, allowed, fallback) {
  try {
    const value = localStorage.getItem(key);
    return allowed.includes(value) ? value : fallback;
  } catch {
    return fallback; // stockage indisponible : valeur par défaut
  }
}

function saveChoice(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sans stockage, le choix vaut pour la session en cours */
  }
}

/** lookup(dict, 'a.b.c') -> dict.a.b.c */
const lookup = (dict, key) => key.split('.').reduce((node, part) => node?.[part], dict);

const PreferencesContext = createContext(null);

export function PreferencesProvider({ children }) {
  const [lang, setLang] = useState(() => loadChoice(STORAGE_KEYS.lang, Object.keys(LANGUAGES), DEFAULT_LANGUAGE));
  const [theme, setTheme] = useState(() => loadChoice(STORAGE_KEYS.theme, THEMES, DEFAULT_THEME));
  const { dir, locale } = LANGUAGES[lang];

  const t = useCallback(
    (key, params = {}) => {
      const text = lookup(translations[lang], key) ?? lookup(translations[DEFAULT_LANGUAGE], key);
      if (typeof text !== 'string') return key;
      return text.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''));
    },
    [lang],
  );

  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = dir;
    document.title = t('app.title');
    saveChoice(STORAGE_KEYS.lang, lang);
  }, [lang, dir, t]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    saveChoice(STORAGE_KEYS.theme, theme);
  }, [theme]);

  /** formatNumber(4.83, 1) -> "4,8" (fr) / "4.8" (en) */
  const formatNumber = useCallback(
    (value, decimals = 1) =>
      Number(value).toLocaleString(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }),
    [locale],
  );

  /** 1.9 -> "1 h 54 min" */
  const formatDuration = useCallback(
    (hours) => {
      const totalMinutes = Math.round(hours * 60);
      const h = Math.floor(totalMinutes / 60);
      const m = totalMinutes % 60;
      if (h === 0) return `${m} ${t('units.min')}`;
      return `${h} ${t('units.h')} ${String(m).padStart(2, '0')} ${t('units.min')}`;
    },
    [t],
  );

  const formatTime = useCallback(
    (date) => date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    [locale],
  );

  /**
   * Message d'erreur dans la langue choisie.
   * Accepte une erreur de l'API ({code, params, message}), une clé
   * { key: 'charge.missingCurrent' } ou un simple texte.
   */
  const translateError = useCallback(
    (error) => {
      if (!error) return '';
      if (typeof error === 'string') return error;
      if (error.key) return t(error.key, error.params);
      if (error.code && lookup(translations[lang], `errors.${error.code}`)) {
        const params = { ...error.params };
        if (params.field) params.field = t(`fields.${params.field}`);
        return t(`errors.${error.code}`, params);
      }
      return error.message || t('errors.INTERNAL');
    },
    [lang, t],
  );

  const value = useMemo(
    () => ({
      lang,
      setLang,
      dir,
      theme,
      setTheme,
      t,
      formatNumber,
      formatDuration,
      formatTime,
      translateError,
    }),
    [lang, dir, theme, t, formatNumber, formatDuration, formatTime, translateError],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error('usePreferences() doit être utilisé dans <PreferencesProvider>.');
  return context;
}
