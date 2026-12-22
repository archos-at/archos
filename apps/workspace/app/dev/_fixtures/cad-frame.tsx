'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { I18nProvider } from '@/i18n'

/** `?locale=en&theme=dark`: one state in one look, so a screenshot is one address. */
export function CadFrame({ children }: { children: ReactNode }): JSX.Element {
  const params = useSearchParams()
  const locale = params?.get('locale') === 'en' ? 'en' : 'de'
  const dark = params?.get('theme') === 'dark'
  const [ready, setReady] = useState(false)
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    setReady(true)
  }, [dark])
  return (
    <I18nProvider key={locale} initialLocale={locale} fixedLocale>
      {ready ? children : null}
    </I18nProvider>
  )
}
