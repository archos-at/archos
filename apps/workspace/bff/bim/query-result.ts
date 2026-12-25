import 'server-only'
import type { BimQuery } from './query-schema'
import type { BimHealth } from './validate'
import type { BimComparison } from './compare'
import type { BimQuantityRow, BimRoomSchedule } from './schedule'
import type { BimMissingTotal, BimReadingSummary } from './reading-summary'
import type { BimSubjectReadings } from './reading-types'
import type { BimProfileSuggestion } from './profile'
import type { BimElementListRow, BimGroupedCount, BimPropertyCatalogEntry, findBimElement } from './repository'
import type { BimModelSummary, BimUnits } from './types'

export interface BimQueryResult {
  op: BimQuery['op']
  model: {
    id: string
    filename: string
    schema: string | null
    elementCount: number
  }
  summary: string
  overview?: BimModelSummary
  health?: BimHealth
  caveat?: string | null
  comparison?: BimComparison
  schedule?: BimRoomSchedule
  compliance?: BimSubjectReadings[]
  complianceSummary?: BimReadingSummary
  complianceShoppingList?: BimMissingTotal[]
  takeoff?: BimQuantityRow[]
  profileSuggestions?: BimProfileSuggestion[]
  types?: Array<{ ifcType: string; elements: number }>
  elements?: BimElementListRow[]
  element?: Awaited<ReturnType<typeof findBimElement>>
  properties?: BimPropertyCatalogEntry[]
  propertyScan?: { scanned: number; total: number; complete: boolean }
  groups?: BimGroupedCount[]
  units?: BimUnits
  total?: number
  totalIsLowerBound?: boolean
  truncated?: boolean
}
