import type { JSX } from 'react'
import { isLocale } from '@/i18n/config'
import { withPageSession } from '@/lib/auth/require-auth'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { officeOf } from '@/lib/cad/office'
import { programTaskOf } from '@/lib/cad/program-page'
import { findSavedLocale } from '@/lib/user-preferences/locale'
import { CadEntry } from './cad-entry'

export default async function CadRoute({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string | string[]; relink?: string | string[]; install?: string | string[]; task?: string | string[] }>
}): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const enabled = isCadConnectorEnabled(session)
    const [{ lang, relink, install, task }, saved, office] = await Promise.all([searchParams, findSavedLocale(), enabled ? officeOf(session) : null])
    const spoken = typeof lang === 'string' && isLocale(lang) ? lang : null
    return (
      <CadEntry
        spoken={saved.known && saved.locale === null ? spoken : null}
        office={office}
        relink={relink !== undefined}
        install={install !== undefined}
        task={programTaskOf(task)}
        fromProgram={spoken !== null}
      />
    )
  })
}
