import 'server-only'
import { withSystemReader } from '@/lib/db/tenant-context'
import { declareDocuments } from '@/lib/files/declaration'
import { reconcileWithFiles } from './reconcile-status'
import { listUnsettledDocuments } from './repository/ingest-state'

export const STALE_PENDING_AFTER_MINUTES = 5
export const STALE_PENDING_BATCH = 200

export function leftToTheSweep(documentId: string): (error: unknown) => void {
  return (error) =>
    console.error(`[documents] ${documentId} is stored and was not declared; the sweep of unsettled documents declares it`, error)
}

export interface StalePendingSweepResult {
  checked: number
  organizations: number
  declaredAgain: number
  errors: number
}

export async function reconcileStalePending(now: Date = new Date()): Promise<StalePendingSweepResult> {
  const before = new Date(now.getTime() - STALE_PENDING_AFTER_MINUTES * 60_000)
  const rows = await listUnsettledDocuments(before, STALE_PENDING_BATCH)
  const byOrganization = new Map<string, string[]>()
  for (const row of rows) byOrganization.set(row.organizationId, [...(byOrganization.get(row.organizationId) ?? []), row.id])

  const result: StalePendingSweepResult = { checked: rows.length, organizations: byOrganization.size, declaredAgain: 0, errors: 0 }
  for (const [organizationId, ids] of byOrganization) {
    try {
      await withSystemReader(organizationId, 'ingestion-recovery', async () => {
        const { told } = await reconcileWithFiles(organizationId, ids, 'sweep')
        const unknown = ids.filter((id) => !told.has(id))
        if (unknown.length > 0) result.declaredAgain += (await declareDocuments(organizationId, unknown, { priority: 'bulk' })).length
      })
    } catch (error) {
      console.error('[documents] could not read back unsettled documents of', organizationId, error)
      result.errors += 1
    }
  }
  return result
}
