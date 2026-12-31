import 'server-only'
import type { PlanDocuments } from '@/lib/runs/plan-documents'
import { ownerGone } from '@/lib/tasks/run-owner'
import { RUN_REFUSED_BECAUSE } from '@/lib/tasks/run-refusals'
import { submitBackgroundRun } from './background-run'
import { resolveRunContext } from './run-context'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { JobOutput } from '@/lib/db/schema/jobs'
import type { SkillSnapshot } from '@/lib/skills/types'
import { JobSubmitError, JobSubmitSkippedError, type JobPriority } from './backend-client'
import { createRunMessage } from '@/lib/runs/service'
import { AGENT_RUN_INPUT_MAX_CHARS, withAlwaysOnSources } from './types'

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
  const gone = await ownerGone({ organizationId, projectId, requesterUserId: userId }).catch((error: unknown) => {
    throw new JobSubmitSkippedError(`The access of the requester could not be read: ${String(error)}`, null, true)
  })
  if (gone) throw new JobSubmitSkippedError(gone, null)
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

export async function mintRunMessage(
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
