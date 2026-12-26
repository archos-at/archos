'use client'

import { createContext, useCallback, useContext, useMemo, useState, type JSX, type ReactNode } from 'react'
import { capturePosthog } from '@/lib/analytics/posthog'
import { NEVER_OFFERED, preferenceOf, type OfferedFeature, type OfferStanding, type Reader } from '@/lib/features/offers'
import type { OffersToPerson } from '@/lib/features/offers-of'
import { patchUserPreferences } from '@/lib/user-preferences/client'

interface FeatureOffers {
  reader: Reader
  shown: (feature: OfferedFeature, messageId: string) => void
  taken: (feature: OfferedFeature, messageId: string) => void
}

const nothing = (): void => undefined
const NOTHING_OFFERED: FeatureOffers = { reader: { held: new Set(), standing: {} }, shown: nothing, taken: nothing }
const FeatureOffersContext = createContext<FeatureOffers>(NOTHING_OFFERED)

export const useFeatureOffers = (): FeatureOffers => useContext(FeatureOffersContext)

/** What this person was offered so far, kept with their preferences so that it holds on every device; `null` where it could not be read, and then nothing is offered. */
export function FeatureOffersProvider({ offers, children }: { offers: OffersToPerson | null; children: ReactNode }): JSX.Element {
  const [standing, setStanding] = useState(offers?.standing ?? {})
  const settle = useCallback(
    (feature: OfferedFeature, next: OfferStanding) => {
      setStanding((current) => ({ ...current, [feature]: next }))
      void patchUserPreferences({ [preferenceOf(feature)]: next })
    },
    [],
  )
  const value = useMemo((): FeatureOffers => {
    const now = (feature: OfferedFeature) => standing[feature] ?? NEVER_OFFERED
    return {
      reader: { held: new Set(offers?.held), standing },
      shown: (feature, messageId) => {
        const { shownUnder, taken } = now(feature)
        if (shownUnder.includes(messageId)) return
        settle(feature, { shownUnder: [...shownUnder, messageId], taken })
        capturePosthog('feature_offer_shown', { feature, message_id: messageId })
      },
      taken: (feature, messageId) => {
        settle(feature, { ...now(feature), taken: true })
        capturePosthog('feature_offer_taken', { feature, message_id: messageId })
      },
    }
  }, [offers, standing, settle])
  return <FeatureOffersContext.Provider value={offers ? value : NOTHING_OFFERED}>{children}</FeatureOffersContext.Provider>
}

/** Within a project, what may be offered there takes the place of what the office's permissions alone allow. */
export function FeatureOffersInProject({ held, children }: { held: readonly OfferedFeature[]; children: ReactNode }): JSX.Element {
  const offers = useFeatureOffers()
  const value = useMemo(() => (offers === NOTHING_OFFERED ? offers : { ...offers, reader: { ...offers.reader, held: new Set(held) } }), [offers, held])
  return <FeatureOffersContext.Provider value={value}>{children}</FeatureOffersContext.Provider>
}
