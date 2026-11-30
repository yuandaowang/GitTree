import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { LanguagePreference } from '../types';

import enCommon from './locales/en-US/common.json';
import enDashboard from './locales/en-US/dashboard.json';
import enRepo from './locales/en-US/repo.json';
import enSettings from './locales/en-US/settings.json';

import zhCommon from './locales/zh-CN/common.json';
import zhDashboard from './locales/zh-CN/dashboard.json';
import zhRepo from './locales/zh-CN/repo.json';
import zhSettings from './locales/zh-CN/settings.json';

export type SupportedLocale = 'en-US' | 'zh-CN';

const LANGUAGE_PREF_KEY = 'gittree.language';

export const resources = {
  'en-US': {
    common: enCommon,
    dashboard: enDashboard,
    repo: enRepo,
    settings: enSettings,
  },
  'zh-CN': {
    common: zhCommon,
    dashboard: zhDashboard,
    repo: zhRepo,
    settings: zhSettings,
  },
} as const;

export function detectSystemLocale(): SupportedLocale {
  if (typeof navigator === 'undefined') return 'en-US';
  const lang = (navigator.language || 'en-US').toLowerCase();
  return lang.startsWith('zh') ? 'zh-CN' : 'en-US';
}

export function resolveLocale(pref?: LanguagePreference | string | null): SupportedLocale {
  if (pref === 'zh-CN' || pref === 'en-US') return pref;
  return detectSystemLocale();
}

export function readStoredLanguagePreference(): LanguagePreference {
  try {
    const raw = localStorage.getItem(LANGUAGE_PREF_KEY);
    if (raw === 'zh-CN' || raw === 'en-US' || raw === 'system') return raw;
  } catch {
    // ignore storage errors
  }
  return 'system';
}

export function applyLanguagePreference(pref?: LanguagePreference | string | null): SupportedLocale {
  const normalized: LanguagePreference =
    pref === 'zh-CN' || pref === 'en-US' ? pref : 'system';
  try {
    localStorage.setItem(LANGUAGE_PREF_KEY, normalized);
  } catch {
    // ignore storage errors
  }
  const resolved = resolveLocale(normalized);
  if (i18n.language !== resolved) {
    void i18n.changeLanguage(resolved);
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = resolved;
  }
  return resolved;
}

const initialLocale = resolveLocale(readStoredLanguagePreference());

void i18n.use(initReactI18next).init({
  resources,
  lng: initialLocale,
  fallbackLng: 'en-US',
  defaultNS: 'common',
  ns: ['common', 'dashboard', 'repo', 'settings'],
  interpolation: {
    escapeValue: false,
  },
  returnNull: false,
});

if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLocale;
}

export default i18n;
