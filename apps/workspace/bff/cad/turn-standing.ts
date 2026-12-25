import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import type { CadDevice } from '@/lib/db/schema/cad'
import { personOf } from './ask'
import { listDevices } from './device-repository'
import { listInstallers } from './installers'
import type { CadSystem } from './setup-wire'
import { deviceView } from './views'

export interface CadComputer {
  /** What the person's own list calls it: what it says on the lid, else its system. */
  label: string
  live: boolean
  /** The question was typed in the CAD program on this computer. */
  asking: boolean
}

export interface CadStanding {
  switchedOn: boolean
  systems: CadSystem[]
  /** Null where others read the conversation: a person's computers are theirs. */
  computers: CadComputer[] | null
}

const SYSTEM_LABELS: Readonly<Record<string, string>> = { windows: 'Windows computer', macos: 'Mac' }

export const labelOf = ({ model, platform }: Pick<CadDevice, 'model' | 'platform'>): string =>
  model?.trim() || SYSTEM_LABELS[platform ?? ''] || 'computer'

export async function cadStandingForTurn(
  session: AuthorizedSession,
  onlyAskerReads: boolean,
  askedFrom: string | null = null,
  now = new Date()
): Promise<CadStanding> {
  if (!isCadConnectorEnabled(session)) return { switchedOn: false, systems: [], computers: null }
  const systems = (await listInstallers()).map(({ system }) => system)
  if (!onlyAskerReads) return { switchedOn: true, systems, computers: null }
  const devices = await listDevices(personOf(session))
  return {
    switchedOn: true,
    systems,
    computers: devices.map((device) => ({ label: labelOf(device), live: deviceView(device, now).live, asking: device.id === askedFrom })),
  }
}
