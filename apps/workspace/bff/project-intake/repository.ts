import 'server-only'
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { projectIntakes, type NewProjectIntakeRow, type ProjectIntakeRow } from '@/lib/db/schema/project-intakes'
import { withTenant } from '@/lib/db/tenant-context'
import { geocodeResultSchema } from '@/lib/geocoding/types'
import {
  buildingProposalSchema,
  closingIntentSchema,
  dismissedValueSchema,
  documentReadSchema,
  intakeCountsSchema,
  type BuildingProposal,
  SETUP_STEPS,
  type DismissedValue,
  type DocumentRead,
  type IntakeCounts,
  type IntakeStatus,
  type SetupStep,
} from './types'

export type { NewProjectIntakeRow, ProjectIntakeRow }

export const MAX_OPEN_INTAKE_LOOKUP = 100

export const MAX_DISMISSED_VALUES = 500

const { status, mode, jobId, finishedAt } = projectIntakes

const finishedButWorking = and(eq(status, 'completed'), eq(mode, 'active'))

/** A finished setup stays finished: a later reading of a working project shows only in its job, which has not ended. */
const readingRuns = or(eq(status, 'reading'), and(finishedButWorking, isNotNull(jobId), isNull(finishedAt)))

const readingMayStart = or(
  inArray(status, ['waiting', 'ready', 'failed']),
  and(finishedButWorking, or(isNull(jobId), isNotNull(finishedAt)))
)

const takesLaterFiles = or(ne(status, 'completed'), eq(mode, 'active'))

const unlessFinished = (next: Exclude<IntakeStatus, 'completed'>) =>
  sql<IntakeStatus>`CASE WHEN ${status} = 'completed' THEN ${status} ELSE ${next} END`

const lenientArray = <T extends z.ZodType>(item: T) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items.flatMap((entry) => {
        const parsed = item.safeParse(entry)
        return parsed.success ? [parsed.data as z.infer<T>] : []
      })
    )

const documentsReadColumn = lenientArray(documentReadSchema)
const dismissedColumn = lenientArray(dismissedValueSchema)
const readingFilesColumn = lenientArray(z.string().min(1).max(512))
const proposedBuildingsColumn = lenientArray(buildingProposalSchema)

function toRow(row: ProjectIntakeRow): ProjectIntakeRow {
  return {
    ...row,
    location: geocodeResultSchema.nullable().catch(null).parse(row.location ?? null),
    closing: closingIntentSchema.nullable().catch(null).parse(row.closing ?? null),
    counts: intakeCountsSchema.nullable().catch(null).parse(row.counts ?? null),
    documentsRead: documentsReadColumn.parse(row.documentsRead),
    dismissed: dismissedColumn.parse(row.dismissed),
    readingFiles: readingFilesColumn.parse(row.readingFiles),
    proposedBuildings: proposedBuildingsColumn.parse(row.proposedBuildings),
    setupStep: z.enum(SETUP_STEPS).nullable().catch(null).parse(row.setupStep ?? null),
  }
}

const first = (rows: ProjectIntakeRow[]): ProjectIntakeRow | null => (rows[0] ? toRow(rows[0]) : null)

const ofProject = (organizationId: string, projectId: string) =>
  and(eq(projectIntakes.organizationId, organizationId), eq(projectIntakes.projectId, projectId))

export async function insertProjectIntake(executor: DbExecutor, row: NewProjectIntakeRow): Promise<ProjectIntakeRow> {
  const [inserted] = await executor.insert(projectIntakes).values(row).returning()
  return toRow(inserted)
}

export async function findProjectIntake(organizationId: string, projectId: string): Promise<ProjectIntakeRow | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb().select().from(projectIntakes).where(ofProject(organizationId, projectId)).limit(1)
  )
  return first(rows)
}

export async function findProjectIntakeByJobId(organizationId: string, jobId: string): Promise<ProjectIntakeRow | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(projectIntakes)
      .where(and(eq(projectIntakes.organizationId, organizationId), eq(projectIntakes.jobId, jobId)))
      .limit(1)
  )
  return first(rows)
}

export interface OpenIntake {
  projectId: string
  setupStep: SetupStep | null
}

export async function listProjectIdsTakingFiles(organizationId: string, projectIds: readonly string[]): Promise<string[]> {
  const asked = [...new Set(projectIds)].slice(0, MAX_OPEN_INTAKE_LOOKUP)
  if (asked.length === 0) return []
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ projectId: projectIntakes.projectId })
      .from(projectIntakes)
      .where(and(eq(projectIntakes.organizationId, organizationId), inArray(projectIntakes.projectId, asked), takesLaterFiles))
      .limit(asked.length)
  )
  return rows.map((row) => row.projectId)
}

export async function listOpenIntakes(organizationId: string, projectIds: readonly string[]): Promise<OpenIntake[]> {
  const asked = [...new Set(projectIds)].slice(0, MAX_OPEN_INTAKE_LOOKUP)
  if (asked.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select({ projectId: projectIntakes.projectId, setupStep: projectIntakes.setupStep })
      .from(projectIntakes)
      .where(
        and(
          eq(projectIntakes.organizationId, organizationId),
          inArray(projectIntakes.projectId, asked),
          ne(projectIntakes.status, 'completed')
        )
      )
      .limit(asked.length)
  )
}

export interface IntakeReadingClaim {
  jobId: string
  requestedBy: string
  forgetRead: boolean
  now: Date
}

export async function claimIntakeReading(
  organizationId: string,
  projectId: string,
  claim: IntakeReadingClaim
): Promise<ProjectIntakeRow | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectIntakes)
      .set({
        status: unlessFinished('reading'),
        jobId: claim.jobId,
        requestedBy: claim.requestedBy,
        traceId: null,
        rerunRequested: false,
        startedAt: claim.now,
        finishedAt: null,
        updatedAt: claim.now,
        readingFiles: [],
        ...(claim.forgetRead ? { documentsRead: [] } : {}),
      })
      .where(and(ofProject(organizationId, projectId), readingMayStart))
      .returning()
  )
  return first(rows)
}

export async function requestIntakeRerun(organizationId: string, projectId: string): Promise<ProjectIntakeRow | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectIntakes)
      .set({ rerunRequested: true, updatedAt: new Date() })
      .where(and(ofProject(organizationId, projectId), readingRuns))
      .returning()
  )
  return first(rows)
}

export async function setIntakeSetupStep(
  organizationId: string,
  projectId: string,
  step: SetupStep
): Promise<ProjectIntakeRow | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectIntakes)
      .set({ setupStep: step, updatedAt: new Date() })
      .where(ofProject(organizationId, projectId))
      .returning()
  )
  return first(rows)
}

export async function setIntakeReadingFiles(
  organizationId: string,
  projectId: string,
  jobId: string,
  fileNames: readonly string[]
): Promise<ProjectIntakeRow | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectIntakes)
      .set({ readingFiles: [...fileNames], updatedAt: new Date() })
      .where(
        and(ofProject(organizationId, projectId), eq(projectIntakes.jobId, jobId), readingRuns)
      )
      .returning()
  )
  return first(rows)
}

export interface IntakeReadingEnd {
  status: 'ready' | 'failed'
  now: Date
  documentsRead?: DocumentRead[]
  counts?: IntakeCounts
  summary?: string | null
  traceId?: string | null
}

export async function endIntakeReading(
  organizationId: string,
  projectId: string,
  jobId: string,
  end: IntakeReadingEnd
): Promise<ProjectIntakeRow | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectIntakes)
      .set({
        status: unlessFinished(end.status),
        finishedAt: end.now,
        updatedAt: end.now,
        ...(end.documentsRead ? { documentsRead: end.documentsRead } : {}),
        ...(end.counts ? { counts: end.counts } : {}),
        ...(end.summary !== undefined ? { summary: end.summary } : {}),
        ...(end.traceId !== undefined ? { traceId: end.traceId } : {}),
      })
      .where(
        and(ofProject(organizationId, projectId), eq(projectIntakes.jobId, jobId), readingRuns)
      )
      .returning()
  )
  return first(rows)
}

export interface StoredProposals {
  row: ProjectIntakeRow
  stored: unknown
}

export async function findIntakeProposals(organizationId: string, projectId: string): Promise<StoredProposals | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb().select().from(projectIntakes).where(ofProject(organizationId, projectId)).limit(1)
  )
  return rows[0] ? { row: toRow(rows[0]), stored: rows[0].proposedBuildings } : null
}

export interface ProposalsChange {
  expected: unknown
  next: readonly BuildingProposal[]
  dismissed?: readonly DismissedValue[]
}

function keptDismissed(values: readonly DismissedValue[]) {
  const appended = sql`${projectIntakes.dismissed} || ${JSON.stringify(values)}::jsonb`
  return sql`(
    SELECT coalesce(jsonb_agg(entry ORDER BY position), '[]'::jsonb)
    FROM jsonb_array_elements(${appended}) WITH ORDINALITY AS item(entry, position)
    WHERE position > jsonb_array_length(${appended}) - ${MAX_DISMISSED_VALUES}
  )`
}

export async function replaceIntakeProposals(
  organizationId: string,
  projectId: string,
  change: ProposalsChange
): Promise<ProjectIntakeRow | null> {
  const dismissed = change.dismissed && change.dismissed.length > 0 ? { dismissed: keptDismissed(change.dismissed) } : {}
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectIntakes)
      .set({ proposedBuildings: sql`${JSON.stringify(change.next)}::jsonb`, ...dismissed, updatedAt: new Date() })
      .where(
        and(
          ofProject(organizationId, projectId),
          sql`${projectIntakes.proposedBuildings} = ${JSON.stringify(change.expected)}::jsonb`
        )
      )
      .returning()
  )
  return first(rows)
}

export async function addIntakeDismissed(
  organizationId: string,
  projectId: string,
  values: readonly DismissedValue[]
): Promise<ProjectIntakeRow | null> {
  if (values.length === 0) return findProjectIntake(organizationId, projectId)
  const kept = keptDismissed(values)
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectIntakes)
      .set({ dismissed: kept, updatedAt: new Date() })
      .where(ofProject(organizationId, projectId))
      .returning()
  )
  return first(rows)
}

export async function completeProjectIntake(
  organizationId: string,
  projectId: string,
  completedBy: string,
  now: Date
): Promise<ProjectIntakeRow | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectIntakes)
      .set({ status: 'completed', completedAt: now, completedBy, updatedAt: now })
      .where(and(ofProject(organizationId, projectId), ne(projectIntakes.status, 'completed')))
      .returning()
  )
  return first(rows)
}
