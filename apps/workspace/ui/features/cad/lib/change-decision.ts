import {
  CAD_CLOSED_STATES,
  type CadChangeRow,
  type CadChangeView,
  type CadConflict,
} from '@/lib/cad/wire'
import type { Composites } from './composites'
import { sameElement } from './plan-labels'
import type { StoryPlan } from './plan-shapes'

export type ChangeOnCard = CadChangeView

export interface ChangeDecision
  extends Pick<
    CadChangeView,
    'reason' | 'leftOut' | 'leftOutByPerson' | 'revertible' | 'revertedBy' | 'rehearsed'
  > {
  plans: readonly StoryPlan[]
  composites: Composites
  alsoChanged: CadChangeRow[]
  conflicts: CadConflict[]
  /** Elements that could not be read back after the change; null when nobody can name them. */
  unconfirmed: string[] | null
  missing: number
  zones: { planned: number; following: number; updated: number; left: number }
}

function zonesOf({ outcome, outdatedZones }: ChangeOnCard): ChangeDecision['zones'] {
  const left = (outcome?.outdatedZones ?? outdatedZones).length
  const follow = outcome?.zonesFollow === true
  return {
    planned: outdatedZones.length,
    following: follow ? left : 0,
    updated: outcome?.updatedZones?.length ?? 0,
    left: follow ? 0 : left,
  }
}

export function decisionOf(change: ChangeOnCard): ChangeDecision {
  const { outcome, picture, reason, leftOut, leftOutByPerson, revertible, revertedBy, rehearsed } =
    change
  const plans = picture?.plans.length ? picture.plans : picture?.plan ? [picture.plan] : []
  const unconfirmed = elementsIn(outcome?.notConfirmed ?? outcome?.missed)
  const { elements, confirmedElements } = outcome ?? {}
  return {
    reason,
    leftOut,
    leftOutByPerson,
    revertible,
    revertedBy,
    rehearsed,
    plans: plans.filter(({ shapes }) => shapes.length > 0),
    composites: picture?.composites ?? {},
    alsoChanged: outcome?.alsoChanged ?? [],
    conflicts: outcome?.conflicts ?? [],
    unconfirmed,
    missing:
      elements !== undefined && confirmedElements !== undefined
        ? elements - confirmedElements
        : (unconfirmed?.length ?? 0),
    zones: zonesOf(change),
  }
}

function elementsIn(rows: readonly { guid: string | null }[] | undefined): string[] | null {
  if (!rows || rows.some(({ guid }) => guid === null)) return null
  return [...new Set(rows.flatMap(({ guid }) => (guid ? [guid] : [])))]
}

export const replacesFormula = (row: CadChangeRow): boolean =>
  row.beforeStatus
    ? row.beforeStatus === 'calculated' && row.afterStatus === 'own'
    : row.beforeCalculated === true

export type Closed = (typeof CAD_CLOSED_STATES)[number]

export const closedOf = ({ status }: Pick<ChangeOnCard, 'status'>): Closed | null =>
  CAD_CLOSED_STATES.find((closed) => closed === status) ?? null

export const canTakeOut = (row: CadChangeRow): row is CadChangeRow & { guid: string } =>
  row.guid !== null && row.action !== 'create'

export const keptRows = (
  rows: readonly CadChangeRow[],
  without: ReadonlySet<string>
): CadChangeRow[] => rows.filter((row) => !canTakeOut(row) || !without.has(row.guid))

export type Ticked = 'all' | 'some' | 'none'

export function tickedOf(rows: readonly CadChangeRow[], without: ReadonlySet<string>): Ticked {
  const guids = rows.filter(canTakeOut).map((row) => row.guid)
  const out = guids.filter((guid) => without.has(guid)).length
  return out === 0 ? 'all' : out === guids.length ? 'none' : 'some'
}

/** Elements of the proposal that look unlike the others. They are part of it like any other. */
export function unlikeOthers(change: ChangeOnCard): string[] {
  const odd = new Set(
    decisionOf(change).plans.flatMap(({ shapes }) =>
      shapes.flatMap(({ guid, role }) => (guid && role === 'odd' ? [sameElement(guid)] : []))
    )
  )
  const guids = new Set(change.changes.filter(canTakeOut).map((row) => row.guid))
  const unlike = [...guids].filter((guid) => odd.has(sameElement(guid)))
  return unlike.length === guids.size ? [] : unlike
}

const HOSTS: ReadonlySet<string | null> = new Set(['Wall', 'CurtainWall', 'Slab', 'Roof', 'Shell'])
const OPENINGS: ReadonlySet<string | null> = new Set(['Window', 'Door', 'Opening', 'Skylight'])
const NOTES: ReadonlySet<string | null> = new Set(['Label', 'Dimension'])

export interface AlsoChanged {
  /** Openings in a changed wall, slab or roof, and notes at an element: they go where it goes. */
  followed: CadChangeRow[]
  unexpected: CadChangeRow[]
}

export function alsoChangedOf(change: ChangeOnCard): AlsoChanged {
  const hosted = change.changes.some(({ type }) => HOSTS.has(type))
  const follows = ({ type, action }: CadChangeRow): boolean =>
    (action === 'modify' || action === 'set') && (NOTES.has(type) || (hosted && OPENINGS.has(type)))
  const { alsoChanged } = decisionOf(change)
  return {
    followed: alsoChanged.filter(follows),
    unexpected: alsoChanged.filter((row) => !follows(row)),
  }
}
