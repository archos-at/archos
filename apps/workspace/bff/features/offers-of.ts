import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getUserPreferences } from '@/lib/user-preferences/service'
import { featuresHeldBy } from './held'
import { OFFERS, standingFrom, type OfferedFeature, type OfferStanding } from './offers'

export interface OffersToPerson {
  held: OfferedFeature[]
  standing: Partial<Record<OfferedFeature, OfferStanding>>
}

export const NO_OFFERS: OffersToPerson = { held: [], standing: {} }

export async function offersTo(session: AuthorizedSession): Promise<OffersToPerson> {
  const held: ReadonlySet<string> = new Set(featuresHeldBy(session))
  return {
    held: OFFERS.map(({ feature }) => feature).filter((feature) => held.has(feature)),
    standing: standingFrom(await getUserPreferences(session)),
  }
}
