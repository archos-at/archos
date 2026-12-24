import { CAD_PAGE_PATH, OWN_COMPUTERS_PATH } from './landing'

export const OFFICE_CAD_PATH = '/app/organization/cad'
export const ROLLOUT_ANCHOR = 'cad-rollout'
export const COMPUTERS_ANCHOR = 'office-computers'
export const COPIES_ANCHOR = 'office-copies'
export const OWN_COPYING_ANCHOR = 'cad-copying'

export const CAD_PLACES = {
  doorway: { path: CAD_PAGE_PATH, title: 'places.doorway' },
  ownComputers: { path: OWN_COMPUTERS_PATH, title: 'places.ownComputers' },
  ownCopying: { path: `${OWN_COMPUTERS_PATH.split('#')[0]}#${OWN_COPYING_ANCHOR}`, title: 'places.ownCopying' },
  officeRollout: { path: `${OFFICE_CAD_PATH}#${ROLLOUT_ANCHOR}`, title: 'places.officeRollout' },
  officeComputers: { path: `${OFFICE_CAD_PATH}#${COMPUTERS_ANCHOR}`, title: 'places.officeComputers' },
  officeCopies: { path: `${OFFICE_CAD_PATH}#${COPIES_ANCHOR}`, title: 'places.officeCopies' },
} as const

export type CadPlace = keyof typeof CAD_PLACES

export const menuCadPlace = (): CadPlace => (typeof window !== 'undefined' && 'CadHost' in window ? 'ownComputers' : 'doorway')
