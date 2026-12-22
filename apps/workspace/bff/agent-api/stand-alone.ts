import 'server-only'
import { askedByRecord, mayStandAlone } from '@/lib/autonomy/decide'
import { modeInForce, pastDecisionsOf } from '@/lib/autonomy/service'
import type { AskReason, Difference } from '@/lib/autonomy/wire'
import type { StandsAlone, Weighed } from '@/lib/autonomy/stands-alone'
import { askKindOf } from '@/lib/autonomy/verdicts'
import type { ProposedChangeRow } from '@/lib/db/schema/proposed-changes'
import { findProposedChange } from '@/lib/proposals/repository'
import { leaveToPerson, runOnStandingYes } from '@/lib/proposals/standing-yes'
import type { OperationInput } from './dispatch'
import type { AgentOperation } from './operation'
import type { AgentPrincipal } from './principal'
import { oneLine } from './print'

export interface WeighedCall {
  alone: StandsAlone | null
  weighed: Weighed
}

/** Their standing yes counts only in a turn the person typed into their own chat, never in a script, a run or for an agent from outside. */
function isTheirOwnTurn({ credential, typedByPerson, conversationId, session, decision }: AgentPrincipal): boolean {
  return (
    credential === 'turn' &&
    typedByPerson === true &&
    Boolean(conversationId) &&
    decision?.kind === 'chat' &&
    decision.conversationId === conversationId &&
    decision.userId === session.userId &&
    decision.organizationId === session.organizationId
  )
}

/** Null: the person asks to be asked, and nothing needs explaining. */
export async function weighCall(principal: AgentPrincipal, op: AgentOperation, input: OperationInput, inScript: boolean): Promise<WeighedCall | null> {
  const { session, conversationId } = principal
  if (inScript || op.sensitivity || !conversationId || !isTheirOwnTurn(principal)) return null
  try {
    const inForce = await modeInForce(session)
    if (!mayStandAlone(inForce)) return null
    const alone = (await op.standsAlone?.()) ?? null
    if (!alone) return { alone, weighed: { asks: [{ code: askKindOf(op.name) }], facts: {} } }
    const [weighed, past] = await Promise.all([alone.weigh(session, input), pastDecisionsOf(session, conversationId, inForce)])
    return { alone, weighed: { ...weighed, asks: [...weighed.asks, ...askedByRecord(op.name, past)] } }
  } catch (error) {
    console.warn(`[autonomy] ${op.name} could not be weighed, so it asks:`, error)
    return { alone: null, weighed: { asks: [{ code: 'not_established' }], facts: {} } }
  }
}

export const mayRun = (call: WeighedCall | null): call is WeighedCall & { alone: StandsAlone } => call?.alone != null && call.weighed.asks.length === 0

export type Standing = 'waits' | 'running' | 'done' | 'taken_back' | 'failed'

/** The door's client waits two minutes, and a preview may already have taken most of them. */
const ANSWER_WITHIN_MS = 105_000
const AT_LEAST_MS = 5_000
const LINE_SHOWN_AFTER_MS = 25_000

export const waitsFor = (alreadyTakenMs: number): number =>
  Math.min(LINE_SHOWN_AFTER_MS, Math.max(AT_LEAST_MS, ANSWER_WITHIN_MS - alreadyTakenMs))

async function within<T>(work: Promise<T>, ms: number): Promise<T | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), ms)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

export async function settleCall(principal: AgentPrincipal, call: WeighedCall, proposalId: string, startedAt: number): Promise<ProposedChangeRow | 'late' | null> {
  const { session } = principal
  if (!mayRun(call)) return leaveToPerson(session, proposalId, call.weighed, false)
  const running = runOnStandingYes(session, proposalId, call.alone, call.weighed).catch((error: unknown) => {
    console.error('[autonomy] a run on the standing yes broke off:', error)
    return findProposedChange(session.organizationId, proposalId)
  })
  return within(running, waitsFor(Date.now() - startedAt))
}

export function standingOf(row: ProposedChangeRow | 'late'): Standing {
  if (row === 'late') return 'running'
  if (row.status === 'proposed') return row.applyingBy ? 'running' : 'waits'
  if (row.decisionFacts?.takenBack === 'by_mode') return 'taken_back'
  return row.status === 'failed' || row.status === 'dismissed' ? 'failed' : 'done'
}

const DIFFERENCE_WORDS: Record<Difference['code'], (count: number) => string> = {
  not_confirmed: (count) => `${count} value(s) did not read back as asked`,
  touched_more: (count) => `${count} element(s) changed that the preview did not name`,
  no_way_back: () => 'it cannot be taken back, although that was promised',
  not_as_asked: () => 'it does not read back as asked',
}

const ASK_WORDS: Partial<Record<AskReason['code'], (reason: AskReason) => string>> = {
  deletes_elements: ({ count = 1, type }) => `it deletes ${count} ${type ?? 'element'}(s)`,
  not_rehearsed: () => 'Archicad could not try all of it out beforehand',
  overwrites_formulas: ({ count = 1 }) => `it overwrites ${count} formula(s)`,
  stays_in_project: ({ names = [] }) => `${names.join(', ') || 'something new'} would stay in the project after a take-back`,
  back_only_partly: () => 'it could only partly be taken back',
  no_way_back: () => 'it could not be taken back in one step',
  outdated: () => 'the preview is over',
  comes_back: () => 'it would run or remind later by itself',
  changes_readers: () => 'it changes who can open it',
  renames_on_clash: () => 'it says what happens to a file of the same name',
  missed_before: () => 'the last one like it came out otherwise than announced',
  back_to_asking: () => 'results in this conversation came out otherwise than announced, so from now on it asks first again: say that once',
  could_not_run: () => 'it could not be carried out just now',
}

export const askedBecause = (asks: readonly AskReason[]): string => {
  const said = asks.flatMap((reason) => ASK_WORDS[reason.code]?.(reason) ?? [])
  return said.length > 0 ? ` They are asked because ${said.join('; ')}.` : ''
}

const REPORTED = 'The card tells it in one line with “Take back” beside it: say in one short sentence what was done, ask nothing about it.'

export function standingWords(summary: string, proposalId: string, row: ProposedChangeRow | 'late'): string {
  const what = `${oneLine(summary)} (proposal ${proposalId})`
  const standing = standingOf(row)
  if (row === 'late' || standing === 'running')
    return `Being carried out right now, on the person’s standing yes: ${what}. Nobody knows yet how it ends: never say it is done. The card shows it as soon as it is, and says what the person may have to confirm. Look the proposal up before anything that builds on it.`
  const { asks = [], measured, differs = [] } = row.decisionFacts ?? {}
  if (standing === 'waits') return `Waits for the person: ${what}. Nothing has changed yet.${askedBecause(asks)}`
  const otherwise = differs.map(({ code, count = 1 }) => DIFFERENCE_WORDS[code](count)).join('; ')
  if (standing === 'taken_back')
    return `TAKEN BACK, nothing is changed now: ${what}. It was carried out without asking and came out otherwise than announced: ${otherwise}. Say so plainly. If it is still wanted, prepare it again: that one is shown to the person first.`
  if (row.status === 'dismissed') return `NOT done: the person dismissed it: ${what}.`
  const reason = row.results?.find(({ ok }) => !ok)?.reason
  if (measured === 'unknown') return `UNKNOWN how it stands: ${what}. It was carried out without asking and could not be read back${reason ? ` (${oneLine(reason)})` : ''}. Say so first, and look before you say anything about it.`
  if (standing === 'failed') return `NOT done: ${what}. ${oneLine(reason ?? 'It could not be carried out.')} Nothing was changed.`
  if (measured === 'otherwise') return `Carried out, but NOT as announced, and it could not be taken back: ${what}. ${otherwise}. Say so first.`
  if (row.decisionSource !== 'mode') return `Already decided by the person and done: ${what}.`
  return `Done and read back as announced, on the person’s standing yes: ${what}. ${REPORTED}`
}
