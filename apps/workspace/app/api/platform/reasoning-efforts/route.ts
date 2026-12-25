import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { recordPlatformAuditEvent } from '@/lib/audit/platform-event'
import { AGENT_GROUPS, EFFORT_GROUP_IDS } from '@/lib/model-config/agent-groups'
import { getWorkflowGroupReasoningEfforts } from '@/lib/model-config/backend-defaults'
import { reasoningEffortsPutSchema } from '@/lib/platform/platform-wire'
import {
  listPlatformReasoningEfforts,
  savePlatformReasoningEfforts,
} from '@/lib/reasoning-settings/service'
import { definedValues } from '@/lib/utils/defined-values'

export const GET = platformApiRoute(
  async () => {
    const [rows, workflowEfforts] = await Promise.all([
      listPlatformReasoningEfforts(),
      getWorkflowGroupReasoningEfforts(),
    ])

    return { agentGroups: AGENT_GROUPS, efforts: effortsByGroup(rows), workflowEfforts }
  },
  { permission: PLATFORM_PERMISSIONS.settingsView }
)

export const PUT = platformApiRoute(
  async ({ request, session }) => {
    const input = await parseJsonBody(request, reasoningEffortsPutSchema)

    const rows = await savePlatformReasoningEfforts({
      efforts: definedValues(input.efforts),
      note: input.note ?? null,
      actorUserId: session.userId,
      actorEmail: session.email ?? null,
    })

    await recordPlatformAuditEvent({
      actor: { userId: session.userId, email: session.email },
      action: 'platform.reasoning_efforts.updated',
      targetType: 'platform_reasoning_efforts',
      targetId: 'platform',
      metadata: input.efforts,
      request,
    })

    return { efforts: effortsByGroup(rows) }
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage }
)

function effortsByGroup(rows: Awaited<ReturnType<typeof listPlatformReasoningEfforts>>) {
  return Object.fromEntries(
    rows.filter((row) => EFFORT_GROUP_IDS.includes(row.agentGroup)).map((row) => [
      row.agentGroup,
      {
        effort: row.effort,
        note: row.note,
        updatedBy: row.updatedBy,
        updatedByEmail: row.updatedByEmail,
        updatedAt: row.updatedAt,
      },
    ])
  )
}
