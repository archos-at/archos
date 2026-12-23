import 'server-only'
import { findOperation } from '@/lib/agent-api/catalog'
import { callOperation, type OperationResult } from '@/lib/agent-api/dispatch'
import { isRecord } from '@/lib/agent-api/json-record'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { askAgainAfter } from '@/lib/autonomy/service'
import { cannotTell, isMiss, nothingChanged, type MeasuredResult, type StandsAlone, type Weighed } from '@/lib/autonomy/stands-alone'
import type { AskReason, DecisionFacts, StoredCall } from '@/lib/autonomy/wire'
import { bestEffort, bestEffortInBackground } from '@/lib/best-effort'
import { applierOrigin } from './applier-origin'
import { parseKindPayload } from './kinds'
import { publishProposalDecided } from './live'
import { endOf, runProposedOperation, type OperationRun } from './operation-applier'
import { findProposedChange, releaseProposedChange, settleProposedChange, type ProposedChangeRow } from './repository'
import { afterDecision, announceWaiting, getProposal, requireMayDecide, requireReadableProposal, staleBefore } from './service'
import { claimOnStandingYes, noteTakenBack, noteWhyAsked } from './standing-yes-repository'
import type { OperationPayload, ProposedChangeView } from './types'

const operationOf = (row: ProposedChangeRow): OperationPayload => {
  const typed = parseKindPayload(row.kind, row.payload)
  if (typed.kind !== 'operation') throw new Error(`A ${row.kind} proposal runs on no standing yes`)
  return typed.payload
}

export async function leaveToPerson(session: AuthorizedSession, proposalId: string, { asks, facts }: Weighed, tell: boolean): Promise<ProposedChangeRow | null> {
  await noteWhyAsked(session, proposalId, { asks, facts })
  const row = await findProposedChange(session.organizationId, proposalId)
  if (tell && row?.status === 'proposed') announceWaiting(row)
  return row
}

async function mayDecide(session: AuthorizedSession, row: ProposedChangeRow): Promise<boolean> {
  try {
    await requireMayDecide(session, row)
    return true
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError) return false
    throw error
  }
}

async function callBack(session: AuthorizedSession, proposalId: string, { operation, input }: StoredCall, byMode: boolean): Promise<boolean> {
  const op = findOperation(operation)
  if (!op) return false
  const end = endOf(op, await callOperation(op, input, session, 'person', applierOrigin({ session, proposalId, byMode })))
  return end.as === 'done' && !end.endNotSeenYet
}

const madeIn = (body: unknown): string | null =>
  Object.values(isRecord(body) ? body : {}).flatMap((made) => (isRecord(made) && typeof made.id === 'string' ? [made.id] : []))[0] ?? null

/** Refused is nothing done; an operation that broke off leaves open how far it got. */
async function resultOfRun(session: AuthorizedSession, alone: StandsAlone, payload: OperationPayload, answer: OperationResult | undefined): Promise<MeasuredResult> {
  if (!answer?.ok) return answer && answer.status >= 500 ? cannotTell : nothingChanged
  return (await bestEffort('measuring what ran without asking', () => alone.measure(session, payload.input, madeIn(answer.body)))) ?? cannotTell
}

/** Runs one proposal as its person, on their standing yes. Whatever stops it leaves the card waiting for them. */
export async function runOnStandingYes(session: AuthorizedSession, proposalId: string, alone: StandsAlone, weighed: Weighed): Promise<ProposedChangeRow | null> {
  const { facts } = weighed
  const waits = (asks: readonly AskReason[]) => leaveToPerson(session, proposalId, { asks, facts }, true)
  if (weighed.asks.length > 0) return waits(weighed.asks)
  const row = await requireReadableProposal(session, proposalId)
  if (row.status !== 'proposed') return row
  if (!(await mayDecide(session, row))) return waits([])
  const claim = await claimOnStandingYes(session, proposalId, { asks: [], facts }, staleBefore())
  if (!claim) return waits([])
  const payload = operationOf(claim)
  let run: OperationRun
  try {
    run = await runProposedOperation(payload, {
      session,
      projectId: claim.projectId,
      proposalId: claim.id,
      onBehalfOf: claim.onBehalfOf,
      ownShelfOf: claim.ownShelfOf,
      byMode: true,
    })
  } catch (error) {
    console.warn(`[autonomy] ${payload.operation} did not run on the standing yes:`, error)
    await releaseProposedChange(session.organizationId, claim, { asks: [{ code: 'could_not_run' }], facts })
    const waiting = await findProposedChange(session.organizationId, proposalId)
    if (waiting?.status === 'proposed') announceWaiting(waiting)
    return waiting
  }
  const result = await resultOfRun(session, alone, payload, run.answer)
  if (isMiss(result)) await askAgainAfter(session, proposalId)
  const made = madeIn(run.answer?.body)
  const wayBack = weighed.wayBack?.(made)
  const givesAllBack = !result.differs.some(({ code }) => code === 'no_way_back')
  const back = result.measured === 'otherwise' && givesAllBack && wayBack !== undefined && (await bestEffort('taking back what went otherwise', () => callBack(session, proposalId, wayBack, true))) === true
  const decisionFacts: DecisionFacts = { asks: [], facts, ...result, made, ...(wayBack ? { wayBack } : {}), ...(back ? { takenBack: 'by_mode' } : {}) }
  const settled = await settleProposedChange(session.organizationId, claim, {
    status: !back && run.results.every(({ ok }) => ok) ? 'applied' : 'failed',
    results: back ? [{ label: payload.summary, ok: false, reason: 'The result was not what was announced, so it was taken back.' }] : run.results,
    decisionFacts,
  })
  if (!settled) return findProposedChange(session.organizationId, proposalId)
  afterDecision(session, settled)
  return settled
}

export async function takeBackProposal(session: AuthorizedSession, id: string): Promise<ProposedChangeView> {
  requirePersonDecision('Taking back what was done without asking')
  const row = await requireReadableProposal(session, id)
  await requireMayDecide(session, row)
  const payload = operationOf(row)
  const alone = await findOperation(payload.operation)?.standsAlone?.()
  const { made = null, wayBack, takenBack } = row.decisionFacts ?? {}
  if (row.status !== 'applied' || row.decisionSource !== 'mode' || row.onBehalfOf !== session.userId || !alone || !wayBack || takenBack) {
    throw new ConflictError('There is nothing to take back', { reason: 'proposal-not-revertible' })
  }
  if ((await alone.measure(session, payload.input, made)).measured !== 'as_announced') {
    throw new ConflictError('It no longer stands as it was left, so nothing was touched', { reason: 'proposal-changed-since' })
  }
  if (!(await callBack(session, id, wayBack, false))) throw new ConflictError('It could not be taken back', { reason: 'proposal-not-taken-back' })
  await noteTakenBack(session, id)
  bestEffortInBackground('live publish', () => publishProposalDecided(id, 'applied'))
  return getProposal(session, id)
}
