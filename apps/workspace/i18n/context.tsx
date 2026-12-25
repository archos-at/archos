'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  defaultLocale,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE_SECONDS,
  localeNames,
  type Locale,
} from './config'
import { translatorFor, type Namespace } from './namespace'
import type { Translator } from './translate'
import { patchUserPreferences } from '@/lib/user-preferences/client'

interface I18nContextValue {
  locale: Locale
  localeNames: Record<Locale, string>
  setLocale: (locale: Locale) => void
}

const I18nContext = createContext<I18nContextValue | null>(null)

function hasLocaleCookie(): boolean {
  return typeof document !== 'undefined' && document.cookie.split('; ').some((pair) => pair.startsWith(`${LOCALE_COOKIE}=`) && pair.length > LOCALE_COOKIE.length + 1)
}

function writeLocaleCookie(locale: Locale): void {
  if (typeof document === 'undefined') return
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; samesite=lax`
}

export interface I18nProviderProps {
  initialLocale: Locale
  children: ReactNode
}

export function I18nProvider({ initialLocale, children }: I18nProviderProps): ReactNode {
  const [locale, setLocaleState] = useState<Locale>(initialLocale)

  useEffect(() => {
    if (!hasLocaleCookie()) writeLocaleCookie(locale)
  }, [locale])

  const setLocale = useCallback((next: Locale): void => {
    setLocaleState(next)
    writeLocaleCookie(next)
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next
    }
    void patchUserPreferences({ locale: next })
  }, [])

  const value = useMemo<I18nContextValue>(
    () => ({ locale, localeNames, setLocale }),
    [locale, setLocale]
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

const OUTSIDE_PROVIDER: I18nContextValue = {
  locale: defaultLocale,
  localeNames,
  setLocale: () => {},
}

function useI18nContext(): I18nContextValue {
  return useContext(I18nContext) ?? OUTSIDE_PROVIDER
}

export function useLocale(): {
  locale: Locale
  setLocale: (locale: Locale) => void
  localeNames: Record<Locale, string>
} {
  const { locale, setLocale, localeNames: names } = useI18nContext()
  return { locale, setLocale, localeNames: names }
}

export function useTranslations(namespace: Namespace, scope?: string): Translator {
  const { locale } = useI18nContext()
  return useMemo(() => translatorFor(namespace, locale, scope), [namespace, locale, scope])
}
