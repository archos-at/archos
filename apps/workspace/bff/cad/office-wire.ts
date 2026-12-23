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
  newerVersion: string | null
  knownNewest: boolean
  /** The projects of the models last open on it, as far as the reader may open them. */
  projects: { id: string; name: string }[]
  hiddenProjects: number
}

export interface OfficeModelView {
  id: string
  name: string
  project: { id: string; name: string }
  /** When copying was last switched on for it; says nothing while it is paused or off. */
  copyingSince: string
  sharing: 'on' | 'paused' | 'off'
  document: { id: string; name: string } | null
  newest: { at: string; by: string | null } | null
  copies: number
  mayDelete: boolean
}
