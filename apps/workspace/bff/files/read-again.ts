import 'server-only'
import { ingestAllowanceSpent } from '../budgets/ingest-allowance'
import { withSystemReader } from '../db/tenant-context'
import { IN_FLIGHT_DOCUMENT_STATUSES } from '../documents/document-status'
import { listDeclarableDocuments, organizationsOfDocuments } from '../documents/repository/ingest-state'
import { declareDocuments, readAgainPlans, type Declaring, type ReadAgainPlan, type ReadAgainWay } from './declaration'

export const READ_AGAIN_AT_ONCE = 100

export const READ_AGAIN_BY_THE_OPERATOR: Declaring = { readAgain: true, priority: 'bulk' }

export type ReadAgainSkip = Exclude<ReadAgainWay, 'reads'> | 'being_read' | 'allowance_spent'

export type ReadAgain =
  | { id: string; outcome: 'not_found' }
  | { id: string; outcome: 'declared' | 'would_declare'; organizationId: string; status: string }
  | { id: string; outcome: 'skipped'; organizationId: string; status: string; reason: ReadAgainSkip }

function skipOf(plan: ReadAgainPlan, allowanceSpent: boolean): ReadAgainSkip | null {
  if (plan.way !== 'reads') return plan.way
  if (IN_FLIGHT_DOCUMENT_STATUSES.has(plan.status)) return 'being_read'
  return allowanceSpent ? 'allowance_spent' : null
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
          : { id, outcome: apply ? 'declared' : 'would_declare', organizationId, status: plan.status }
      )
    }
    const declared = [...answers.values()].filter((answer) => answer.outcome === 'declared').map((answer) => answer.id)
    if (declared.length === 0) return answers
    await declareDocuments(organizationId, declared, READ_AGAIN_BY_THE_OPERATOR)
    for (const { document } of await listDeclarableDocuments(organizationId, declared)) {
      answers.set(document.id, { id: document.id, outcome: 'declared', organizationId, status: document.status })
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
