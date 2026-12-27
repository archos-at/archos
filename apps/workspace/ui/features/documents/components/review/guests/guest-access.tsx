'use client'

import { createContext, useContext, type JSX, type ReactNode } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { GuestSessionView } from '@/lib/guest-review/wire'

const GuestAccessContext = createContext<GuestSessionView | null>(null)

export function GuestAccessProvider({ session, children }: { session: GuestSessionView; children: ReactNode }): JSX.Element {
  return <GuestAccessContext.Provider value={session}>{children}</GuestAccessContext.Provider>
}

/** The guest whose link opened this page, or null in the office. A review control the office alone has asks this first. */
export const useGuestAccess = (): GuestSessionView | null => useContext(GuestAccessContext)

/** "Guest access · Lena Gruber, MEP": where the office's review header has its own controls (v10). */
export function GuestAccessBadge(): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const session = useGuestAccess()
  if (!session) return null
  const { name, label } = session.guest
  return (
    <span className="text-muted-foreground truncate text-xs font-medium" data-testid="guest-access-badge">
      {label ? t('review.guest.accessWithLabel', { name, label }) : t('review.guest.access', { name })}
    </span>
  )
}
