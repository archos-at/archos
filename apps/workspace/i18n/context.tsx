'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
import { loadLocale } from './loaded-namespace'
import { translatorFor, type Namespace } from './namespace'
import type { Translator } from './translate'
import { patchUserPreferences } from '@/lib/user-preferences/client'

interface I18nContextValue {
  locale: Locale
  localeNames: Record<Locale, string>
  setLocale: (locale: Locale) => void
}

const I18nContext = createContext<I18nContextValue | null>(null)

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
    writeLocaleCookie(locale)
  }, [locale])

  const wanted = useRef(initialLocale)
  const setLocale = useCallback((next: Locale): void => {
    wanted.current = next
    void patchUserPreferences({ locale: next })
    const show = (): void => {
      if (wanted.current !== next) return
      setLocaleState(next)
      document.documentElement.lang = next
    }
    const loading = loadLocale(next)
    if (!loading) return show()
    // Saved already, so the reload that a failed chunk causes comes back in the new language.
    writeLocaleCookie(next)
    void loading.then(show)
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
