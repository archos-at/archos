import a from '../data/houses/a.json'
import aChecked from '../data/houses/a-checked.json'
import aFirstCheck from '../data/houses/a-first-check.json'
import aOffice from '../data/houses/a-office.json'
import b from '../data/houses/b.json'
import bChecked from '../data/houses/b-checked.json'
import bFirstCheck from '../data/houses/b-first-check.json'
import bOffice from '../data/houses/b-office.json'
import bSecond from '../data/houses/b-second.json'
import bSecondOffice from '../data/houses/b-second-office.json'
import c from '../data/houses/c.json'
import cChecked from '../data/houses/c-checked.json'
import cFirstCheck from '../data/houses/c-first-check.json'
import cOffice from '../data/houses/c-office.json'
import cSecond from '../data/houses/c-second.json'
import cSecondOffice from '../data/houses/c-second-office.json'
import type { Elements } from './house-differences'
import type { Storey } from './plan-sheet'

export interface House {
  findings: number
  storeys: Storey[]
  elements: Elements
}

const built = (...houses: unknown[]): House[] => houses as House[]

export const firstOrder = {
  order: built(a, b, c),
  knowledge: built(aOffice, bOffice, cOffice),
  firstCheck: built(aFirstCheck, bFirstCheck, cFirstCheck),
  checked: built(aChecked, bChecked, cChecked),
}
export const secondOrder = { order: built(bSecond, cSecond), knowledge: built(bSecondOffice, cSecondOffice) }

export const STEPS = ['order', 'knowledge', 'firstCheck', 'checked'] as const
export const DRAWN_STEPS = ['order', 'knowledge', 'checked'] as const
