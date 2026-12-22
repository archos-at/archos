import type { JSX } from 'react'
import { notFound } from 'next/navigation'
import { isLocale } from '@/i18n/config'
import { withPageSession } from '@/lib/auth/require-auth'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { findSavedLocale } from '@/lib/user-preferences/locale'
import { CadEntry } from './cad-entry'

export default async function CadRoute({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string | string[] }>
}): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isCadConnectorEnabled(session)) notFound()
    const [{ lang }, saved] = await Promise.all([searchParams, findSavedLocale()])
    const spoken = typeof lang === 'string' && isLocale(lang) ? lang : null
    return <CadEntry spoken={saved.known && saved.locale === null ? spoken : null} />
  })
}
