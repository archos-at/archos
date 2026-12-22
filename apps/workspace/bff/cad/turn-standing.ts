import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { personOf } from './ask'
import { listDevices } from './device-repository'
import { listInstallers } from './installers'
import type { CadSystem } from './setup-wire'
import { deviceView } from './views'

export interface CadStanding {
  switchedOn: boolean
  systems: CadSystem[]
  /** Null where others read the conversation: a person's computers are theirs. */
  computers: { name: string | null; live: boolean }[] | null
}

export async function cadStandingForTurn(session: AuthorizedSession, onlyAskerReads: boolean, now = new Date()): Promise<CadStanding> {
  if (!isCadConnectorEnabled(session)) return { switchedOn: false, systems: [], computers: null }
  const systems = listInstallers().map(({ system }) => system)
  if (!onlyAskerReads) return { switchedOn: true, systems, computers: null }
  const devices = (await listDevices(personOf(session))).map((device) => deviceView(device, now))
  return { switchedOn: true, systems, computers: devices.map(({ name, live }) => ({ name, live })) }
}
