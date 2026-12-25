import 'server-only'
import type { DocumentMetadata } from '@/lib/documents/reconcile-status'
import { heldAmong } from '@/lib/base-knowledge/text-guard'
import { toSearchFacets } from './facets'
import { upsertSearchFacets } from './facets-repository'
import { replacedFactsOf } from './replaced-facts'

export interface DocumentReading {
  documentId: string
  metadata: DocumentMetadata | null
  superseded: boolean
}

export async function projectReadings(organizationId: string, readings: readonly DocumentReading[]): Promise<number> {
  const held = await heldAmong(organizationId, readings.map((reading) => reading.documentId))
  const shown = readings.filter((reading) => !held.has(reading.documentId))
  const replacedFacts = await replacedFactsOf(organizationId, shown.map((reading) => reading.documentId))
  const rows = shown.flatMap((reading) => {
    const row = toSearchFacets(
      { documentId: reading.documentId, organizationId, superseded: reading.superseded, replacedFacts: replacedFacts.get(reading.documentId) },
      reading.metadata
    )
    return row ? [row] : []
  })
  return upsertSearchFacets(organizationId, rows)
}
