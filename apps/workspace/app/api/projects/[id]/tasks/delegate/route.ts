import { ForbiddenError } from '@/lib/api/errors'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { actingTurn } from '@/lib/agent-api/acting-session'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { delegateTask } from '@/lib/tasks/delegation'
import { delegateTaskRequestSchema, parseTaskDue } from '@/lib/tasks/wire'
import { isTaskAutomationEnabledForOrg } from '@/lib/workos/feature-flags'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const body = await parseJsonBody(request, delegateTaskRequestSchema)
    if (!(await isTaskAutomationEnabledForOrg(session.organizationId))) {
      throw new ForbiddenError(
        'Tasks and schedules are not available in this workspace. ' +
          'Answer the question directly in the conversation instead.',
      )
    }
    const { definition, run } = await delegateTask(session, {
      projectId: params.id,
      kind: body.kind,
      goal: body.goal,
      dueAt: parseTaskDue(body.due, await officeTimeZone(session.organizationId)),
      cadence: body.cadence ? { cron: body.cadence, timezone: body.cadenceTimezone } : null,
      conversationId: actingTurn()?.conversationId ?? null,
    })
    return {
      taskId: definition.id,
      kind: body.kind,
      title: definition.title,
      runId: run?.id ?? null,
      status: run ? run.status : 'scheduled',
      conversationId: run?.conversationId ?? null,
      dueAt: definition.dueAt ? definition.dueAt.toISOString() : null,
      scheduled: run === null,
      nextRunAt: definition.nextRunAt ? definition.nextRunAt.toISOString() : null,
    }
  },
  {
    authz: {
      enforcedBy: 'delegateTask (requireProjectAccess project:edit + project:documents:write; a cadence needs project:skills:manage)',
    },
    status: 201,
  },
)
