import type { ProjectMemoryItem } from '@/lib/db/schema/project-memory'

const SHOWN = 2

export interface MemoryGlance {
  count: number
  toReview: number
  shown: Pick<ProjectMemoryItem, 'id' | 'content' | 'pinned'>[]
}

export function memoryGlanceOf(notes: readonly Pick<ProjectMemoryItem, 'id' | 'content' | 'pinned' | 'verification'>[]): MemoryGlance {
  return {
    count: notes.length,
    toReview: notes.filter((note) => note.verification === 'unverified').length,
    shown: [...notes]
      .sort((a, b) => Number(b.pinned) - Number(a.pinned))
      .slice(0, SHOWN)
      .map(({ id, content, pinned }) => ({ id, content, pinned })),
  }
}
