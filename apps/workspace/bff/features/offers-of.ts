import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getUserPreferences } from '@/lib/user-preferences/service'
import { featuresHeldBy, holderInProject, mayUse, type Holder } from './held'
import { OFFERS, standingFrom, type Offer, type OfferedFeature, type OfferStanding } from './offers'

export interface OffersToPerson {
  held: OfferedFeature[]
  standing: Partial<Record<OfferedFeature, OfferStanding>>
}

export const NO_OFFERS: OffersToPerson = { held: [], standing: {} }

function offeredTo(holder: Holder): OfferedFeature[] {
  const held: ReadonlySet<string> = new Set(featuresHeldBy(holder))
  return OFFERS.filter((offer: Offer & { needs?: Parameters<typeof mayUse>[1] }) => held.has(offer.feature) && mayUse(holder, offer.needs)).map(
    ({ feature }) => feature,
  )
}

/** What can be offered outside a project, where the office's permissions alone count. */
export async function offersTo(session: AuthorizedSession): Promise<OffersToPerson> {
  return {
    held: offeredTo({ featureFlags: session.featureFlags, may: new Set(session.permissions) }),
    standing: standingFrom(await getUserPreferences(session)),
  }
}

export const offersInProject = async (session: AuthorizedSession, projectId: string): Promise<OfferedFeature[]> =>
  offeredTo(await holderInProject(session, projectId))
