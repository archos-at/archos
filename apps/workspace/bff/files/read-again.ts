import 'server-only'
import type { Document } from '../db/schema/documents'
import { ingestAllowanceSpent } from '../budgets/ingest-allowance'
import { withSystemReader } from '../db/tenant-context'
import { isHeldAtRest } from '../documents/document-reader'
import { IN_FLIGHT_DOCUMENT_STATUSES } from '../documents/document-status'
import { markForRescreening } from '../documents/repository'
import { listDeclarableDocuments, organizationsOfDocuments } from '../documents/repository/ingest-state'
import { documentShelf } from '../documents/shelf'
import { publishShelfChanged } from '../documents/shelf-live'
import { declareDocuments, readAgainPlans, type Declaring, type ReadAgainPlan, type ReadAgainWay } from './declaration'

export const READ_AGAIN_AT_ONCE = 100

export const READ_AGAIN_BY_THE_OPERATOR: Declaring = { readAgain: true, priority: 'bulk' }

export type ReadAgainSkip = Exclude<ReadAgainWay, 'reads' | 'quarantined'> | 'being_read' | 'allowance_spent' | 'changed'

type Taken = 'declared' | 'would_declare' | 'rechecking' | 'would_recheck'

export type ReadAgain =
  | { id: string; outcome: 'not_found' }
  | { id: string; outcome: Taken; organizationId: string; status: string }
  | { id: string; outcome: 'skipped'; organizationId: string; status: string; reason: ReadAgainSkip }

function skipOf(plan: ReadAgainPlan, allowanceSpent: boolean): ReadAgainSkip | null {
  if (plan.way === 'no_file' || plan.way === 'kept') return plan.way
  if (IN_FLIGHT_DOCUMENT_STATUSES.has(plan.status)) return 'being_read'
  return allowanceSpent ? 'allowance_spent' : null
}

function takenAs(plan: ReadAgainPlan, apply: boolean): Taken {
  if (plan.way === 'quarantined') return apply ? 'rechecking' : 'would_recheck'
  return apply ? 'declared' : 'would_declare'
}

async function markedForRecheck(organizationId: string, document: Document): Promise<boolean> {
  if (!isHeldAtRest(document) || !document.contentHash) return false
  if (!(await markForRescreening(document.id, organizationId, document.contentHash))) return false
  publishShelfChanged(organizationId, documentShelf(document))
  return true
}

async function readAgainIn(organizationId: string, documentIds: readonly string[], apply: boolean): Promise<Map<string, ReadAgain>> {
  return withSystemReader(organizationId, 'ingestion-recovery', async () => {
    const plans = await readAgainPlans(organizationId, documentIds)
    const reading = [...plans.values()].some((plan) => skipOf(plan, false) === null)
    const spent = reading && (await ingestAllowanceSpent(organizationId))
    const answers = new Map<string, ReadAgain>()
    for (const [id, plan] of plans) {
      const reason = skipOf(plan, spent)
      answers.set(
        id,
        reason
          ? { id, outcome: 'skipped', organizationId, status: plan.status, reason }
          : { id, outcome: takenAs(plan, apply), organizationId, status: plan.status }
      )
    }
    if (!apply) return answers
    const rechecked = [...answers.values()].filter((answer) => answer.outcome === 'rechecking').map((answer) => answer.id)
    for (const { document } of rechecked.length > 0 ? await listDeclarableDocuments(organizationId, rechecked) : []) {
      if (!(await markedForRecheck(organizationId, document))) {
        answers.set(document.id, { id: document.id, outcome: 'skipped', organizationId, status: document.status, reason: 'changed' })
      }
    }
    const declared = [...answers.values()].filter((answer) => answer.outcome === 'declared' || answer.outcome === 'rechecking').map((answer) => answer.id)
    if (declared.length === 0) return answers
    await declareDocuments(organizationId, declared, READ_AGAIN_BY_THE_OPERATOR)
    for (const { document } of await listDeclarableDocuments(organizationId, declared)) {
      const answer = answers.get(document.id)
      if (answer && answer.outcome !== 'not_found') answers.set(document.id, { ...answer, status: document.status })
    }
    return answers
  })
}

export async function readDocumentsAgain(documentIds: readonly string[], options: { apply: boolean }): Promise<ReadAgain[]> {
  const named = [...new Set(documentIds)]
  const organizationOf = await organizationsOfDocuments(named, 'the operator reads named documents again: finding the organization of each')
  const byOrganization = new Map<string, string[]>()
  for (const id of named) {
    const organizationId = organizationOf.get(id)
    if (organizationId) byOrganization.set(organizationId, [...(byOrganization.get(organizationId) ?? []), id])
  }
  const answers = new Map<string, ReadAgain>()
  for (const [organizationId, ids] of byOrganization) {
    for (const [id, answer] of await readAgainIn(organizationId, ids, options.apply)) answers.set(id, answer)
  }
  return named.map((id) => answers.get(id) ?? { id, outcome: 'not_found' })
}
