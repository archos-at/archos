import type { SwitchableOrganization } from '@/lib/organizations/switchable'

/** The office the page is signed in to, and what the person may do there. */
export interface CadOffice {
  name: string | null
  organizations: readonly SwitchableOrganization[]
  canCreateProjects: boolean
}

export const NO_OFFICE: CadOffice = { name: null, organizations: [], canCreateProjects: false }

export const DOORWAY_PATH = '/app/cad'
/** Where a person finds how the program and the workspace are connected. */
export const INSTALLATION_HASH = '#cad-connection'
export const INSTALLATION_PATH = `/app/profile${INSTALLATION_HASH}`
