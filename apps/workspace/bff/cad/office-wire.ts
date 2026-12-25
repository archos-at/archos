import type { ModelCopyStanding } from './states/state-wire'
import type { CadMachineUpdates, CadUpdateOutcome, CadUpdatePart } from './update-wire'

export interface OfficePerson {
  id: string
  name: string
}

export interface OfficeComputers {
  computers: OfficeComputerView[]
  notConnected: OfficePerson[]
}

export type CadNewerArrives = { by: 'itself' | 'office' | 'installer' | 'off' } | { by: 'later'; from: string }

export interface OfficeComputerView {
  id: string
  person: { id: string; name: string | null }
  /** Whether it is the reader's own. */
  mine: boolean
  model: string | null
  platform: string | null
  name: string | null
  connectedAt: string
  lastSeenAt: string | null
  live: boolean
  version: string | null
  cadVersions: string[]
  newerVersion: string | null
  newerArrives: CadNewerArrives | null
  triesFirst: boolean
  knownNewest: boolean
  previewAfter: string | null
  updatesBy: CadMachineUpdates | null
  updatesItself: boolean
  update: OfficeComputerUpdate | null
  /** The projects of the models last open on it, as far as the reader may open them. */
  projects: { id: string; name: string }[]
  hiddenProjects: number
}

export interface OfficeComputerUpdate {
  version: string
  part: CadUpdatePart
  outcome: CadUpdateOutcome
  reason: string | null
  at: string
}

export interface OfficeModelView {
  id: string
  name: string
  project: { id: string; name: string }
  /** When the file the copies are versions of came into the project; null without one. */
  firstCopyAt: string | null
  document: { id: string; name: string } | null
  standing: ModelCopyStanding
  copies: number
  mayDelete: boolean
}
