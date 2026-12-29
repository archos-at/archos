'use client'

import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import { resolveDesignSystem } from '@/adapters/api/design-systems-client'
import type { OfficeLookRights } from '@/lib/shell/chrome'

export type LookOffer = 'arrival' | 'file'

interface OfficeLook extends OfficeLookRights {
  readonly officeName: string | null
  /** What the person said no to; it does not come back in this browser. */
  readonly declined: ReadonlySet<LookOffer>
  readonly decline: (offer: LookOffer) => void
  /** Raised once a look was saved, so an open offer checks again. */
  readonly revision: number
  readonly lookSaved: () => void
}

const OFFERS: readonly LookOffer[] = ['arrival', 'file']
const EVERY_OFFER: ReadonlySet<LookOffer> = new Set(OFFERS)

const NOBODY: OfficeLook = {
  officeName: null,
  canManage: false,
  designsInChat: false,
  holder: null,
  declined: EVERY_OFFER,
  decline: () => undefined,
  revision: 0,
  lookSaved: () => undefined,
}

const OfficeLookContext = createContext<OfficeLook>(NOBODY)

const declinedKey = (holder: string, offer: LookOffer): string => `office-look-declined:${holder}:${offer}`

function readDeclined(holder: string): ReadonlySet<LookOffer> {
  try {
    return new Set(OFFERS.filter((offer) => window.localStorage.getItem(declinedKey(holder, offer)) !== null))
  } catch {
    return new Set()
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
  const [declined, setDeclined] = useState(EVERY_OFFER)
  const [revision, setRevision] = useState(0)
  useEffect(() => startTransition(() => setDeclined(holder === null ? EVERY_OFFER : readDeclined(holder))), [holder])
  const decline = useCallback((offer: LookOffer) => {
    setDeclined((current) => new Set([...current, offer]))
    try {
      if (holder) window.localStorage.setItem(declinedKey(holder, offer), '1')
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
export function useLookOffered(offer: LookOffer, projectId: string | null, asked: boolean): boolean {
  const { canManage, declined, revision } = useOfficeLook()
  const [standard, setStandard] = useState(false)
  const reads = asked && canManage && !declined.has(offer)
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
