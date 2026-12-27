import 'server-only'
import { captureServer } from '@/lib/analytics/posthog-server'

interface StoredAnswer {
  role: string
  metadata?: Record<string, unknown>
}

function officeNormsCitedBy({ role, metadata }: StoredAnswer): Set<string> {
  const sources: unknown[] = role === 'assistant' && Array.isArray(metadata?.sources) ? metadata.sources : []
  return new Set(
    sources.flatMap((source) => {
      const { shelf, edition_id: editionId } = (source ?? {}) as { shelf?: unknown; edition_id?: unknown }
      return shelf === 'office_shelf' && typeof editionId === 'string' ? [editionId] : []
    }),
  )
}

export function announceCitedOfficeNorms(organizationId: string, projectId: string | null, answers: readonly StoredAnswer[]): void {
  for (const answer of answers) {
    const cited = officeNormsCitedBy(answer)
    if (cited.size === 0) continue
    captureServer({
      event: 'office_norm_cited',
      distinctId: null,
      organizationId,
      properties: { office_norms: cited.size, has_project: projectId !== null },
    })
  }
}
