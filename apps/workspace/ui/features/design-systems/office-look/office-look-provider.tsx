'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import { resolveDesignSystem } from '@/adapters/api/design-systems-client'
import type { OfficeLookRights } from '@/lib/shell/chrome'

interface OfficeLook extends OfficeLookRights {
  readonly officeName: string | null
  /** The person said no to the offer; it does not come back in this browser. */
  readonly declined: boolean
  readonly decline: () => void
  /** Raised once a look was saved, so an open offer checks again. */
  readonly revision: number
  readonly lookSaved: () => void
}

const NOBODY: OfficeLook = {
  officeName: null,
  canManage: false,
  designsInChat: false,
  holder: null,
  declined: true,
  decline: () => undefined,
  revision: 0,
  lookSaved: () => undefined,
}

const OfficeLookContext = createContext<OfficeLook>(NOBODY)

const declinedKey = (holder: string): string => `office-look-declined:${holder}`

function readDeclined(holder: string): boolean {
  try {
    return window.localStorage.getItem(declinedKey(holder)) !== null
  } catch {
    return false
  }
}

export function OfficeLookProvider({
  officeName,
  rights,
  children,
}: {
  officeName: string | null
  rights: OfficeLookRights
  children: ReactNode
}): JSX.Element {
  const { canManage, designsInChat, holder } = rights
  const [declined, setDeclined] = useState(true)
  const [revision, setRevision] = useState(0)
  useEffect(() => setDeclined(holder === null || readDeclined(holder)), [holder])
  const decline = useCallback(() => {
    setDeclined(true)
    try {
      if (holder) window.localStorage.setItem(declinedKey(holder), '1')
    } catch {
      return
    }
  }, [holder])
  const lookSaved = useCallback(() => setRevision((current) => current + 1), [])
  const look = useMemo(
    () => ({ officeName, canManage, designsInChat, holder, declined, decline, revision, lookSaved }),
    [officeName, canManage, designsInChat, holder, declined, decline, revision, lookSaved]
  )
  return <OfficeLookContext.Provider value={look}>{children}</OfficeLookContext.Provider>
}

export const useOfficeLook = (): OfficeLook => useContext(OfficeLookContext)

/** Whether to offer a look of its own here: the person may give one, did not decline, and files still get the standard one. */
export function useLookOffered(projectId: string | null, asked: boolean): boolean {
  const { canManage, declined, revision } = useOfficeLook()
  const [standard, setStandard] = useState(false)
  const reads = asked && canManage && !declined
  useEffect(() => {
    if (!reads) return
    let current = true
    resolveDesignSystem(projectId ?? undefined)
      .then((system) => current && setStandard(system.scope === 'platform'))
      .catch(() => current && setStandard(false))
    return () => {
      current = false
    }
  }, [reads, projectId, revision])
  return reads && standard
}
