import 'server-only'
import type { AgentOperation } from '@/lib/agent-api/operation'
import { findOperation } from '@/lib/agent-api/catalog'
import { callOperation } from '@/lib/agent-api/dispatch'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { cannotTell } from '@/lib/autonomy/decide'
import type { MeasuredCall, StandsAlone, Weighed } from '@/lib/autonomy/stands-alone'
import type { AskReason, DecisionFacts, StoredCall } from '@/lib/autonomy/wire'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { bestEffort, bestEffortInBackground } from '@/lib/best-effort'
import { applierOrigin } from './applier-origin'
import { parseKindPayload } from './kinds'
import { publishProposalDecided } from './live'
import { runProposedOperation, type OperationRun } from './operation-applier'
import { findProposedChange, releaseProposedChange, settleProposedChange, type ProposedChangeRow } from './repository'
import { afterDecision, announceWaiting, getProposal, requireMayDecide, requireReadableProposal, staleBefore } from './service'
import { claimOnStandingYes, claimWayBack, noteWhyAsked, returnWayBack } from './standing-yes-repository'
import type { OperationPayload, ProposedChangeView } from './types'

const operationOf = (row: ProposedChangeRow): OperationPayload => {
  const typed = parseKindPayload(row.kind, row.payload)
  if (typed.kind !== 'operation') throw new Error(`A ${row.kind} proposal runs on no standing yes`)
  return typed.payload
}

const factsOf = ({ asks, facts, wayBack }: Weighed): DecisionFacts => ({ asks: [...asks], facts, ...(wayBack ? { wayBack } : {}) })

/** The person is asked, and the card says why. */
export async function leaveToPerson(session: AuthorizedSession, proposalId: string, weighed: Weighed, tell: boolean): Promise<ProposedChangeRow | null> {
  await noteWhyAsked(session, proposalId, { asks: [...weighed.asks], facts: weighed.facts })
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

interface TakingBack {
  alone: StandsAlone
  payload: OperationPayload
  wayBack: StoredCall
  byMode: boolean
}

async function callBack(session: AuthorizedSession, proposalId: string, { alone, payload, wayBack: { operation, input }, byMode }: TakingBack): Promise<boolean> {
  const op: AgentOperation | undefined = findOperation(operation)
  if (!op) return false
  const result = await callOperation(op, input, session, 'person', applierOrigin({ session, proposalId, byMode }))
  const end = op.endsProposal?.(result) ?? (result.ok ? { as: 'done' as const } : { as: 'failed' as const, reason: '' })
  return end.as === 'done' && (alone.isUndone ? alone.isUndone(session, payload.input) : true)
}

async function measured(session: AuthorizedSession, alone: StandsAlone, payload: OperationPayload, body: unknown): Promise<MeasuredCall> {
  return (await bestEffort('measuring what ran without asking', () => alone.measure(session, payload.input, body))) ?? cannotTell
}

/** Runs one proposal as its person, on their standing yes. Whatever stops it leaves the card waiting for them. */
export async function runOnStandingYes(session: AuthorizedSession, proposalId: string, alone: StandsAlone, weighed: Weighed): Promise<ProposedChangeRow | null> {
  const waits = (asks: AskReason[]) => leaveToPerson(session, proposalId, { ...weighed, asks }, true)
  if (weighed.asks.length > 0) return waits([...weighed.asks])
  const row = await requireReadableProposal(session, proposalId)
  if (row.status !== 'proposed') return row
  if (!(await mayDecide(session, row))) return waits([])
  const claim = await claimOnStandingYes(session, proposalId, factsOf(weighed), staleBefore())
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
    await releaseProposedChange(session.organizationId, claim, { ...factsOf(weighed), asks: [{ code: 'could_not_run' }] })
    const waiting = await findProposedChange(session.organizationId, proposalId)
    if (waiting?.status === 'proposed') announceWaiting(waiting)
    bestEffortInBackground('live publish', () => publishProposalDecided(proposalId, 'proposed'))
    return waiting
  }
  const result = await measured(session, alone, payload, run.body)
  const wayBack = result.wayBack ?? weighed.wayBack
  const facts: DecisionFacts = { ...factsOf(weighed), measured: result.measured, differs: result.differs, ...(wayBack ? { wayBack } : {}) }
  const wrong = result.measured === 'otherwise'
  const back = wrong && wayBack ? ((await bestEffort('taking back what went otherwise', () => callBack(session, proposalId, { alone, payload, wayBack, byMode: true }))) ?? false) : false
  const settled = await settleProposedChange(session.organizationId, claim, {
    status: back ? 'failed' : run.results.every(({ ok }) => ok) ? 'applied' : 'failed',
    results: back ? [{ label: payload.summary, ok: false, reason: 'The result was not what was announced, so it was taken back.' }] : run.results,
    decisionFacts: wrong ? { ...facts, takenBack: back ? 'by_mode' : 'failed' } : facts,
  })
  if (!settled) return findProposedChange(session.organizationId, proposalId)
  afterDecision(session, settled)
  return settled
}

export async function takeBackProposal(session: AuthorizedSession, id: string): Promise<ProposedChangeView> {
  requirePersonDecision('Taking back what was done without asking')
  const row = await requireReadableProposal(session, id)
  await requireMayDecide(session, row)
  const nothingToTakeBack = () => new ConflictError('There is nothing to take back', { reason: 'proposal-not-revertible' })
  const payload = operationOf(row)
  const alone = await findOperation(payload.operation)?.standsAlone?.()
  const wayBack = row.decisionFacts?.wayBack
  if (!alone || !wayBack) throw nothingToTakeBack()
  if (alone.mayGoBack && !(await alone.mayGoBack(session, payload.input, wayBack))) {
    throw new ConflictError('Somebody worked on it since, so it was left as it is', { reason: 'proposal-changed-since' })
  }
  const claimed = await claimWayBack(session, id)
  if (!claimed) throw nothingToTakeBack()
  let back = false
  try {
    back = await callBack(session, id, { alone, payload, wayBack: claimed, byMode: false })
  } finally {
    if (!back) await returnWayBack(session, id)
  }
  if (!back) throw new ConflictError('It could not be taken back', { reason: 'proposal-not-taken-back' })
  bestEffortInBackground('live publish', () => publishProposalDecided(id, 'applied'))
  return getProposal(session, id)
}
