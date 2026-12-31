import 'server-only'
import { randomUUID } from 'node:crypto'
import { withTenant } from '@/lib/db/tenant-context'
import { captureServer } from '@/lib/analytics/posthog-server'
import { requireProjectAccess } from '@/lib/authz/projects'
import { FEATURE_FLAGS, requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { GroundingSnapshot, RunTaskBody } from '@/lib/tasks/grounding'
import type { Locale } from '@/i18n/config'
import { groundingBlock, planDocumentsOf } from '@/lib/tasks/grounding-store'
import { readableBasis, sessionBasisReader } from '@/lib/tasks/basis-access'
import { checkedGrounding, editedGrounding, taskViewFor, toTaskView } from './task-view'
import { captureTemplateLink, planAfterPromptPatch, samePrompt, templatesFor, withFollowedPrompt } from '@/lib/task-templates/follow'
import { currentBasis, pinnedBasis, runTitle, type PinnedBasis } from './run-basis'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { findProjectInOrg } from '@/lib/projects/repository'
import { parkedBecause, SCHEDULE_SKIPPED_BECAUSE } from '@/lib/projects/project-status'
import type { PlanDocuments } from '@/lib/runs/plan-documents'
import { RUN_REFUSED_BECAUSE } from '@/lib/tasks/run-refusals'
import { isOrgFeatureEnabled, isOrgFeatureEnabledStrict } from '@/lib/workos/feature-flags'
import { submitBackgroundRun } from './background-run'
import { resolveRunContext } from './run-context'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import { lookupSubjectMembership } from '@/lib/authz/project-membership'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { JobOutput } from '@/lib/db/schema/jobs'
import type { StartingRun, TaskDefinition, TaskRun, TaskRunTrigger } from '@/lib/db/schema/task-model'
import { resolveSkillSnapshot } from '@/lib/skills/service'
import { snapshotOf, type SkillSnapshot } from '@/lib/skills/types'
import { canonicalSkillName } from '@/lib/skills/legacy-names'
import { newSchedule, patchedSchedule } from './task-schedule'
import { JobSubmitError, JobSubmitSkippedError, type JobPriority } from './backend-client'
import * as repository from '@/lib/tasks/repository'
import { dropScheduledRun, syncScheduledRun } from '@/lib/scheduling/scheduled-runs'
import { requireMaySeeSubject, withoutUnreadableSubjects } from '@/lib/tasks/subject-access'
import { announceScheduledRunNotStarted, decodeCursorParam, previousDecisionsBlock, previousResultBlock, toTaskRunViews } from '@/lib/tasks/service'
import type { TaskListQuery, TaskPage, TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { encodeDocumentListCursor } from '@/lib/documents/list-cursor'
import { briefBlock } from '@/lib/tasks/brief'
import { lateStartBlock } from '@/lib/tasks/late-start'
import { approverNames, checkedBrief } from '@/lib/tasks/brief-view'
import { saveTaskAsTemplate } from '@/lib/task-templates/service'
import { discardRunChat, openRunChat } from '@/lib/tasks/run-chat'
import { runChatId } from '@/lib/tasks/task-thread'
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

async function requireDefinitionAccess(
  session: AuthorizedSession,
  projectId: string,
  managing: boolean,
): Promise<void> {
  await requireProjectAccess(session, projectId, 'project:edit')
  if (managing) {
    await requireProjectAccess(session, projectId, 'project:skills:manage')
  }
}

async function withLastRuns(
  session: AuthorizedSession,
  projectId: string,
  definitions: readonly TaskDefinition[],
  tasks: readonly TaskView[],
): Promise<TaskView[]> {
  const last = await repository.listLastRuns(session.organizationId, definitions.map((definition) => definition.id))
  const hasBasis = new Set(last.filter((run) => run.plan.groundingSnapshot).map((run) => run.definitionId))
  const ranWithoutBasis = definitions.filter((definition) => definition.lastRunAt && definition.plan.grounding && !hasBasis.has(definition.id))
  const grounded = await repository.listLastRuns(session.organizationId, ranWithoutBasis.map((definition) => definition.id), { grounded: true })
  const views = await toTaskRunViews(session, projectId, await withoutUnreadableSubjects(session, projectId, [...last, ...grounded]))
  const viewById = new Map(views.map((view) => [view.id, view]))
  const byTask = (runs: readonly TaskRun[]) => new Map(runs.map((run) => [run.definitionId, viewById.get(run.id) ?? null]))
  const [lastRuns, groundedRuns] = [byTask(last), byTask(grounded)]
  return tasks.map((task) => ({
    ...task,
    lastRun: lastRuns.get(task.id) ?? null,
    ...(groundedRuns.has(task.id) ? { lastGroundedRun: groundedRuns.get(task.id) } : {}),
  }))
}

async function taskWithLastRun(session: AuthorizedSession, definition: TaskDefinition): Promise<TaskView> {
  const [task] = await withLastRuns(session, definition.projectId, [definition], [await taskViewFor(session, definition)])
  return task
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
  const rows = await withoutUnreadableSubjects(session, projectId, page.rows)
  const [readable, templates, approvers] = await Promise.all([
    readableBasis(sessionBasisReader(session, projectId), rows.map((row) => row.plan.grounding)),
    templatesFor(session.organizationId, rows.map((row) => row.plan)),
    approverNames(session.organizationId, rows),
  ])
  return {
    tasks: await withLastRuns(session, projectId, rows, rows.map((row) => toTaskView(row, readable, templates, approvers))),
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
  return taskWithLastRun(session, definition)
}

export async function createJob(
  session: AuthorizedSession,
  projectId: string,
  input: CreateJobInput,
  locale?: Locale,
): Promise<TaskView> {
  assertJobsFeatureOn(session)
  const scheduleCron = input.scheduleCron ?? null
  const dueAt = input.dueAt ?? null
  await requireDefinitionAccess(session, projectId, scheduleCron !== null || input.brief?.scope === 'office')

  const scheduleTimezone = input.scheduleTimezone ?? (await officeTimeZone(session.organizationId))
  const enabled = input.enabled ?? true
  const attached = await resolveAttachedSkill(input.skillName, session.organizationId, {
    userId: session.userId,
    projectId,
  })
  const schedule = newSchedule({ scheduleCron, scheduleTimezone, dueAt, enabled })
  const { grounding, readable } = await checkedGrounding(session, projectId, input.grounding, locale)
  const templateId = input.templateId ?? null
  const templates = await templatesFor(session.organizationId, [{ templateId }])
  const template = templateId ? templates.get(templateId) : undefined
  const brief = await checkedBrief(session, projectId, input.brief)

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
      ...(brief ? { brief } : {}),
      ...(templateId ? { templateId, customized: !template || !samePrompt(template.prompt, input.prompt) } : {}),
    },
    requesterUserId: session.userId,
    requesterEmail: session.email,
    ...schedule,
  })
  await syncScheduledRun(definition)
  if (brief?.scope === 'office') await saveTaskAsTemplate(session, projectId, definition.id, {})
  return toTaskView(definition, readable, templates, await approverNames(session.organizationId, [definition]))
}

export async function createAndStartJob(
  session: AuthorizedSession,
  projectId: string,
  { start, ...input }: CreateJobInput,
  locale?: Locale,
): Promise<{ task: TaskView; run?: TaskRunView }> {
  const task = await createJob(session, projectId, input, locale)
  return start ? { task, ...(await runJobNow(session, projectId, task.id)) } : { task }
}

export async function updateJob(
  session: AuthorizedSession,
  projectId: string,
  jobId: string,
  patch: PatchJobInput,
  locale?: Locale,
): Promise<TaskView> {
  assertJobsFeatureOn(session)
  const existing = await repository.findDefinition(jobId, session.organizationId)
  if (!existing || existing.projectId !== projectId) throw new NotFoundError('Task not found.')

  const scheduleCron = patch.scheduleCron !== undefined ? patch.scheduleCron : existing.scheduleCron
  const becomesTemplate = patch.brief?.scope === 'office' && existing.plan.brief?.scope !== 'office'
  await requireDefinitionAccess(session, projectId, scheduleCron !== null || becomesTemplate)
  await requireMaySeeSubject(session, projectId, existing, 'Task not found.')
  if (patch.pinned !== undefined) await requireProjectAccess(session, projectId, 'project:skills:manage')
  const firstCron = Boolean(patch.scheduleCron) && !existing.scheduleCron
  const scheduleTimezone = patch.scheduleTimezone ?? (firstCron ? await officeTimeZone(session.organizationId) : undefined)
  const schedule = await patchedSchedule(existing, { ...patch, scheduleTimezone }, () => repository.ranWhenDelegated(jobId, session.organizationId))

  let plan = await planAfterPromptPatch(session.organizationId, existing.plan, patch)
  if (patch.skillName !== undefined || patch.dataSources !== undefined) {
    const attached =
      patch.skillName === undefined
        ? { skillSnapshot: plan.skill }
        : await resolveAttachedSkill(patch.skillName, session.organizationId, {
            userId: session.userId,
            projectId,
          })
    plan = {
      ...plan,
      skill: attached.skillSnapshot,
      dataSources:
        patch.dataSources !== undefined
          ? withAlwaysOnSources(patch.dataSources)
          : plan.dataSources,
    }
  }

  if (patch.grounding !== undefined) {
    const grounding = await editedGrounding(session, projectId, patch.grounding, plan.grounding, locale)
    const { grounding: _dropped, ...rest } = plan
    plan = grounding ? { ...rest, grounding } : rest
  }

  if (patch.brief !== undefined) {
    const brief = await checkedBrief(session, projectId, patch.brief)
    const { brief: _dropped, ...rest } = plan
    plan = brief ? { ...rest, brief } : rest
  }

  const definition = await repository.updateDefinition(jobId, session.organizationId, {
    title: patch.name,
    plan,
    ...schedule,
    ...(patch.pinned === undefined ? {} : { pinnedAt: patch.pinned ? (existing.pinnedAt ?? new Date()) : null }),
    updatedAt: new Date(),
  })
  if (!definition) throw new NotFoundError('Task not found.')
  await syncScheduledRun(definition)
  captureTemplateLink(session, existing, definition)
  if (becomesTemplate) await saveTaskAsTemplate(session, projectId, jobId, {})
  if (patch.pinned && !existing.pinnedAt) {
    captureServer({
      event: 'task_pinned',
      distinctId: session.userId,
      organizationId: session.organizationId,
      properties: { job_id: jobId },
    })
  }
  return taskWithLastRun(session, definition)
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
  await requireMaySeeSubject(session, projectId, existing, 'Task not found.')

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
  await requireProjectAccess(session, projectId, 'project:edit')

  const definition = await repository.findDefinition(jobId, session.organizationId)
  if (!definition || definition.projectId !== projectId) throw new NotFoundError('Task not found.')
  await requireDefinitionAccess(session, projectId, definition.scheduleCron !== null)
  await requireMaySeeSubject(session, projectId, definition, 'Task not found.')
  const pinned = body.mode === 'exact' ? await pinnedBasis(definition, body.fromRunId) : undefined
  const run = await fireJob(definition, 'manual', session.userId, { pinned })
  const [view] = await toTaskRunViews(session, projectId, [run])
  return { run: view }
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
  documents?: PlanDocuments | null
  priority?: JobPriority
  /** Names the job after its run: the agent host takes a name once, so the same run sent again starts nothing. */
  onlyOnce?: boolean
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
  const session = await resolvePinnedRequesterSessionStrict({ userId, email: spec.ownerEmail, organizationId })
  if (!session) throw new JobSubmitSkippedError(RUN_REFUSED_BECAUSE.requesterLeft, null)
  const context = await resolveRunContext(subject, spec.prompt, { kind: 'run', session, conversationId })

  const { jobId, queued } = await submitBackgroundRun({
    ...(spec.onlyOnce ? { jobId: spec.runId } : {}),
    subject,
    ownerEmail: spec.ownerEmail,
    prompt: spec.prompt,
    skills: spec.skillSnapshot ? [spec.skillSnapshot.name] : [],
    output: spec.output,
    conversationId,
    runId: spec.runId,
    documents: spec.documents,
    dataSources: withAlwaysOnSources(spec.dataSources ?? null),
    priority: spec.priority ?? 'interactive',
    context,
  }).catch((error: unknown) => {
    if (spec.onlyOnce && error instanceof JobSubmitError && error.status === 409) return { jobId: spec.runId, queued: false }
    throw error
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

const PROMPT_SEPARATOR = '\n\n'

/** Null once waiting longer would run into the next turn, or was tried often enough. */
export type WaitUntil = (retryAfterSeconds: number | null) => Date | null

/** Nothing of the run exists yet, so the whole start can be tried again at `until`. */
export class RunPostponedError extends Error {
  constructor(
    readonly until: Date,
    options: ErrorOptions,
  ) {
    super('The run could not start yet and waits', options)
    this.name = 'RunPostponedError'
  }
}

async function beforeStart<T>(waitUntil: WaitUntil | undefined, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (cause) {
    const until = waitUntil?.(null)
    throw until ? new RunPostponedError(until, { cause }) : cause
  }
}

/** Fired for the person the run belongs to: a schedule acts for nobody, and nobody may open or read a private chat. */
export function fireJob(...firing: Parameters<typeof fireForRequester>): Promise<TaskRun> {
  const [{ organizationId, requesterUserId }] = firing
  return withTenant({ organizationId, userId: requesterUserId }, () => fireForRequester(...firing))
}

async function fireForRequester(
  stored: TaskDefinition,
  trigger: TaskRunTrigger,
  actor: string,
  { pinned, dueAt, waitUntil, startingRunId }: { pinned?: PinnedBasis; dueAt?: Date; waitUntil?: WaitUntil; startingRunId?: string } = {},
): Promise<TaskRun> {
  const definition = await beforeStart(waitUntil, () => withFollowedPrompt(stored))
  const { organizationId, projectId } = definition
  const runId = startingRunId ?? randomUUID()
  let basis: GroundingSnapshot | null = pinned?.snapshot ?? null

  try {
    if (!pinned) basis = await currentBasis(definition)
    const filesChosen = pinned?.filesChosen ?? (definition.plan.grounding?.documents.length ?? 0) > 0
    const decisions = await previousDecisionsBlock(definition)
    const fired = buildFirePrompt({ prompt: definition.plan.prompt, skillName: definition.plan.skill.name })
    const instructions = [fired, lateStartBlock(dueAt), briefBlock(definition.plan.brief), groundingBlock(basis, { newer: pinned?.newer, filesChosen }), decisions]
      .filter(Boolean)
      .join(PROMPT_SEPARATOR)
    const room = AGENT_RUN_INPUT_MAX_CHARS - instructions.length - PROMPT_SEPARATOR.length
    const firePrompt = [instructions, await previousResultBlock(definition, room)].filter(Boolean).join(PROMPT_SEPARATOR)
    const title = runTitle(definition.title, basis)
    const chat = await openRunChat({
      runId,
      organizationId,
      projectId,
      definitionId: definition.id,
      requesterUserId: definition.requesterUserId,
      title,
      assignment: fired,
      onlyForRequester: definition.plan.brief?.scope === 'me',
    })
    if (startingRunId) await repository.keepWhatStarts(definition.id, organizationId, startingRunId, { prompt: firePrompt, basis })
    const submitted = await submitAgentRun({
      onlyOnce: startingRunId !== undefined,
      organizationId,
      projectId,
      userId: definition.requesterUserId,
      ownerEmail: definition.requesterEmail,
      title,
      prompt: firePrompt,
      skillSnapshot: definition.plan.skill.name ? definition.plan.skill : null,
      output: 'chat',
      dataSources: definition.plan.dataSources ?? null,
      runId,
      conversationId: chat,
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
    const recorded = startingRunId ? await repository.findRunById(startingRunId) : null
    if (recorded) return recorded
    await discardRunChat(runId, organizationId)
    if ((err instanceof JobSubmitSkippedError || err instanceof JobSubmitError) && err.surelyNotStarted) {
      const until = waitUntil?.(err.retryAfterSeconds)
      if (until) throw new RunPostponedError(until, { cause: err })
    }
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
  return repository.insertRun({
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
}

/** Records a start the agent host took and whose worker ended before it could. */
export async function recordStartedRun(definition: TaskDefinition, { runId, sent }: StartingRun): Promise<TaskRun> {
  const title = runTitle(definition.title, sent?.basis ?? null)
  const conversationId = runChatId(runId)
  return recordRun(definition, 'schedule', 'scheduler', runId, {
    basis: sent?.basis,
    status: 'running',
    backendJobId: runId,
    error: null,
    conversationId,
    runMessageId: await mintRunMessage(conversationId, runId, title),
    firePrompt: sent?.prompt,
  })
}

export async function requireFireableNow(definitionId: string, organizationId: string): Promise<void> {
  const definition = await repository.findDefinition(definitionId, organizationId)
  if (!definition) return
  await Promise.all([
    lookupSubjectMembership(organizationId, definition.requesterUserId),
    isOrgFeatureEnabledStrict(FEATURE_FLAGS.skills, organizationId),
    isOrgFeatureEnabledStrict(FEATURE_FLAGS.taskAutomation, organizationId),
  ])
}

export interface ScheduledFiring {
  fired: boolean
  jobId?: string
  reason?: 'disabled' | 'feature-disabled' | 'project-closed' | 'project-paused' | 'project-deleted' | 'previous-running' | 'skipped' | 'error'
}

export async function fireScheduledJob(
  definition: TaskDefinition,
  { dueAt, waitUntil, startingRunId }: { dueAt?: Date; waitUntil?: WaitUntil; startingRunId?: string } = {},
): Promise<ScheduledFiring> {
  if (!definition.enabled) {
    return { fired: false, reason: 'disabled' }
  }
  try {
    const refused = await beforeStart(waitUntil, () => refusedBeforeStart(definition, startingRunId))
    if (refused) return refused
  } catch (err) {
    if (err instanceof RunPostponedError) throw err
    const error = err instanceof Error ? err.message : 'Unexpected error while preparing the run'
    const missed = await recordRun(definition, 'schedule', 'scheduler', startingRunId ?? randomUUID(), { status: 'error', backendJobId: null, error, conversationId: null })
    await announceScheduledRunNotStarted(missed)
    return { fired: false, reason: 'error' }
  }
  const run = await fireJob(definition, 'schedule', 'scheduler', { dueAt, waitUntil, startingRunId })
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
  await announceScheduledRunNotStarted(run)
  return { fired: false, reason: run.status === 'skipped' ? 'skipped' : 'error' }
}

async function refusedBeforeStart(definition: TaskDefinition, runId: string = randomUUID()): Promise<ScheduledFiring | null> {
  const project = await findProjectInOrg(definition.projectId, definition.organizationId)
  const parked = parkedBecause(project)
  if (parked) {
    await recordRun(definition, 'schedule', 'scheduler', runId, {
      status: 'skipped',
      backendJobId: null,
      error: SCHEDULE_SKIPPED_BECAUSE[parked],
      conversationId: null,
    })
    return { fired: false, reason: `project-${parked}` }
  }
  const [skillsOn, automationOn] = await Promise.all([
    isOrgFeatureEnabled(FEATURE_FLAGS.skills, definition.organizationId),
    isOrgFeatureEnabled(FEATURE_FLAGS.taskAutomation, definition.organizationId),
  ])
  if (!skillsOn || !automationOn) {
    await recordRun(definition, 'schedule', 'scheduler', runId, {
      status: 'skipped',
      backendJobId: null,
      error: RUN_REFUSED_BECAUSE.automationOff,
      conversationId: null,
    })
    return { fired: false, reason: 'feature-disabled' }
  }
  if (definition.trigger === 'schedule' && (await repository.hasRunInProgress(definition.id, definition.organizationId))) {
    await recordRun(definition, 'schedule', 'scheduler', runId, {
      status: 'skipped',
      backendJobId: null,
      error: RUN_REFUSED_BECAUSE.previousRunning,
      conversationId: null,
    })
    return { fired: false, reason: 'previous-running' }
  }
  return null
}
