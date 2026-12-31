'use client'

import { listPeopleWithAccess } from '@/adapters/api/project-members-client'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { useLoaded } from './use-loaded'

const PEOPLE_NAMED = 4

export interface PeopleWithAccess {
  count: number
  /** “Anna, Bert and 3 more”. */
  names: string
}

/** Who can look into a folder once it belongs to this project. Null until that is known. */
export function usePeopleWithAccess(projectId: string): PeopleWithAccess | null {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const { data } = useLoaded(`people:${projectId}`, () => listPeopleWithAccess(projectId))
  if (!data || data.length === 0) return null
  const left = data.length - PEOPLE_NAMED
  const named = data.slice(0, PEOPLE_NAMED).map(({ name }) => name)
  const all = left > 0 ? [...named, t('whole.morePeople', { count: left, formatted: count(left) })] : named
  return { count: data.length, names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(all) }
}
