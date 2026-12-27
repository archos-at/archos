import 'server-only'
import { pruneInboxItemsOlderThan } from '@/lib/inbox/repository'

const PRUNE_BATCH = 1000
const RETENTION_DAYS = 365

export interface RetentionResult {
  deleted: number
  cutoff: string
}

export async function pruneExpiredInboxItems(now = new Date()): Promise<RetentionResult> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000)
  const deleted = await pruneInboxItemsOlderThan(cutoff, PRUNE_BATCH)
  return { deleted, cutoff: cutoff.toISOString() }
}
