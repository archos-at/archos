'use client'

import { createContext, useContext, useEffect, useState, type JSX, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { capturePosthog } from '@/lib/analytics/posthog'
import { postReleaseSummarySeen } from '@/lib/release-notes/client'
import type { WhatsNewNoticeState } from '@/lib/release-notes/release-notes-wire'

const PAGE = '/app/whats-new'

const UnseenNewsContext = createContext(false)

/** Whether a week of news is out that the person has not opened. Opening the page settles it. */
export const useUnseenNews = (): boolean => useContext(UnseenNewsContext)

export function UnseenNewsProvider({ state, children }: { state: WhatsNewNoticeState | null; children: ReactNode }): JSX.Element {
  const reading = (usePathname() ?? '').startsWith(PAGE)
  const [seen, setSeen] = useState<string | null>(null)
  const week = state?.summary.id ?? null
  const quietly = state?.quietly ?? false
  const owed = week !== null && seen !== week

  useEffect(() => {
    if (!owed || !(reading || quietly)) return
    setSeen(week)
    void postReleaseSummarySeen(week)
    if (reading) capturePosthog('whats_new_opened', { week })
  }, [owed, reading, quietly, week])

  return <UnseenNewsContext.Provider value={owed && !quietly && !reading}>{children}</UnseenNewsContext.Provider>
}
