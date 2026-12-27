import type { BimElement } from './types'

export interface BimReadingFacts {
  storeys?: Array<{ name: string; elevation: number | null }>
  lengthScale?: number | null
}

/** What the model says about one element: a value to compare, the property that would have to be there, or both where the value is only a bound. */
export type Reading =
  | { reading: string; value: string; order: number; missing?: string }
  | { reading: string; order?: undefined; missing: string }

export interface BimSubject {
  id: string
  titleDe: string
  ifcTypes: string[]
  scope?: (element: BimElement) => boolean
  read: (element: BimElement, facts: BimReadingFacts) => Reading
}

export interface BimReadElement {
  globalId: string
  name: string | null
  storeyName: string | null
}

export interface BimReadingGroup {
  reading: string
  /** The figure alone, as a list or a label shows it. */
  value: string
  total: number
  elements: BimReadElement[]
}

export interface BimUnreadElement extends BimReadElement {
  reading: string
}

export interface BimMissingProperty {
  path: string
  elements: number
}

/** One subject over the whole model: the values it publishes, smallest first, and what it leaves out. Never whether they suffice. */
export interface BimSubjectReadings {
  ruleId: string
  titleDe: string
  read: number
  unread: number
  readings: BimReadingGroup[]
  unknowns: BimUnreadElement[]
  truncated: boolean
  missing: BimMissingProperty[]
}
