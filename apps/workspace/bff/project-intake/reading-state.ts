import 'server-only'
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { projectIntakes, type ProjectIntakeRow } from '@/lib/db/schema/project-intakes'
import type { IntakeStatus } from './types'

const { status, mode, jobId, finishedAt } = projectIntakes

const finishedButWorking = and(eq(status, 'completed'), eq(mode, 'active'))

/** A finished setup stays finished: a later reading of a working project shows only in its job, which has not ended. */
export const readingRuns = or(eq(status, 'reading'), and(finishedButWorking, isNotNull(jobId), isNull(finishedAt)))

export const readingMayStart = or(
  inArray(status, ['waiting', 'ready', 'failed']),
  and(finishedButWorking, or(isNull(jobId), isNotNull(finishedAt)))
)

export const takesLaterFiles = or(ne(status, 'completed'), eq(mode, 'active'))

export const unlessFinished = (next: Exclude<IntakeStatus, 'completed'>) =>
  sql<IntakeStatus>`CASE WHEN ${status} = 'completed' THEN ${status} ELSE ${next} END`

export function isBeingRead(row: Pick<ProjectIntakeRow, 'status' | 'mode' | 'jobId' | 'finishedAt'>): boolean {
  if (row.status === 'reading') return true
  return row.status === 'completed' && row.mode === 'active' && row.jobId !== null && row.finishedAt === null
}
