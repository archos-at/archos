import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { draftLinkPath } from './draft-links'
import type { FailedSteps } from './failed-steps'
import { lookStepPlace, type LookStepGroup, type LookStepPlace } from './look-steps'
import { asItTurnedOut } from './open-model-words'
import type { RetrievalRound } from './retrieval-rounds'
import type { WorkFold } from './work-sentence'
import { isConnectorStep, mayWrite, operationWording, outcomeUnclear, pageOfStep } from './workspace-operations'

export const MAX_ROWS = 5
export const KEPT_ROWS = 3
export const FOLD_FROM = 3

export interface WorkRow {
  id: string
  action: StoredAction
  running: boolean
  recovered?: true
  callIds: string[]
  fold?: WorkFold
  looks: LookStepPlace[]
}

export interface WorkRound {
  round: number
  rows: WorkRow[]
  more: WorkRow[]
  strayLooks: StoredThinkingStep[]
  running: boolean
}

const startOf = (step: StoredThinkingStep): number => {
  const ms = Date.parse(step.timestamp)
  return Number.isFinite(ms) ? ms : 0
}

const isRunning = (step: StoredThinkingStep, action: StoredAction): boolean =>
  !step.isComplete && action.status === 'running'

export const isInterrupted = (row: WorkRow): boolean => !row.running && row.action.status === 'running'

const isLookOf = (action: StoredAction, place: LookStepPlace): boolean => {
  if (action.documentId && place.place.document.id)
    return action.documentId === place.place.document.id
  return Boolean(action.target) && action.target === place.place.document.name
}

export const prefetchRounds = (steps: readonly StoredThinkingStep[]): Set<number> =>
  new Set(
    steps.flatMap((step) =>
      step.kind === 'retrieval' && step.round !== undefined && step.detail?.prefetch === true
        ? [step.round]
        : []
    )
  )

const severity = (row: WorkRow): number => {
  if (row.running) return 2
  if (row.recovered) return 3
  if (row.action.status === 'error') return 0
  return row.action.status === 'empty' || row.action.incomplete || isInterrupted(row) ? 1 : 3
}

const cameBackEmpty = (row: WorkRow): boolean =>
  !row.recovered &&
  (row.action.status === 'error' || row.action.status === 'empty' || isInterrupted(row))

export const plainlyFailed = (row: WorkRow): boolean =>
  row.action.status === 'error' && !row.recovered && !outcomeUnclear(row.action)

const sum = (values: Array<number | undefined>): number | undefined =>
  values.some((value) => value !== undefined)
    ? values.reduce<number>((a, b) => a + (b ?? 0), 0)
    : undefined

const opensFolder = (action: WorkRow['action']): boolean =>
  action.verb === 'list' && Boolean(action.mount) && !action.query

const looksAtDraft = (action: WorkRow['action']): boolean =>
  action.verb === 'look' && Boolean(action.target && draftLinkPath(action.target))

const foldKey = (row: WorkRow): string | null =>
  row.running ||
  row.action.status !== 'ok' ||
  row.action.incomplete ||
  row.looks.length > 0 ||
  Boolean(row.action.measure) ||
  opensFolder(row.action) ||
  looksAtDraft(row.action)
    ? null
    : `${row.action.verb}:${row.action.proposed ? 'proposed' : ''}:${row.action.mode ?? ''}:${row.action.mount && row.action.query ? 'pattern' : ''}:${operationWording(row.action)?.phrase ?? ''}:${row.action.connectorId ?? ''}:${row.action.connectorTool ?? ''}:${pageOfStep(row.action) ?? ''}`

export function foldRows(rows: readonly WorkRow[]): WorkRow[] {
  const groups = new Map<string, WorkRow[]>()
  for (const row of rows) {
    const key = foldKey(row)
    if (key) groups.set(key, [...(groups.get(key) ?? []), row])
  }
  const out: WorkRow[] = []
  for (const row of rows) {
    const key = foldKey(row)
    const group = key ? groups.get(key) : undefined
    if (!group || group.length < FOLD_FROM) {
      out.push(row)
      continue
    }
    if (group[0] !== row) continue
    const counts = {
      hits: sum(group.map((member) => member.action.counts?.hits)),
      files: sum(group.map((member) => member.action.counts?.files)),
      folders: sum(group.map((member) => member.action.counts?.folders)),
    }
    out.push({
      ...row,
      callIds: group.flatMap((member) => member.callIds),
      fold: {
        count: group.length,
        counts: Object.fromEntries(
          Object.entries(counts).filter(([, value]) => value !== undefined)
        ),
      },
    })
  }
  return out
}

export function limitRows(rows: readonly WorkRow[]): { rows: WorkRow[]; more: WorkRow[] } {
  if (rows.length <= MAX_ROWS) return { rows: [...rows], more: [] }
  const ranked = rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => severity(a.row) - severity(b.row) || a.index - b.index)
  return {
    rows: ranked.slice(0, KEPT_ROWS).map(({ row }) => row),
    more: ranked.slice(KEPT_ROWS).map(({ row }) => row),
  }
}

export function workRounds(steps: readonly StoredThinkingStep[], live = false): WorkRound[] {
  const prefetch = prefetchRounds(steps)
  const undrawn = undrawnCalls(steps, live)
  const recovered = recoveredFailures(steps)
  const byRound = new Map<
    number,
    { rows: Array<{ row: WorkRow; start: number }>; looks: StoredThinkingStep[] }
  >()
  const slot = (round: number) => {
    const known = byRound.get(round)
    if (known) return known
    const created = { rows: [], looks: [] }
    byRound.set(round, created)
    return created
  }
  let pending: StoredThinkingStep[] = []
  const place = (round: number, step: StoredThinkingStep) => {
    if (step.kind === 'look') {
      slot(round).looks.push(step)
      return
    }
    if (!step.action || undrawn.has(step.id)) return
    const correcting = live && isMisfit(step.action)
    slot(round).rows.push({
      start: startOf(step),
      row: {
        id: step.id,
        action: correcting ? { ...step.action, status: 'running', failure: undefined } : asItTurnedOut(step.action),
        running: correcting || isRunning(step, step.action),
        ...(recovered.has(step.id) ? { recovered: true } : {}),
        callIds: step.callId ? [step.callId] : [],
        looks: [],
      },
    })
  }
  let current = 0
  let latest = 0
  for (const step of steps) {
    if (step.scope === 'deep') continue
    if (step.round !== undefined) latest = Math.max(latest, step.round)
    const call = (step.kind === 'action' && step.action) || step.kind === 'look'
    if (!call) continue
    if (step.round !== undefined) {
      current = step.round
      if (prefetch.has(current)) continue
      for (const waiting of pending) place(current, waiting)
      pending = []
      place(current, step)
      continue
    }
    if (prefetch.has(current)) pending.push(step)
    else place(current, step)
  }
  const own = prefetch.has(latest) ? latest + 1 : latest
  for (const waiting of pending) place(own, waiting)

  const rounds: WorkRound[] = []
  for (const round of [...byRound.keys()].sort((a, b) => a - b)) {
    const { rows: drafts, looks } = byRound.get(round)!
    if (drafts.length === 0) continue
    const places = looks.flatMap((step) => lookStepPlace(step) ?? [])
    const used = new Set<string>()
    const rows = [...drafts]
      .sort((a, b) => a.start - b.start)
      .map(({ row }) => {
        if (row.action.verb !== 'look') return row
        const mine = places.filter((place) => !used.has(place.id) && isLookOf(row.action, place))
        for (const place of mine) used.add(place.id)
        return { ...row, looks: mine }
      })
    const limited = limitRows(foldRows(rows))
    rounds.push({
      round,
      ...limited,
      strayLooks: looks.filter((step) => !used.has(step.id)),
      running: rows.some((row) => row.running),
    })
  }
  return rounds
}

export function lookGroupRow(group: LookStepGroup): WorkRow {
  const [first] = group.looks
  const { document } = group
  return {
    id: group.key,
    action: {
      verb: 'look',
      status: 'ok',
      target: document.name,
      ...(document.id ? { documentId: document.id } : {}),
      ...(document.shelf === 'stored' ? {} : { shelf: document.shelf }),
      ...(group.looks.length === 1
        ? { pages: String(first.place.page) }
        : { counts: { hits: group.looks.length } }),
    },
    running: false,
    callIds: [],
    looks: group.looks,
  }
}

export const allRows = (round: WorkRound): WorkRow[] => [...round.rows, ...round.more]

export interface RoundGist {
  calls: number
  misses: number
  failed: number
  failedBy: FailedSteps
  marks: StoredAction[]
}

const markOf = (action: StoredAction): string =>
  isConnectorStep(action) ? `connector:${action.connectorId ?? ''}` : action.verb

export function roundGist(round: WorkRound): RoundGist {
  const rows = allRows(round)
  const marks = new Map<string, StoredAction>()
  for (const { action } of rows) if (!marks.get(markOf(action))?.title) marks.set(markOf(action), action)
  return {
    calls: rows.reduce((total, row) => total + (row.fold?.count ?? 1), 0),
    misses: rows.filter((row) => cameBackEmpty(row) && !plainlyFailed(row)).length,
    failed: rows.filter(plainlyFailed).length,
    failedBy: rows.filter(plainlyFailed).map((row) => row.action),
    marks: [...marks.values()],
  }
}

export const placedLookIds = (rounds: readonly WorkRound[]): Set<string> =>
  new Set(
    rounds.flatMap((round) => [
      ...allRows(round).flatMap((row) => row.looks.map((look) => look.id)),
      ...round.strayLooks.map((step) => step.id),
    ])
  )

const actionReason = (steps: readonly StoredThinkingStep[], round: number): string | undefined => {
  const reason = steps.findLast((step) => step.kind === 'status' && step.slot === `action:${round}`)?.detail?.reason
  return typeof reason === 'string' ? reason : undefined
}

const emptiedRounds = (
  steps: readonly StoredThinkingStep[],
  work: readonly WorkRound[],
  live: boolean
): Set<number> => {
  const undrawn = undrawnCalls(steps, live)
  const kept = new Set([...prefetchRounds(steps), ...work.map((round) => round.round)])
  return new Set(
    steps.flatMap(({ id, round }) =>
      undrawn.has(id) && round !== undefined && !kept.has(round) ? [round] : []
    )
  )
}

export function withActionRounds(
  all: readonly RetrievalRound[],
  steps: readonly StoredThinkingStep[],
  live = false
): RetrievalRound[] {
  const work = workRounds(steps, live)
  const emptied = emptiedRounds(steps, work, live)
  const rounds = all.filter((round) => round.sourceNames.length > 0 || !emptied.has(round.index))
  const known = new Set(rounds.map((round) => round.index))
  const extra = new Map<number, RetrievalRound>()
  for (const round of work) {
    if (known.has(round.round)) continue
    const reason = actionReason(steps, round.round)
    extra.set(round.round, { index: round.round, key: 'action', ...(reason ? { reason } : {}), tools: [], sourceNames: [] })
  }
  const reasonOf = (index: number) =>
    all.find((round) => round.index === index)?.reason ?? actionReason(steps, index)
  const drawn = [...rounds, ...extra.values()].sort((a, b) => a.index - b.index)
  return drawn.map((round, position) => {
    const before = drawn[position - 1]?.index ?? -1
    const corrected = [...emptied].filter((index) => index > before && index < round.index)
    const reason = round.reason ?? corrected.sort((a, b) => b - a).map(reasonOf).find(Boolean)
    return reason ? { ...round, reason } : round
  })
}

export const hasActions = (steps: readonly StoredThinkingStep[]): boolean =>
  steps.some((step) => step.kind === 'action' && step.action && step.scope !== 'deep')

export interface LinkSelection {
  key: string
  callIds: readonly string[]
}

export const isLinked = (selection: LinkSelection | null, callIds: readonly string[]): boolean =>
  selection !== null && callIds.some((id) => selection.callIds.includes(id))

export function callIdsByDocument(
  steps: readonly StoredThinkingStep[],
  normalize: (name: string) => string
): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const step of steps) {
    if (step.kind !== 'sources' || !step.callId) continue
    for (const lane of step.traceLanes ?? []) {
      for (const source of lane.sources) {
        for (const name of [source.name, source.title]) {
          const key = name ? normalize(name) : ''
          if (!key) continue
          const known = out.get(key) ?? []
          if (!known.includes(step.callId)) out.set(key, [...known, step.callId])
        }
      }
    }
  }
  return out
}

export type WorkKind =
  | 'search'
  | 'read'
  | 'readMeasure'
  | 'list'
  | 'look'
  | 'model'
  | 'workspace'
  | 'measure'

const SEARCH_VERBS: ReadonlySet<StoredAction['verb']> = new Set(['search', 'lookup', 'law', 'web'])

export function workKind(round: WorkRound): WorkKind {
  const verbs = allRows(round).map((row) => row.action.verb)
  if (verbs.some((verb) => SEARCH_VERBS.has(verb))) return 'search'
  if (verbs.includes('read')) return verbs.includes('measure') ? 'readMeasure' : 'read'
  const first = verbs[0]
  return first === 'list' ||
    first === 'look' ||
    first === 'model' ||
    first === 'workspace' ||
    first === 'measure'
    ? first
    : 'read'
}

export function operationStep(round: WorkRound): string | null {
  const steps = new Set(allRows(round).map((row) => operationWording(row.action)?.step ?? null))
  const [step] = steps
  return steps.size === 1 && step ? step : null
}

interface Call {
  id: string
  action: StoredAction
  round?: number
}

const callsOf = (steps: readonly StoredThinkingStep[]): Call[] =>
  steps.flatMap(({ id, scope, action, round }) =>
    scope === 'deep' || !action ? [] : [{ id, action, ...(round === undefined ? {} : { round }) }]
  )

const callsAfter = (calls: readonly Call[], index: number): Call[] => {
  const { round } = calls[index]
  return calls
    .slice(index + 1)
    .filter((later) => round === undefined || later.round === undefined || later.round > round)
}

const isMisfit = (action: StoredAction): boolean =>
  action.status === 'error' && action.failure === 'misfit'

const namesOneChange = (action: StoredAction): boolean =>
  mayWrite(action) && action.target !== action.operation

const isSameChange = (a: StoredAction, b: StoredAction): boolean => {
  const phrase = operationWording(a)?.phrase
  return a.target === b.target || (phrase !== undefined && phrase === operationWording(b)?.phrase)
}

const corrects = (refused: StoredAction, later: StoredAction): boolean =>
  (later.status === 'ok' || later.status === 'empty') &&
  refused.operation !== undefined &&
  refused.operation === later.operation &&
  (!namesOneChange(refused) || isSameChange(refused, later))

/** Calls the list leaves out: refused before they ran, then sent again in a form that fits. While the turn runs, the next round is that second try. */
function undrawnCalls(steps: readonly StoredThinkingStep[], live: boolean): ReadonlySet<string> {
  const calls = callsOf(steps)
  return new Set(
    calls.flatMap(({ id, action }, index) =>
      isMisfit(action) && callsAfter(calls, index).some((later) => live || corrects(action, later.action))
        ? [id]
        : []
    )
  )
}

const callSubject = ({ verb, documentId, connectorId, connectorTool, target, shelf, mount, query, pages }: StoredAction): string =>
  JSON.stringify([verb, documentId ?? target ?? shelf ?? mount ?? null, connectorId ?? null, connectorTool ?? null, query ?? null, pages ?? null])

/** Calls that ran and failed, and that a later call of the same kind on the same thing made good. */
export function recoveredFailures(steps: readonly StoredThinkingStep[]): ReadonlySet<string> {
  const recovered = new Set<string>()
  const madeGood = new Set<string>()
  for (const { id, action } of callsOf(steps).toReversed()) {
    const programAway = action.failure === 'not_open' || action.failure === 'other_model' || action.failure === 'not_answering'
    const anyQuery = callSubject({ ...action, query: undefined, title: undefined })
    const subject = programAway ? anyQuery : callSubject(action)
    if (action.status === 'ok' && !action.proposed) madeGood.add(subject).add(anyQuery)
    else if (action.status === 'error' && !isMisfit(action) && !outcomeUnclear(action) && madeGood.has(subject))
      recovered.add(id)
  }
  return recovered
}
