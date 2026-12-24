import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { getUserPreferences } from '@/lib/user-preferences/service'
import { personOf } from './ask'
import { listDevices } from './device-repository'
import { listInstallers } from './installers'
import { OFFER_ENDED_KEY } from './setup-wire'

/** The office has the program and a file to hand out. */
export const canOfferSetup = async (session: AuthorizedSession): Promise<boolean> => isCadConnectorEnabled(session) && (await listInstallers()).length > 0

/** Whether this person is still to hear of it: never connected, never said no. */
export async function isSetupOffered(session: AuthorizedSession): Promise<boolean> {
  if (!(await canOfferSetup(session))) return false
  if ((await getUserPreferences(session))[OFFER_ENDED_KEY]) return false
  return (await listDevices(personOf(session))).length === 0
}
