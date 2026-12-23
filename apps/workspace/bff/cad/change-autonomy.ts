import 'server-only'
import type { OperationInput } from '@/lib/agent-api/dispatch'
import { cannotTell, nothingChanged, resultOf, type MeasuredResult, type StandsAlone, type Weighed } from '@/lib/autonomy/stands-alone'
import type { AskReason, Difference } from '@/lib/autonomy/wire'
import { sortAlsoChanged } from './change-effects'
import { elementsIn } from './change-selection'
import { getChange } from './change-service'
import type { CadChangeRow, CadChangeView } from './wire'

const commonType = (rows: readonly CadChangeRow[]): string | null => {
  const types = new Set(rows.map(({ type }) => type))
  return types.size === 1 ? ([...types][0] ?? null) : null
}

/** Stricter than what the card warns of: a formula nobody says is kept counts as lost. */
const mayLoseFormula = ({ beforeStatus, afterStatus }: CadChangeRow): boolean => beforeStatus === 'calculated' && afterStatus !== 'calculated'

type Previewed = Pick<CadChangeView, 'status' | 'changes' | 'rehearsed' | 'unrehearsed' | 'takeBack' | 'outcome'>

/** Every fact comes from the CAD program's own rehearsal; what it did not state counts against running. */
export function weighChange({ status, changes, rehearsed, unrehearsed, takeBack, outcome }: Previewed): Weighed {
  const deleted = changes.filter(({ action }) => action === 'delete')
  const formulas = changes.filter(mayLoseFormula)
  const asks: AskReason[] = []
  if (status !== 'previewed' || outcome?.error || changes.length === 0) asks.push({ code: 'outdated' })
  if (deleted.length > 0) asks.push({ code: 'deletes_elements', count: elementsIn(deleted), type: commonType(deleted) })
  if (!rehearsed || unrehearsed.length > 0) asks.push({ code: 'not_rehearsed' })
  if (formulas.length > 0) asks.push({ code: 'overwrites_formulas', count: formulas.length })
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
    },
  }
}

const isUnderway = ({ status, outcome }: Pick<CadChangeView, 'status' | 'outcome'>): boolean => status === 'applying' || outcome?.zonesFollow === true

export function measureChange(change: Pick<CadChangeView, 'status' | 'changes' | 'outcome' | 'takeBack'>): MeasuredResult {
  const { status, changes, outcome, takeBack } = change
  if (isUnderway(change) || status === 'unknown') return cannotTell
  if (status !== 'applied') return nothingChanged
  const { verified, unverified = 0, missed = [], notConfirmed = [], alsoChanged = [], outdatedZones = [] } = outcome ?? {}
  if (verified === undefined) return cannotTell
  const { unexpected, moreOfTheChangedElements: own } = sortAlsoChanged(changes, alsoChanged)
  const unread = Math.max(unverified, missed.length, notConfirmed.length)
  const differs: Difference[] = []
  if (unread > 0) differs.push({ code: 'not_confirmed', count: unread })
  if (unexpected.length > 0) differs.push({ code: 'touched_more', count: elementsIn(unexpected), type: commonType(unexpected) })
  if (own.length > 0) differs.push({ code: 'more_on_same_elements', fields: [...new Set(own.flatMap(({ field }) => field ?? []))] })
  if (outdatedZones.length > 0) differs.push({ code: 'rooms_outdated', count: outdatedZones.length })
  if (takeBack !== 'whole') differs.push({ code: 'no_way_back' })
  return resultOf(differs)
}

const SETTLES_WITHIN_MS = 75_000
const LOOK_AGAIN_MS = 500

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
    while (isUnderway(change) && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS))
      change = await getChange(session, id, changeId)
    }
    return measureChange(change)
  },
}
