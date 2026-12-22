import 'server-only'
import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { GroundingSnapshot } from '@/lib/tasks/grounding'
import { newerThanSnapshot, pinnedSnapshot, snapshotOf as groundingSnapshotOf, type NewerVersion } from '@/lib/tasks/grounding-store'
import { OFFICE_TIME_ZONE, calendarDayIn, formatShortDay } from '@/lib/format'
import type { TaskDefinition } from '@/lib/db/schema/task-model'
import * as repository from '@/lib/tasks/repository'
import { memberBasisReader, readableBasis } from '@/lib/tasks/basis-access'

export function runTitle(title: string, basis: GroundingSnapshot | null): string {
  const from = basis?.pinnedFrom
  if (!from) return title
  return `${title} · Fassungen vom ${formatShortDay(calendarDayIn(OFFICE_TIME_ZONE, new Date(from.runAt)), 'de')}`
}

export interface PinnedBasis {
  snapshot: GroundingSnapshot | null
  newer: NewerVersion[]
  filesChosen: boolean
}

export async function pinnedBasis(definition: TaskDefinition, fromRunId: string | undefined): Promise<PinnedBasis> {
  if (!fromRunId) throw new UnprocessableError('Running a task exactly as before names the run to repeat.')
  const from = await repository.findRunInProject(fromRunId, definition.projectId, definition.organizationId)
  if (!from || from.definitionId !== definition.id) throw new NotFoundError('Run not found.')
  const read = from.plan.groundingSnapshot ?? null
  if (!read) return { snapshot: null, newer: [], filesChosen: false }
  const readable = await readableBasis(memberBasisReader(definition.organizationId, definition.requesterUserId, definition.projectId), [read])
  const snapshot = pinnedSnapshot(read, readable, { runId: from.id, runAt: from.createdAt.toISOString() })
  return { snapshot, newer: newerThanSnapshot(snapshot, readable), filesChosen: read.documents.length > 0 }
}

export async function currentBasis(definition: TaskDefinition): Promise<GroundingSnapshot | null> {
  const grounding = definition.plan.grounding
  if (!grounding) return null
  const readable = await readableBasis(memberBasisReader(definition.organizationId, definition.requesterUserId, definition.projectId), [grounding])
  return groundingSnapshotOf(grounding, readable)
}
