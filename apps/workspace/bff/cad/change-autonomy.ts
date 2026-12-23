import 'server-only'
import type { OperationInput } from '@/lib/agent-api/dispatch'
import { cannotTell, nothingChanged, resultOf, type MeasuredResult, type StandsAlone, type Weighed } from '@/lib/autonomy/stands-alone'
import type { AskReason, Difference } from '@/lib/autonomy/wire'
import { replacesFormula, sortAlsoChanged } from './change-effects'
import { elementsIn } from './change-selection'
import { getChange } from './change-service'
import type { CadChangeRow, CadChangeView } from './wire'

const commonType = (rows: readonly CadChangeRow[]): string | null => {
  const types = new Set(rows.map(({ type }) => type))
  return types.size === 1 ? ([...types][0] ?? null) : null
}

/** Stricter than what the card warns of: a formula nobody says is kept counts as lost. */
const mayLoseFormula = (row: CadChangeRow): boolean => replacesFormula(row) || (row.beforeStatus === 'calculated' && row.afterStatus !== 'calculated')

const REASON_NAMES = 3

type Previewed = Pick<CadChangeView, 'status' | 'changes' | 'rehearsed' | 'unrehearsed' | 'takeBack' | 'outcome'>

/** Every fact comes from the CAD program's own rehearsal; what it did not state counts against running. */
export function weighChange({ status, changes, rehearsed, unrehearsed, takeBack, outcome }: Previewed): Weighed {
  const deleted = changes.filter(({ action }) => action === 'delete')
  const formulas = changes.filter(mayLoseFormula)
  const staying = changes.filter(({ kept }) => kept)
  const asks: AskReason[] = []
  if (status !== 'previewed' || outcome?.error || changes.length === 0) asks.push({ code: 'outdated' })
  if (deleted.length > 0) asks.push({ code: 'deletes_elements', count: elementsIn(deleted), type: commonType(deleted) })
  if (!rehearsed || unrehearsed.length > 0) asks.push({ code: 'not_rehearsed' })
  if (formulas.length > 0) asks.push({ code: 'overwrites_formulas', count: formulas.length })
  if (staying.length > 0) asks.push({ code: 'stays_in_project', names: staying.flatMap(({ elementId }) => elementId ?? []).slice(0, REASON_NAMES) })
  if (takeBack !== 'whole') asks.push({ code: 'no_way_back' })
  return {
    asks,
    facts: {
      elements: elementsIn(changes),
      rehearsed,
      unrehearsed: unrehearsed.length,
      takeBack,
      deleted: deleted.length,
      formulas: formulas.length,
      staysInProject: staying.length,
    },
  }
}

export function measureChange({ status, changes, outcome, revertible }: Pick<CadChangeView, 'status' | 'changes' | 'outcome' | 'revertible'>): MeasuredResult {
  if (status === 'applying' || status === 'unknown') return cannotTell
  if (status !== 'applied') return nothingChanged
  const { verified, unverified = 0, missed = [], notConfirmed = [], alsoChanged = [] } = outcome ?? {}
  if (verified === undefined) return cannotTell
  const { unexpected } = sortAlsoChanged(changes, alsoChanged)
  const unread = Math.max(unverified, missed.length, notConfirmed.length)
  const differs: Difference[] = []
  if (unread > 0) differs.push({ code: 'not_confirmed', count: unread })
  if (unexpected.length > 0) differs.push({ code: 'touched_more', count: elementsIn(unexpected), type: commonType(unexpected) })
  if (!revertible) differs.push({ code: 'no_way_back' })
  return resultOf(differs)
}

const SETTLES_WITHIN_MS = 60_000
const LOOK_AGAIN_MS = 1_000

const named = ({ params }: OperationInput) => ({ id: params?.id ?? '', changeId: params?.changeId ?? '' })

export const changeStandsAlone: StandsAlone = {
  weigh: async (session, input) => {
    const params = named(input)
    return { ...weighChange(await getChange(session, params.id, params.changeId)), wayBack: () => ({ operation: 'cad-change-revert', input: { params } }) }
  },
  measure: async (session, input) => {
    const { id, changeId } = named(input)
    const until = Date.now() + SETTLES_WITHIN_MS
    let change = await getChange(session, id, changeId)
    while (change.status === 'applying' && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS))
      change = await getChange(session, id, changeId)
    }
    return measureChange(change)
  },
}
