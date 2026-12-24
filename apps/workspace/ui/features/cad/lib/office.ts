import { CAD_PLACES } from '@/components/shell/cad-places'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'

/** The office the page is signed in to, and what the person may do there. */
export interface CadOffice {
  name: string | null
  organizations: readonly SwitchableOrganization[]
  canCreateProjects: boolean
  managesOffice: boolean
}

export const NO_OFFICE: CadOffice = { name: null, organizations: [], canCreateProjects: false, managesOffice: false }

export const DOORWAY_PATH = CAD_PLACES.doorway.path
/** The same page with the file in front, for a person who is connected already. */
export const INSTALLATION_PATH = `${DOORWAY_PATH}?install=1`
export const DEVICES_PATH = CAD_PLACES.ownComputers.path
export const modelAnchorOf = (projectKey: string): string => `cad-model-${projectKey}`
export const copyingOfModelPath = (projectKey: string): string => `${DEVICES_PATH.split('#')[0]}#${modelAnchorOf(projectKey)}`
export const modelFileHref = (projectId: string, documentId: string): string =>
  `/app/projects/${encodeURIComponent(projectId)}/files?doc=${encodeURIComponent(documentId)}`
export const MODELS_PATH = '/app/organization/models'
export { COMPUTERS_ANCHOR, COPIES_ANCHOR, ROLLOUT_ANCHOR } from '@/components/shell/cad-places'
export const ROLLOUT_PATH = CAD_PLACES.officeRollout.path
export const OFFICE_COMPUTERS_PATH = CAD_PLACES.officeComputers.path
export const OFFICE_COPIES_PATH = CAD_PLACES.officeCopies.path
export const PEOPLE_PATH = '/app/organization/access'
/** Where a person ends their own sign-ins in browsers. */
export const SESSIONS_PATH = '/app/profile#sessions'
