import type { CadChangeOutcome, CadChangeRow, CadChangeView } from '@/lib/cad/wire'
import type { Composites } from './composites'
import { sameElement } from './plan-labels'
import type { StoryPlan } from './plan-shapes'

/** What newer connectors say about a row beside its values. */
export type RowOnCard = CadChangeRow & {
  beforeCalculated?: boolean
  beforeStatus?: 'own' | 'default' | 'calculated'
  afterStatus?: 'own' | 'default' | 'calculated'
}

export interface LeftOut {
  guid?: string
  what: string
  why: string
}

export interface Conflict {
  guid: string | null
  type: string | null
  elementId: string | null
  field: string | null
  seen: unknown
  now: unknown
}

export interface ChangeDecision {
  reason: string | null
  leftOut: LeftOut[]
  leftOutByPerson: string[]
  revertible: boolean
  revertedBy: string | null
  supersededBy: string | null
  plan: StoryPlan | null
  plans: readonly StoryPlan[]
  dismissed: boolean
  composites: Composites
  alsoChanged: CadChangeRow[]
  conflicts: Conflict[]
  /** Elements that could not be read back after the change. */
  unconfirmed: string[] | null
  rehearsed: boolean
  outdatedZones: number
}

type OutcomeField = 'alsoChanged' | 'conflicts' | 'unconfirmed'

interface Reached {
  missed?: readonly { guid: string | null }[]
  notConfirmed?: readonly { guid: string | null }[]
  outdatedZones?: readonly unknown[]
}

/** A change as the card reads it: what a server does not say yet counts as absent. */
export type ChangeOnCard = Omit<CadChangeView, 'outcome'> &
  Partial<Omit<ChangeDecision, OutcomeField | 'outdatedZones'>> & {
    picture?: { plan: StoryPlan | null; composites: Composites } | null
    outdatedZones?: readonly unknown[]
    outcome: (CadChangeOutcome & Partial<Pick<ChangeDecision, OutcomeField>> & Reached) | null
  }

export function decisionOf(change: ChangeOnCard): ChangeDecision {
  const { outcome, picture } = change
  const plan = change.plan ?? picture?.plan ?? null
  return {
    reason: change.reason ?? null,
    leftOut: change.leftOut ?? [],
    leftOutByPerson: change.leftOutByPerson ?? [],
    revertible: change.revertible ?? false,
    revertedBy: change.revertedBy ?? null,
    supersededBy: change.supersededBy ?? null,
    plans: (change.plans ?? (plan ? [plan] : [])).filter(({ shapes }) => shapes.length > 0),
    plan,
    dismissed: change.dismissed ?? false,
    composites: change.composites ?? picture?.composites ?? {},
    alsoChanged: outcome?.alsoChanged ?? [],
    conflicts: outcome?.conflicts ?? [],
    unconfirmed: outcome?.unconfirmed ?? elementsIn(outcome?.notConfirmed ?? outcome?.missed),
    rehearsed: change.rehearsed ?? true,
    outdatedZones: (outcome?.outdatedZones ?? change.outdatedZones ?? []).length,
  }
}

function elementsIn(rows: readonly { guid: string | null }[] | undefined): string[] | null {
  if (!rows || rows.some(({ guid }) => guid === null)) return null
  return [...new Set(rows.flatMap(({ guid }) => (guid ? [guid] : [])))]
}

export const replacesFormula = (row: RowOnCard): boolean =>
  row.beforeStatus
    ? row.beforeStatus === 'calculated' && row.afterStatus === 'own'
    : row.beforeCalculated === true

export type Closed = 'superseded' | 'dismissed' | 'withdrawn'

const CLOSED: readonly string[] = ['superseded', 'dismissed', 'withdrawn'] satisfies Closed[]

export function closedOf(change: ChangeOnCard): Closed | null {
  const status: string = change.status
  if (CLOSED.includes(status)) return status as Closed
  if (status !== 'previewed') return null
  const { supersededBy, dismissed } = decisionOf(change)
  return supersededBy !== null ? 'superseded' : dismissed ? 'dismissed' : null
}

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

export function staysAtFirst(change: ChangeOnCard): string[] {
  const odd = new Set(
    decisionOf(change).plans.flatMap(({ shapes }) => shapes).flatMap(({ guid, role }) =>
      guid && role === 'odd' ? [sameElement(guid)] : []
    )
  )
  const guids = change.changes.filter(canTakeOut).map((row) => row.guid)
  const stays = [...new Set(guids.filter((guid) => odd.has(sameElement(guid))))]
  return stays.length === new Set(guids).size ? [] : stays
}
