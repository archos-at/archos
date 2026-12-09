import type { Document } from '@/lib/db/schema/documents'

export const personFactKey = { tags: 'personTags', topics: 'personTopics', supersededBy: 'supersededBy' } as const
export const personFactKeys = Object.values(personFactKey)

export interface PersonFacts {
  tags: string[] | null
  topics: string[] | null
  supersededBy: string | null
}

function words(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : null
}

export function personFactsOf(row: Pick<Document, 'metadata'>): PersonFacts {
  const metadata = row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata) ? (row.metadata as Record<string, unknown>) : {}
  const supersededBy = metadata[personFactKey.supersededBy]
  return {
    tags: words(metadata[personFactKey.tags]),
    topics: words(metadata[personFactKey.topics]),
    supersededBy: typeof supersededBy === 'string' && supersededBy.length > 0 ? supersededBy : null,
  }
}
