import type { CadChangeOutcome, CadChangeRow, CadChangeView } from '@/lib/cad/wire'
import type { Composites } from './composites'
import { sameElement } from './plan-labels'
import type { StoryPlan } from './plan-shapes'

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
}

type OutcomeField = 'alsoChanged' | 'conflicts' | 'unconfirmed'

/** A change as the card reads it: what a server does not say yet counts as absent. */
export type ChangeOnCard = Omit<CadChangeView, 'outcome'> &
  Partial<Omit<ChangeDecision, OutcomeField>> & {
    outcome: (CadChangeOutcome & Partial<Pick<ChangeDecision, OutcomeField>>) | null
  }

export const decisionOf = (change: ChangeOnCard): ChangeDecision => ({
  reason: change.reason ?? null,
  leftOut: change.leftOut ?? [],
  leftOutByPerson: change.leftOutByPerson ?? [],
  revertible: change.revertible ?? false,
  revertedBy: change.revertedBy ?? null,
  supersededBy: change.supersededBy ?? null,
  plan: change.plan && change.plan.shapes.length > 0 ? change.plan : null,
  plans: (change.plans ?? (change.plan ? [change.plan] : [])).filter(
    ({ shapes }) => shapes.length > 0
  ),
  dismissed: change.dismissed ?? false,
  composites: change.composites ?? {},
  alsoChanged: change.outcome?.alsoChanged ?? [],
  conflicts: change.outcome?.conflicts ?? [],
  unconfirmed: change.outcome?.unconfirmed ?? null,
})

export type Closed = 'superseded' | 'dismissed' | 'withdrawn'

const CLOSED: readonly string[] = ['superseded', 'dismissed', 'withdrawn'] satisfies Closed[]

export function closedOf(change: ChangeOnCard): Closed | null {
  const status: string = change.status
  if (CLOSED.includes(status)) return status as Closed
  if (status !== 'previewed') return null
  const { supersededBy, dismissed } = decisionOf(change)
  return supersededBy !== null ? 'superseded' : dismissed ? 'dismissed' : null
}

/** An element that does not exist yet has nothing to be taken out by. */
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
