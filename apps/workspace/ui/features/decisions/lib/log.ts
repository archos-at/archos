import type { DecisionView, LinkedDecision } from '@/lib/project-decisions/view'
import { holdingAlongside, MOST_ALONGSIDE, type Holding } from '@/lib/project-decisions/alongside'
import { matchesEveryWord } from '@/shared/utils/every-word'
import { dayOf } from './filters'

export interface LogEntry {
  decision: DecisionView
  under: DecisionView[]
}

export interface LogFolder {
  folder: string | null
  entries: LogEntry[]
}

const READING_ORDER: Record<DecisionView['standing'], number> = { confirmed: 0, unconfirmed: 1, open: 2, replaced: 3, outdated: 4, not_decided: 5 }

const inReadingOrder = (a: DecisionView, b: DecisionView): number => READING_ORDER[a.standing] - READING_ORDER[b.standing] || a.number - b.number

export const isPast = ({ standing }: DecisionView): boolean => standing === 'replaced' || standing === 'outdated' || standing === 'not_decided'

export const waitingForReader = (decisions: readonly DecisionView[]): DecisionView[] =>
  decisions.filter((decision) => decision.waitsForMe && decision.returnedAt === null).sort((a, b) => dayOf(a).localeCompare(dayOf(b)) || a.number - b.number)

export const sentBackToReader = (decisions: readonly DecisionView[]): DecisionView[] => decisions.filter(({ waitsForMe, returnedAt }) => waitsForMe && returnedAt !== null)

export const inForce = (decisions: readonly DecisionView[], folder: string | null): DecisionView[] =>
  decisions.filter((decision) => decision.standing === 'confirmed' && decision.folder === folder).sort(inReadingOrder)

export function foldersTouched(decisions: readonly DecisionView[], settled: readonly DecisionView[]): { folder: string | null; holding: DecisionView[] }[] {
  return [...new Set(settled.map(({ folder }) => folder))].map((folder) => ({ folder, holding: inForce(decisions, folder) })).filter(({ holding }) => holding.length > 0)
}

export const isContested = ({ standing, replacedBy }: DecisionView): boolean => standing === 'confirmed' && replacedBy.some(({ confirmed }) => !confirmed)

export const namesOutside = (decisions: readonly DecisionView[]): string[] => [
  ...new Set(decisions.flatMap(({ decidedByUserId, decidedByName }) => (decidedByUserId === null && decidedByName !== null ? [decidedByName] : []))),
]

type Reach = Pick<DecisionView, 'appliesTo'>
/** A decision about one part cannot take the place of one that holds for more. */
export const coversAll = (newer: Reach, earlier: Reach): boolean =>
  newer.appliesTo === null || newer.appliesTo.toLocaleLowerCase('de') === earlier.appliesTo?.toLocaleLowerCase('de')

export type SameMatter = Holding
export const MOST_BESIDE = MOST_ALONGSIDE

export function sameMatter(decisions: readonly DecisionView[], said: Reach & Pick<DecisionView, 'id' | 'statement' | 'folder'>): SameMatter[] {
  const holding = decisions.filter(({ standing }) => standing === 'confirmed')
  const near = holdingAlongside([{ id: said.id, statement: said.statement, appliesTo: said.appliesTo, folder: said.folder, replaces: [] }], holding).get(said.id) ?? []
  return near.filter((one) => coversAll(said, one))
}

const isFound = (decision: DecisionView, query: string): boolean =>
  matchesEveryWord([decision.statement, decision.question, decision.reason, decision.folder, decision.appliesTo, decision.decidedByName, decision.askedName, decision.createdByName], query)

const byName = (a: LogFolder, b: LogFolder): number => {
  if (a.folder === null || b.folder === null) return a.folder === b.folder ? 0 : a.folder === null ? 1 : -1
  return a.folder.localeCompare(b.folder, 'de')
}

export const successors = ({ standing, replacedBy }: DecisionView): LinkedDecision[] =>
  standing === 'replaced' ? replacedBy.filter(({ confirmed }) => confirmed) : []

export const stillReplacing = ({ replaces }: DecisionView): { replaces?: string[] } =>
  replaces.some(({ confirmed }) => !confirmed) ? { replaces: replaces.flatMap(({ decisionId, confirmed }) => (confirmed && decisionId !== null ? [decisionId] : [])) } : {}

export type LinkRole = 'nowHolds' | 'replacedBy' | 'mayGiveWayTo' | 'waitsBeside' | 'beside' | 'replaced' | 'wouldReplace' | 'holdsUntilThen'
export interface DecisionLink {
  role: LinkRole
  link: LinkedDecision
}

const roleOfEarlier = ({ standing, confirmedByName }: DecisionView, { holds }: LinkedDecision): LinkRole => {
  if (standing === 'confirmed' || standing === 'replaced' || (standing === 'outdated' && confirmedByName !== null)) return 'replaced'
  return standing === 'unconfirmed' && holds ? 'holdsUntilThen' : 'wouldReplace'
}

const waitingBeside = ({ id, replacedBy }: DecisionView, log: readonly DecisionView[]): LinkedDecision[] =>
  log
    .filter((one) => one.standing === 'unconfirmed' && one.alongside.some(({ decisionId }) => decisionId === id) && !replacedBy.some(({ decisionId }) => decisionId === one.id))
    .map((one) => ({ decisionId: one.id, number: one.number, statement: one.statement, confirmed: false, holds: false }))

export function linksAround(decision: DecisionView, log: readonly DecisionView[]): DecisionLink[] {
  const instead = decision.nowHolds.length > 0 ? decision.nowHolds.map((link) => ({ role: 'nowHolds', link }) as const) : successors(decision).map((link) => ({ role: 'replacedBy', link }) as const)
  const holds = decision.standing === 'confirmed'
  return [
    ...instead,
    ...decision.beside.map((link) => ({ role: 'beside', link }) as const),
    ...(holds ? decision.replacedBy.filter(({ confirmed }) => !confirmed).map((link) => ({ role: 'mayGiveWayTo', link }) as const) : []),
    ...(holds ? waitingBeside(decision, log).map((link) => ({ role: 'waitsBeside', link }) as const) : []),
    ...decision.replaces.filter(({ confirmed }) => confirmed || decision.standing !== 'unconfirmed').map((link) => ({ role: roleOfEarlier(decision, link), link })),
  ]
}

export const holdingAgain = (log: readonly DecisionView[], taken: DecisionView): DecisionView[] =>
  log.filter((one) => {
    const after = successors(one)
    return after.length > 0 && after.every(({ decisionId }) => decisionId === taken.id)
  })

const spaced = (text: string): string => ` ${(text.toLocaleLowerCase('de').match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')} `

/** The part a sentence holds for, unless its own words name it. */
export const unsaidPart = ({ appliesTo, statement }: Pick<DecisionView, 'appliesTo' | 'statement'>): string | null => (appliesTo !== null && !spaced(statement).includes(spaced(appliesTo)) ? appliesTo : null)

/** One that would take the place of a sentence in the same folder stands under it until it is confirmed. */
const sentenceAbove = ({ folder, replaces }: DecisionView, byId: ReadonlyMap<string, DecisionView>): DecisionView | undefined =>
  replaces.flatMap(({ decisionId }) => byId.get(decisionId ?? '') ?? []).find((earlier) => earlier.standing === 'confirmed' && earlier.folder === folder)

export function readLog(
  decisions: readonly DecisionView[],
  { query, fits = () => true, past = false }: { query: string; fits?: (decision: DecisionView) => boolean; past?: boolean }
): LogFolder[] {
  const searching = query.trim() !== ''
  const readable = decisions.filter((decision) => fits(decision) && (past || searching || !isPast(decision)))
  const shown = new Set(readable.map(({ id }) => id))
  const byId = new Map(decisions.map((decision) => [decision.id, decision]))
  const entries = new Map<string, LogEntry>()
  const entryOf = (decision: DecisionView): LogEntry => {
    const entry = entries.get(decision.id) ?? { decision, under: [] }
    entries.set(decision.id, entry)
    return entry
  }
  for (const decision of readable) {
    const above = isPast(decision) ? null : sentenceAbove(decision, byId)
    if (above && shown.has(above.id)) entryOf(above).under.push(decision)
    else entryOf(decision)
  }
  const folders = new Map<string | null, LogFolder>()
  const folderOf = (folder: string | null): LogFolder => {
    const known = folders.get(folder) ?? { folder, entries: [] }
    folders.set(folder, known)
    return known
  }
  for (const entry of entries.values()) {
    const group = [entry.decision, ...entry.under]
    if (searching && !group.some((decision) => isFound(decision, query))) continue
    entry.under.sort(inReadingOrder)
    folderOf(entry.decision.folder).entries.push(entry)
  }
  for (const folder of folders.values()) folder.entries.sort((a, b) => inReadingOrder(a.decision, b.decision))
  return [...folders.values()].sort(byName)
}

export const countRead = (folders: readonly LogFolder[]): number =>
  folders.reduce((sum, { entries }) => sum + entries.reduce((all, { under }) => all + 1 + under.length, 0), 0)
