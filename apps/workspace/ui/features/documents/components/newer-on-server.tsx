'use client'

import { createContext, useContext, type JSX, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { NewerOnServer } from '@/lib/file-server/wire'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'

export type NewerByDocument = ReadonlyMap<string, NewerOnServer>

const NewerContext = createContext<NewerByDocument>(new Map())
const LinkedContext = createContext(false)

/** Which documents below have something newer on the office's own server. */
export const NewerOnServerProvider = ({ newer, linked, children }: { newer: NewerByDocument; linked: boolean; children: ReactNode }): JSX.Element => (
  <LinkedContext.Provider value={linked}>
    <NewerContext.Provider value={newer}>{children}</NewerContext.Provider>
  </LinkedContext.Provider>
)

export const useServerLinked = (): boolean => useContext(LinkedContext)

export const useNewerOnServer = (documentId: string): NewerOnServer | null => useContext(NewerContext).get(documentId) ?? null

export function NewerOnServerBadge({ newer, className }: { newer: NewerOnServer; className?: string }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const title = t('origin.newerTitle', { name: newer.path.slice(newer.path.lastIndexOf('/') + 1), modified: formatDate(newer.modified, locale) })
  return (
    <Badge variant="outline" className={cn('text-foreground shrink-0 font-medium', className)} title={title} aria-label={`${t('origin.newerBadge')}. ${title}`} data-testid="newer-on-server">
      {t('origin.newerBadge')}
    </Badge>
  )
}
