import { Laptop, PackageMinus, type LucideIcon } from 'lucide-react'
import { CAD_PAGE_PATH, OWN_COMPUTERS_PATH } from './landing'

export const OFFICE_CAD_PATH = '/app/organization/cad'
export const ROLLOUT_ANCHOR = 'cad-rollout'
export const COMPUTERS_ANCHOR = 'office-computers'
export const COPIES_ANCHOR = 'office-copies'
export const OFFICE_UPDATES_ANCHOR = 'office-updates'
export const OWN_COPYING_ANCHOR = 'cad-copying'
export const OWN_INSTALLATION_ANCHOR = 'cad-installation'

export const CAD_PLACES = {
  doorway: { path: CAD_PAGE_PATH, title: 'places.doorway' },
  ownComputers: { path: OWN_COMPUTERS_PATH, title: 'places.ownComputers' },
  ownCopying: { path: `${OWN_COMPUTERS_PATH.split('#')[0]}#${OWN_COPYING_ANCHOR}`, title: 'places.ownCopying' },
  ownInstallation: { path: `${OWN_COMPUTERS_PATH.split('#')[0]}#${OWN_INSTALLATION_ANCHOR}`, title: 'places.ownInstallation' },
  officeRollout: { path: `${OFFICE_CAD_PATH}#${ROLLOUT_ANCHOR}`, title: 'places.officeRollout' },
  officeComputers: { path: `${OFFICE_CAD_PATH}#${COMPUTERS_ANCHOR}`, title: 'places.officeComputers' },
  officeCopies: { path: `${OFFICE_CAD_PATH}#${COPIES_ANCHOR}`, title: 'places.officeCopies' },
  officeUpdates: { path: `${OFFICE_CAD_PATH}#${OFFICE_UPDATES_ANCHOR}`, title: 'places.officeUpdates' },
} as const

export type CadPlace = keyof typeof CAD_PLACES

const insideTheProgram = (): boolean => typeof window !== 'undefined' && 'CadHost' in window

type MenuCadPlace = Extract<CadPlace, 'doorway' | 'ownComputers' | 'ownInstallation'>

export const MENU_ENTRY_OF: Readonly<Record<MenuCadPlace, { icon: LucideIcon; attr: string }>> = {
  doorway: { icon: Laptop, attr: 'user-menu-cad' },
  ownComputers: { icon: Laptop, attr: 'user-menu-cad' },
  ownInstallation: { icon: PackageMinus, attr: 'user-menu-cad-installation' },
}

export const menuCadPlace = (): MenuCadPlace => (insideTheProgram() ? 'ownComputers' : 'doorway')

/** Where the menus lead: inside the program also to what it installed and how that goes away again. */
export const menuCadPlaces = (): readonly MenuCadPlace[] => (insideTheProgram() ? ['ownComputers', 'ownInstallation'] : ['doorway'])
