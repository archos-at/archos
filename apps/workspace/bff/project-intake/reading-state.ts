import type { ProjectIntakeRow } from '@/lib/db/schema/project-intakes'

/** `readingRuns` of the repository, for a row already read. */
export function isBeingRead(row: Pick<ProjectIntakeRow, 'status' | 'mode' | 'jobId' | 'finishedAt'>): boolean {
  if (row.status === 'reading') return true
  return row.status === 'completed' && row.mode === 'active' && row.jobId !== null && row.finishedAt === null
}
