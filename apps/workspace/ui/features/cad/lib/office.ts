import { CAD_PAGE_PATH, OWN_COMPUTERS_PATH } from '@/components/shell/landing'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'

/** The office the page is signed in to, and what the person may do there. */
export interface CadOffice {
  name: string | null
  organizations: readonly SwitchableOrganization[]
  canCreateProjects: boolean
  managesOffice: boolean
}

export const NO_OFFICE: CadOffice = { name: null, organizations: [], canCreateProjects: false, managesOffice: false }

export const DOORWAY_PATH = CAD_PAGE_PATH
/** The same page with the file in front, for a person who is connected already. */
export const INSTALLATION_PATH = `${DOORWAY_PATH}?install=1`
export const DEVICES_PATH = OWN_COMPUTERS_PATH
export const modelAnchorOf = (projectKey: string): string => `cad-model-${projectKey}`
export const copyingOfModelPath = (projectKey: string): string => `${DEVICES_PATH.split('#')[0]}#${modelAnchorOf(projectKey)}`
export const modelFileHref = (projectId: string, documentId: string): string =>
  `/app/projects/${encodeURIComponent(projectId)}/files?doc=${encodeURIComponent(documentId)}`
export const OFFICE_CAD_PATH = '/app/organization/cad'
export const MODELS_PATH = '/app/organization/models'
export const ROLLOUT_ANCHOR = 'cad-rollout'
export const ROLLOUT_PATH = `${OFFICE_CAD_PATH}#${ROLLOUT_ANCHOR}`
export const COMPUTERS_ANCHOR = 'office-computers'
export const OFFICE_COMPUTERS_PATH = `${OFFICE_CAD_PATH}#${COMPUTERS_ANCHOR}`
export const COPIES_ANCHOR = 'office-copies'
export const OFFICE_COPIES_PATH = `${OFFICE_CAD_PATH}#${COPIES_ANCHOR}`
export const PEOPLE_PATH = '/app/organization/access'
/** Where a person ends their own sign-ins in browsers. */
export const SESSIONS_PATH = '/app/profile#sessions'
