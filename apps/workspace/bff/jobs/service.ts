import 'server-only'
import { randomUUID } from 'node:crypto'
import { captureServer } from '@/lib/analytics/posthog-server'
import { requireProjectAccess } from '@/lib/authz/projects'
import { FEATURE_FLAGS, requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { memberReader } from '@/lib/documents/visibility'
import { normalizeGrounding, type GroundingSnapshot, type RunTaskBody, type TaskGrounding } from '@/lib/tasks/grounding'
import {
  groundingBlock,
  groundingDocumentIds,
  groundingViewOf,
  planDocumentsOf,
  readableDocuments,
  requireGroundingReadable,
  newerThanSnapshot,
  pinnedSnapshot,
  type NewerVersion,
  snapshotOf as groundingSnapshotOf,
  type ReadableDocument,
} from '@/lib/tasks/grounding-store'
import { insertConversation } from '@/lib/conversations/repository'
import { findProjectInOrg } from '@/lib/projects/repository'
import { isProjectClosed, runsOnSchedule, SCHEDULE_SKIPPED_BECAUSE } from '@/lib/projects/project-status'
import type { PlanDocuments } from '@/lib/runs/plan-documents'
import { isOrgFeatureEnabled } from '@/lib/workos/feature-flags'
import { submitBackgroundRun } from './background-run'
import { resolveRunContext } from './run-context'
import { resolvePinnedRequesterSession } from '@/lib/auth/pinned-session'
import { OFFICE_TIME_ZONE, calendarDayIn, formatShortDay } from '@/lib/format'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { JobOutput } from '@/lib/db/schema/jobs'
import type { DefinitionTrigger, TaskDefinition, TaskRun, TaskRunTrigger } from '@/lib/db/schema/task-model'
import { resolveSkillSnapshot } from '@/lib/skills/service'
import { snapshotOf, type SkillSnapshot } from '@/lib/skills/types'
import { canonicalSkillName } from '@/lib/skills/legacy-names'
import { nextOccurrence, validateCron, validateDueAt, minIntervalMinutesFromEnv } from './schedule'
import { JobSubmitError, JobSubmitSkippedError, type JobPriority } from './backend-client'
import * as repository from '@/lib/tasks/repository'
import { dropScheduledRun, syncScheduledRun } from '@/lib/scheduling/scheduled-runs'
import { requireMaySeeSubject } from '@/lib/tasks/subject-access'
import { decodeCursorParam, previousDecisionsBlock, toTaskRunViews } from '@/lib/tasks/service'
import type { TaskListQuery, TaskPage, TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { encodeDocumentListCursor } from '@/lib/documents/list-cursor'
import { taskThreadConversationId } from '@/lib/tasks/task-thread'
import { isActiveTaskRunStatus, submittedRunStatus } from '@/lib/tasks/task-vocabulary'
import { createRunMessage } from '@/lib/runs/service'
import {
  AGENT_RUN_INPUT_MAX_CHARS,
  emptySkillSnapshot,
  withAlwaysOnSources,
  type CreateJobInput,
  type PatchJobInput,
} from './types'

function assertJobsFeatureOn(session: AuthorizedSession): void {
  if (requireAutomationEnabled(session)) {
    throw new ForbiddenError('Tasks are disabled.')
  }
}

type Readable = Map<string, ReadableDocument>

function toTaskView(definition: TaskDefinition, readable: Readable = new Map()): TaskView {
  const skill = definition.plan.skill
  return {
    id: definition.id,
    projectId: definition.projectId,
    name: definition.title,
    prompt: definition.plan.prompt,
    skillName: skill && skill.name ? skill.name : null,
    output: 'chat',
    dataSources: definition.plan.dataSources,
    enabled: definition.enabled,
    scheduleCron: definition.scheduleCron,
    scheduleTimezone: definition.scheduleTimezone,
    dueAt: definition.dueAt?.toISOString() ?? null,
    nextRunAt: definition.nextRunAt?.toISOString() ?? null,
    lastRunAt: definition.lastRunAt?.toISOString() ?? null,
    createdBy: definition.requesterUserId,
    createdAt: definition.createdAt.toISOString(),
    updatedAt: definition.updatedAt.toISOString(),
    grounding: groundingViewOf(definition.plan.grounding, readable),
    pinnedAt: definition.pinnedAt?.toISOString() ?? null,
    templateId: definition.plan.templateId ?? null,
  }
}

function readableFor(organizationId: string, userId: string, groundings: (TaskGrounding | null | undefined)[]): Promise<Readable> {
  return readableDocuments(organizationId, memberReader(userId), groundings.flatMap(groundingDocumentIds))
}

async function checkedGrounding(
  session: AuthorizedSession,
  projectId: string,
  input: TaskGrounding | null | undefined,
): Promise<{ grounding: TaskGrounding | null; readable: Readable }> {
  const grounding = normalizeGrounding(input)
  if (!grounding) return { grounding: null, readable: new Map() }
  const readable = await readableFor(session.organizationId, session.userId, [grounding])
  requireGroundingReadable(grounding, readable, projectId)
  return { grounding, readable }
}

async function taskViewFor(session: AuthorizedSession, definition: TaskDefinition): Promise<TaskView> {
  return toTaskView(definition, await readableFor(session.organizationId, session.userId, [definition.plan.grounding]))
}

async function resolveAttachedSkill(
  skillName: string | null | undefined,
  organizationId: string,
  reach: { userId: string; projectId: string },
): Promise<{ skillName: string | null; skillSnapshot: SkillSnapshot }> {
  if (skillName == null || skillName === '') {
    return { skillName: null, skillSnapshot: emptySkillSnapshot() }
  }
  const snapshot = await resolveSkillSnapshot(skillName, organizationId, reach)
  return { skillName: snapshot.name, skillSnapshot: snapshotOf(snapshot) }
}

function computeNextRunAt(
  scheduleCron: string | null,
  timezone: string,
  enabled: boolean,
): Date | null {
  if (!scheduleCron) return null
  const next = nextOccurrence(scheduleCron, timezone, new Date())
  return enabled ? next : null
}

function resolveScheduleInputs(
  scheduleCron: string | null,
  scheduleTimezone: string,
  dueAt: Date | null,
  enabled: boolean,
): { nextRunAt: Date | null } {
  if (scheduleCron) {
    validateCron(scheduleCron, scheduleTimezone, minIntervalMinutesFromEnv())
    return { nextRunAt: computeNextRunAt(scheduleCron, scheduleTimezone, enabled) }
  }
  if (dueAt) {
    validateDueAt(dueAt)
    return { nextRunAt: enabled ? dueAt : null }
  }
  return { nextRunAt: null }
}

function triggerFor(scheduleCron: string | null, dueAt: Date | null): DefinitionTrigger {
  if (scheduleCron) return 'schedule'
  if (dueAt) return 'once'
  return 'manual'
}

async function requireDefinitionAccess(
  session: AuthorizedSession,
  projectId: string,
  recurring: boolean,
): Promise<void> {
  await requireProjectAccess(session, projectId, 'project:edit')
  if (recurring) {
    await requireProjectAccess(session, projectId, 'project:skills:manage')
  }
}

export async function listJobs(
  session: AuthorizedSession,
  projectId: string,
  query: TaskListQuery,
): Promise<TaskPage> {
  assertJobsFeatureOn(session)
  await requireProjectAccess(session, projectId, 'project:view')
  const page = await repository.listDefinitionPage(projectId, session.organizationId, {
    limit: query.limit,
    cursor: decodeCursorParam(query.cursor),
  })
  const readable = await readableFor(
    session.organizationId,
    session.userId,
    page.rows.map((row) => row.plan.grounding),
  )
  return {
    tasks: page.rows.map((row) => toTaskView(row, readable)),
    nextCursor: page.next ? encodeDocumentListCursor(page.next) : null,
  }
}

export async function getJob(
  session: AuthorizedSession,
  projectId: string,
  jobId: string,
): Promise<TaskView> {
  assertJobsFeatureOn(session)
  await requireProjectAccess(session, projectId, 'project:view')
  const definition = await repository.findDefinition(jobId, session.organizationId)
  if (!definition || definition.projectId !== projectId) throw new NotFoundError('Task not found.')
  await requireMaySeeSubject(session, projectId, definition, 'Task not found.')
  return taskViewFor(session, definition)
}

export async function createJob(
  session: AuthorizedSession,
  projectId: string,
  input: CreateJobInput,
): Promise<TaskView> {
  assertJobsFeatureOn(session)
  const scheduleCron = input.scheduleCron ?? null
  const dueAt = input.dueAt ?? null
  await requireDefinitionAccess(session, projectId, scheduleCron !== null)

  const scheduleTimezone = input.scheduleTimezone ?? 'UTC'
  const enabled = input.enabled ?? true
  const attached = await resolveAttachedSkill(input.skillName, session.organizationId, {
    userId: session.userId,
    projectId,
  })
  const { nextRunAt } = resolveScheduleInputs(scheduleCron, scheduleTimezone, dueAt, enabled)
  const { grounding, readable } = await checkedGrounding(session, projectId, input.grounding)

  const definition = await repository.insertDefinition({
    projectId,
    organizationId: session.organizationId,
    kind: 'chat',
    title: input.name,
    plan: {
      prompt: input.prompt,
      skill: attached.skillSnapshot,
      dataSources: withAlwaysOnSources(input.dataSources ?? null),
      ...(grounding ? { grounding } : {}),
      ...(input.templateId ? { templateId: input.templateId } : {}),
    },
    requesterUserId: session.userId,
    requesterEmail: session.email,
    trigger: triggerFor(scheduleCron, dueAt),
    enabled,
    scheduleCron,
    scheduleTimezone,
    dueAt,
    nextRunAt,
  })
  await syncScheduledRun(definition)
  return toTaskView(definition, readable)
}

export async function updateJob(
  session: AuthorizedSession,
  projectId: string,
  jobId: string,
  patch: PatchJobInput,
): Promise<TaskView> {
  assertJobsFeatureOn(session)
  const existing = await repository.findDefinition(jobId, session.organizationId)
  if (!existing || existing.projectId !== projectId) throw new NotFoundError('Task not found.')

  const scheduleCron = patch.scheduleCron !== undefined ? patch.scheduleCron : existing.scheduleCron
  const dueAt = patch.dueAt !== undefined ? patch.dueAt : existing.dueAt
  await requireDefinitionAccess(session, projectId, scheduleCron !== null)

  const scheduleTimezone = patch.scheduleTimezone ?? existing.scheduleTimezone
  const enabled = patch.enabled ?? existing.enabled
  const effectiveDueAt = scheduleCron ? null : dueAt
  const { nextRunAt } = resolveScheduleInputs(
    scheduleCron,
    scheduleTimezone,
    effectiveDueAt,
    enabled,
  )

  let plan = existing.plan
  if (patch.name !== undefined || patch.prompt !== undefined || patch.skillName !== undefined || patch.dataSources !== undefined) {
    const attached =
      patch.skillName === undefined
        ? { skillSnapshot: plan.skill }
        : await resolveAttachedSkill(patch.skillName, session.organizationId, {
            userId: session.userId,
            projectId,
          })
    plan = {
      ...plan,
      prompt: patch.prompt ?? plan.prompt,
      skill: attached.skillSnapshot,
      dataSources:
        patch.dataSources !== undefined
          ? withAlwaysOnSources(patch.dataSources)
          : plan.dataSources,
    }
  }

  if (patch.grounding !== undefined) {
    const { grounding } = await checkedGrounding(session, projectId, patch.grounding)
    const { grounding: _dropped, ...rest } = plan
    plan = grounding ? { ...rest, grounding } : rest
  }

  const definition = await repository.updateDefinition(jobId, session.organizationId, {
    title: patch.name,
    plan,
    trigger: triggerFor(scheduleCron, effectiveDueAt),
    enabled,
    scheduleCron,
    scheduleTimezone,
    dueAt: effectiveDueAt,
    nextRunAt,
    updatedAt: new Date(),
  })
  if (!definition) throw new NotFoundError('Task not found.')
  await syncScheduledRun(definition)
  return taskViewFor(session, definition)
}

export async function setJobPinned(
  session: AuthorizedSession,
  projectId: string,
  jobId: string,
  pinned: boolean,
): Promise<TaskView> {
  assertJobsFeatureOn(session)
  await requireProjectAccess(session, projectId, 'project:skills:manage')
  const existing = await repository.findDefinition(jobId, session.organizationId)
  if (!existing || existing.projectId !== projectId) throw new NotFoundError('Task not found.')
  const pinnedAt = pinned ? (existing.pinnedAt ?? new Date()) : null
  const definition = await repository.updateDefinition(jobId, session.organizationId, { pinnedAt })
  if (!definition) throw new NotFoundError('Task not found.')
  if (pinned && !existing.pinnedAt) {
    captureServer({
      event: 'task_pinned',
      distinctId: session.userId,
      organizationId: session.organizationId,
      properties: { job_id: jobId },
    })
  }
  return taskViewFor(session, definition)
}

export async function deleteJob(
  session: AuthorizedSession,
  projectId: string,
  jobId: string,
): Promise<{ deleted: true }> {
  assertJobsFeatureOn(session)
  const existing = await repository.findDefinition(jobId, session.organizationId)
  if (!existing || existing.projectId !== projectId) throw new NotFoundError('Task not found.')
  await requireDefinitionAccess(session, projectId, existing.scheduleCron !== null)

  await repository.deleteDefinition(jobId, session.organizationId)
  await dropScheduledRun(existing)
  return { deleted: true }
}

export async function runJobNow(
  session: AuthorizedSession,
  projectId: string,
  jobId: string,
  body: RunTaskBody = { mode: 'latest' },
): Promise<{ run: TaskRunView }> {
  assertJobsFeatureOn(session)
  await requireProjectAccess(session, projectId, 'project:skills:manage')

  const definition = await repository.findDefinition(jobId, session.organizationId)
  if (!definition || definition.projectId !== projectId) throw new NotFoundError('Task not found.')
  if (!definition.enabled) throw new ConflictError('This task is disabled.')
  const pinned = body.mode === 'exact' ? await pinnedBasis(definition, body.fromRunId) : undefined
  const run = await fireJob(definition, 'manual', session.userId, pinned)
  const [view] = await toTaskRunViews(session.organizationId, [run])
  return { run: view }
}

function runTitle(title: string, basis: GroundingSnapshot | null): string {
  const from = basis?.pinnedFrom
  if (!from) return title
  return `${title} · Fassungen vom ${formatShortDay(calendarDayIn(OFFICE_TIME_ZONE, new Date(from.runAt)), 'de')}`
}

interface PinnedBasis {
  snapshot: GroundingSnapshot | null
  newer: NewerVersion[]
}

async function pinnedBasis(definition: TaskDefinition, fromRunId: string | undefined): Promise<PinnedBasis> {
  if (!fromRunId) throw new UnprocessableError('Running a task exactly as before names the run to repeat.')
  const from = await repository.findRunInProject(fromRunId, definition.projectId, definition.organizationId)
  if (!from || from.definitionId !== definition.id) throw new NotFoundError('Run not found.')
  const read = from.plan.groundingSnapshot ?? null
  if (!read) return { snapshot: null, newer: [] }
  const readable = await readableFor(definition.organizationId, definition.requesterUserId, [read])
  const snapshot = pinnedSnapshot(read, readable, { runId: from.id, runAt: from.createdAt.toISOString() })
  return { snapshot, newer: newerThanSnapshot(snapshot, readable) }
}

async function currentBasis(definition: TaskDefinition): Promise<GroundingSnapshot | null> {
  const grounding = definition.plan.grounding
  if (!grounding) return null
  const readable = await readableFor(definition.organizationId, definition.requesterUserId, [grounding])
  return groundingSnapshotOf(grounding, readable)
}

export interface FirePromptInput {
  prompt: string
  skillName?: string | null
}

export function buildFirePrompt({ prompt, skillName }: FirePromptInput): string {
  const text = prompt.trim()
  if (!skillName) return text
  const first = text.match(/^\/(\S+)/)?.[1]
  if (first !== undefined && canonicalSkillName(first) === canonicalSkillName(skillName)) return text
  return `/${skillName} ${text}`
}

export interface AgentRunSpec {
  organizationId: string
  projectId: string
  userId: string
  ownerEmail: string | null
  title: string | null
  prompt: string
  skillSnapshot: SkillSnapshot | null
  output: JobOutput
  dataSources: string[] | null
  runId: string
  conversationId: string | null
  clarifierResult?: string | null
  documents?: PlanDocuments | null
  priority?: JobPriority
}

export interface SubmittedAgentRun {
  backendJobId: string
  conversationId: string | null
  runMessageId: string | null
  queued: boolean
}

export async function submitAgentRun(spec: AgentRunSpec): Promise<SubmittedAgentRun> {
  if (spec.prompt.length > AGENT_RUN_INPUT_MAX_CHARS) {
    throw new JobSubmitError(
      `The run's prompt is ${spec.prompt.length} characters; a run accepts at most ${AGENT_RUN_INPUT_MAX_CHARS}`,
      422,
    )
  }
  const { organizationId, projectId, userId } = spec
  const subject = { organizationId, projectId, userId }
  const conversationId = spec.conversationId
  const session = await resolvePinnedRequesterSession({ userId, email: spec.ownerEmail, organizationId })
  if (!session) throw new JobSubmitSkippedError('The requester is no longer a member of the organization', null)
  const context = await resolveRunContext(subject, spec.prompt, { kind: 'run', session, conversationId })

  const { jobId, queued } = await submitBackgroundRun({
    subject,
    ownerEmail: spec.ownerEmail,
    prompt: spec.prompt,
    skills: spec.skillSnapshot ? [spec.skillSnapshot.name] : [],
    output: spec.output,
    conversationId,
    runId: spec.runId,
    clarifierResult: spec.clarifierResult,
    documents: spec.documents,
    dataSources: withAlwaysOnSources(spec.dataSources ?? null),
    priority: spec.priority ?? 'interactive',
    context,
  })
  const runMessageId = conversationId
    ? await mintRunMessage(conversationId, spec.runId, spec.title)
    : null
  return { backendJobId: jobId, conversationId, runMessageId, queued }
}

async function mintRunMessage(
  conversationId: string,
  runId: string,
  title: string | null,
): Promise<string | null> {
  try {
    const message = await createRunMessage(conversationId, runId, { title })
    return message.id
  } catch (err) {
    console.warn('[runs] could not create the run message for run', runId, err)
    return null
  }
}

export async function fireJob(
  definition: TaskDefinition,
  trigger: TaskRunTrigger,
  actor: string,
  pinned?: PinnedBasis,
): Promise<TaskRun> {
  const { organizationId, projectId } = definition
  const runId = randomUUID()
  let basis: GroundingSnapshot | null = pinned?.snapshot ?? null

  try {
    if (!pinned) basis = await currentBasis(definition)
    const decisions = await previousDecisionsBlock(definition)
    const fired = buildFirePrompt({ prompt: definition.plan.prompt, skillName: definition.plan.skill.name })
    const firePrompt = [fired, groundingBlock(basis, pinned?.newer), decisions]
      .filter(Boolean)
      .join('\n\n')
    const thread = await createTaskThread(definition)
    const submitted = await submitAgentRun({
      organizationId,
      projectId,
      userId: definition.requesterUserId,
      ownerEmail: definition.requesterEmail,
      title: runTitle(definition.title, basis),
      prompt: firePrompt,
      skillSnapshot: definition.plan.skill.name ? definition.plan.skill : null,
      output: 'chat',
      dataSources: definition.plan.dataSources ?? null,
      runId,
      conversationId: thread,
      documents: planDocumentsOf(basis),
      priority: trigger === 'schedule' ? 'bulk' : 'interactive',
    })
    const { backendJobId, conversationId, runMessageId } = submitted
    return recordRun(definition, trigger, actor, runId, {
      basis,
      status: submittedRunStatus(submitted),
      backendJobId,
      error: null,
      conversationId,
      runMessageId,
      firePrompt,
    })
  } catch (err) {
    if (err instanceof JobSubmitSkippedError) {
      const detail =
        err.retryAfterSeconds != null
          ? `${err.message} (retry after ${err.retryAfterSeconds}s)`
          : err.message
      return recordRun(definition, trigger, actor, runId, {
        basis,
        status: 'skipped',
        backendJobId: null,
        error: detail,
        conversationId: null,
      })
    }
    const detail =
      err instanceof JobSubmitError
        ? err.message
        : err instanceof Error
          ? err.message
          : 'Unexpected error while preparing the run'
    return recordRun(definition, trigger, actor, runId, {
      basis,
      status: 'error',
      backendJobId: null,
      error: detail,
      conversationId: null,
    })
  }
}

interface FireOutcome {
  status: 'queued' | 'running' | 'skipped' | 'error'
  backendJobId: string | null
  error: string | null
  conversationId: string | null
  runMessageId?: string | null
  firePrompt?: string
  basis?: GroundingSnapshot | null
}

async function recordRun(
  definition: TaskDefinition,
  trigger: TaskRunTrigger,
  actor: string,
  runId: string,
  { status, backendJobId, error, conversationId, runMessageId, firePrompt, basis }: FireOutcome,
): Promise<TaskRun> {
  const plan = {
    ...definition.plan,
    ...(firePrompt ? { prompt: firePrompt } : {}),
    ...(basis ? { groundingSnapshot: basis } : {}),
  }
  const run = await repository.insertRun({
    id: runId,
    runMessageId: runMessageId ?? null,
    organizationId: definition.organizationId,
    projectId: definition.projectId,
    definitionId: definition.id,
    kind: definition.kind,
    title: definition.title,
    plan,
    requesterUserId: definition.requesterUserId,
    requesterEmail: definition.requesterEmail,
    trigger,
    triggeredBy: actor,
    status,
    error,
    skillSnapshot: definition.plan.skill.name
      ? definition.plan.skill
      : emptySkillSnapshot(),
    backendJobId,
    conversationId,
    startedAt: status === 'running' ? new Date() : null,
  })
  await repository.touchDefinitionLastRun(definition.id, run.createdAt)
  return run
}

export async function createTaskThread(definition: TaskDefinition): Promise<string | null> {
  const id = taskThreadConversationId(definition.id)

  try {
    await insertConversation({
      id,
      organizationId: definition.organizationId,
      createdBy: definition.requesterUserId,
      title: `Aufgabe: ${definition.title}`,
      projectId: definition.projectId,
      visibility: 'project',
      jobId: definition.id,
    })
    return id
  } catch (err) {
    console.warn('[definitions] failed to create the thread for definition', definition.id, err)
    return null
  }
}

export async function fireScheduledJob(
  definition: TaskDefinition,
): Promise<{
  fired: boolean
  jobId?: string
  reason?: 'disabled' | 'feature-disabled' | 'project-closed' | 'project-paused' | 'skipped' | 'error'
}> {
  if (!definition.enabled) {
    return { fired: false, reason: 'disabled' }
  }
  const project = await findProjectInOrg(definition.projectId, definition.organizationId)
  if (project && !runsOnSchedule(project)) {
    const closed = isProjectClosed(project)
    await recordRun(definition, 'schedule', 'scheduler', randomUUID(), {
      status: 'skipped',
      backendJobId: null,
      error: closed ? SCHEDULE_SKIPPED_BECAUSE.closed : SCHEDULE_SKIPPED_BECAUSE.paused,
      conversationId: null,
    })
    return { fired: false, reason: closed ? 'project-closed' : 'project-paused' }
  }
  const [skillsOn, automationOn] = await Promise.all([
    isOrgFeatureEnabled(FEATURE_FLAGS.skills, definition.organizationId),
    isOrgFeatureEnabled(FEATURE_FLAGS.taskAutomation, definition.organizationId),
  ])
  if (!skillsOn || !automationOn) {
    await recordRun(definition, 'schedule', 'scheduler', randomUUID(), {
      status: 'skipped',
      backendJobId: null,
      error: 'Automation disabled for organization',
      conversationId: null,
    })
    return { fired: false, reason: 'feature-disabled' }
  }
  const run = await fireJob(definition, 'schedule', 'scheduler')
  if (isActiveTaskRunStatus(run.status)) {
    captureServer({
      event: 'job_run_started',
      distinctId: null,
      organizationId: definition.organizationId,
      properties: {
        job_id: definition.id,
        run_id: run.id,
        trigger: 'schedule',
        output: 'chat',
      },
    })
    return { fired: true, jobId: run.backendJobId ?? undefined }
  }
  return { fired: false, reason: run.status === 'skipped' ? 'skipped' : 'error' }
}
