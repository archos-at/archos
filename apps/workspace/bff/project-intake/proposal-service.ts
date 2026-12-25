import 'server-only'
import { randomUUID } from 'node:crypto'
import { ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { ProjectIntakeRow } from '@/lib/db/schema/project-intakes'
import { recordDecisionScore } from '@/lib/langfuse/decision-score'
import { normalizeProfileKey, normalizeProfileValue } from '@/lib/project-profile/legacy-names'
import { buildingsOf } from './buildings'
import { lawWithheldAt } from './classification'
import { documentEvidence, reasonFromEvidence } from './evidence'
import {
  buildingRelativeKey,
  dismissedProposal,
  planProposal,
  planProposalConfirmation,
  proposalValueRefusal,
  type ScreenedProposalValue,
} from './proposals'
import { isBeingRead } from './reading-state'
import { findIntakeProposals, replaceIntakeProposals, type ProposalsChange } from './repository'
import {
  buildingRefused,
  definition,
  loadProfile,
  MAX_WRITE_ATTEMPTS,
  readableDocuments,
  requireCurrentReading,
  requireProfileWriter,
  staleReading,
  viewOf,
  writeProfile,
} from './service'
import { readSetupRecords } from './setup-records'
import type {
  BuildingProposal,
  IntakeBuildingResponse,
  InternalIntakeProposeResponse,
  ProposalDecision,
  RecordValue,
} from './types'

const proposalsChanged = () =>
  new ConflictError('The proposed buildings changed meanwhile. Try again.', { reason: 'proposals-changed' })

async function changeProposals(
  organizationId: string,
  projectId: string,
  change: (row: ProjectIntakeRow) => Omit<ProposalsChange, 'expected'> | null
): Promise<ProjectIntakeRow | null> {
  for (let attempt = 1; attempt <= MAX_WRITE_ATTEMPTS; attempt += 1) {
    const found = await findIntakeProposals(organizationId, projectId)
    if (!found) throw new NotFoundError('This project has no intake.')
    const wanted = change(found.row)
    if (!wanted) return null
    const saved = await replaceIntakeProposals(organizationId, projectId, { expected: found.stored, ...wanted })
    if (saved) return saved
  }
  throw proposalsChanged()
}

const noSuchProposal = () => new NotFoundError('This project has no such proposed building.')

function scoreProposal(row: ProjectIntakeRow, session: AuthorizedSession, proposal: BuildingProposal, decision: 'accepted' | 'dismissed') {
  if (!row.traceId || proposal.readingId !== row.jobId) return Promise.resolve()
  return recordDecisionScore({
    organizationId: row.organizationId,
    subject: 'intake_suggestion',
    subjectId: `${proposal.readingId}-${proposal.id}`,
    decision,
    decidedBy: session.userId,
    traceId: row.traceId,
  })
}

export async function decideProposal(
  session: AuthorizedSession,
  projectId: string,
  decision: ProposalDecision
): Promise<IntakeBuildingResponse> {
  await requireProfileWriter(session, projectId)
  const { organizationId } = session
  const found: { proposal?: BuildingProposal } = {}
  const claimed = await changeProposals(organizationId, projectId, (row) => {
    const proposal = row.proposedBuildings.find((candidate) => candidate.id === decision.proposalId)
    found.proposal = proposal
    if (!proposal) return null
    const next = row.proposedBuildings.filter((candidate) => candidate !== proposal)
    return decision.action === 'dismiss' ? { next, dismissed: [dismissedProposal(proposal)] } : { next }
  })
  const decided = found.proposal
  if (!claimed || !decided) throw noSuchProposal()
  if (decision.action === 'dismiss') {
    await scoreProposal(claimed, session, decided, 'dismissed')
    return { buildingId: null, intake: await viewOf(session, claimed) }
  }
  const buildingId = await confirmProposal(session, projectId, claimed, decided).catch(async (error: unknown) => {
    await changeProposals(organizationId, projectId, (row) => ({ next: [...row.proposedBuildings, decided] })).catch(
      (restoring: unknown) => console.warn(`[project-intake] proposal ${decided.id} of ${projectId} could not be restored:`, restoring)
    )
    throw error
  })
  await scoreProposal(claimed, session, decided, 'accepted')
  return { buildingId, intake: await viewOf(session, claimed) }
}

async function confirmProposal(
  session: AuthorizedSession,
  projectId: string,
  row: ProjectIntakeRow,
  proposal: BuildingProposal
): Promise<string> {
  const [lawWithheld, records, documents] = await Promise.all([
    lawWithheldAt(session.organizationId, projectId),
    readSetupRecords(session.organizationId),
    readableDocuments(session.organizationId, projectId),
  ])
  const context = {
    userId: session.userId,
    now: new Date().toISOString(),
    dismissed: row.dismissed,
    readableFiles: new Set(documents.map((document) => document.fileName)),
    record: { needs: { mode: row.mode, dismissed: row.dismissed, records }, records, lawWithheld },
  }
  return writeProfile(session, projectId, (profile) => {
    const planned = planProposalConfirmation(profile, definition, proposal, context)
    if (!planned.ok) throw buildingRefused(planned.refusal)
    return { value: planned.buildingId, before: profile, after: planned.profile, keys: planned.changedKeys }
  })
}

async function screenProposalValues(
  organizationId: string,
  values: readonly RecordValue[],
  readableFiles: ReadonlySet<string>
): Promise<ScreenedProposalValue[]> {
  return Promise.all(
    values.map(async (value): Promise<ScreenedProposalValue> => {
      const key = buildingRelativeKey(value.key)
      const refusal = proposalValueRefusal(value, { definition, readableFiles })
      if (refusal) return { key, held: null, refusal }
      const evidence = await documentEvidence(value.evidence, { organizationId })
      return { key, held: { key, value: value.value, evidence, reason: reasonFromEvidence(evidence) }, refusal: null }
    })
  )
}

export async function proposeIntakeBuilding(
  session: AuthorizedSession,
  projectId: string,
  jobId: string,
  input: { name: string; evidence: RecordValue['evidence']; values: readonly RecordValue[] }
): Promise<InternalIntakeProposeResponse> {
  const { organizationId } = session
  const values = input.values.map((value) => ({
    ...value,
    key: normalizeProfileKey(value.key),
    value: normalizeProfileValue(value.key, value.value),
  }))
  await requireCurrentReading(session, projectId, jobId)
  const [documents, profile] = await Promise.all([readableDocuments(organizationId, projectId), loadProfile(organizationId, projectId)])
  const readableFiles = new Set(documents.map((document) => document.fileName))
  if (!readableFiles.has(input.evidence.fileName)) {
    return { outcome: 'refused', reason: 'unreadable-file', proposalId: null, buildingId: null, values: [] }
  }
  const [evidence, screened] = await Promise.all([
    documentEvidence(input.evidence, { organizationId }),
    screenProposalValues(organizationId, values, readableFiles),
  ])
  const buildings = buildingsOf(profile, definition)
  const planned: { result?: InternalIntakeProposeResponse } = {}
  await changeProposals(organizationId, projectId, (row) => {
    if (!isBeingRead(row) || row.jobId !== jobId) throw staleReading()
    const plan = planProposal(row.proposedBuildings, buildings, row.dismissed, { name: input.name, evidence, values: screened }, {
      readingId: jobId,
      newId: () => `proposal-${randomUUID()}`,
    })
    planned.result = plan.result
    return plan.result.outcome === 'refused' ? null : { next: plan.proposals }
  })
  if (!planned.result) throw proposalsChanged()
  return planned.result
}
