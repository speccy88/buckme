import { createContext, useContext } from 'react';

let currentLocale = 'fr';
try {
  if (localStorage.getItem('buckme-language') === 'en') currentLocale = 'en';
} catch {
  // An unavailable browser store still allows changing language for this page.
}

export const LocaleContext = createContext(null);

export function useLocale() {
  return useContext(LocaleContext);
}

export function getLocale() {
  return currentLocale;
}

export function saveLocale(locale) {
  currentLocale = locale;
  try {
    localStorage.setItem('buckme-language', locale);
  } catch {
    // Keep the current preference in memory.
  }
}
