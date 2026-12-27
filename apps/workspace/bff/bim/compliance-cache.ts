import type { BimMissingTotal, BimReadingSummary } from './reading-summary'
import type { BimSubjectReadings } from './reading-types'

export interface CachedCompliance {
  compliance: BimSubjectReadings[]
  complianceSummary: BimReadingSummary
  complianceShoppingList: BimMissingTotal[]
  truncated: boolean
}

interface Entry {
  value: CachedCompliance
  storedAt: number
}

const MAX_ENTRIES = 64
const TTL_MS = 60 * 60 * 1000

const cache = new Map<string, Entry>()

export interface ComplianceCacheModel {
  id: string
  updatedAt: Date
}

const key = (model: ComplianceCacheModel): string => `${model.id}|${model.updatedAt.getTime()}`

export function readComplianceCache(
  model: ComplianceCacheModel,
  now: number = Date.now()
): CachedCompliance | null {
  const id = key(model)
  const entry = cache.get(id)
  if (!entry) return null
  if (now - entry.storedAt > TTL_MS) {
    cache.delete(id)
    return null
  }
  cache.delete(id)
  cache.set(id, entry)
  return entry.value
}

export function writeComplianceCache(
  model: ComplianceCacheModel,
  value: CachedCompliance,
  now: number = Date.now()
): void {
  const id = key(model)
  cache.delete(id)
  cache.set(id, { value, storedAt: now })
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next()
    if (oldest.done) break
    cache.delete(oldest.value)
  }
}

export function clearComplianceCache(): void {
  cache.clear()
}
