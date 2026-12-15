import 'server-only'
import { z } from 'zod'
import { actingTurn } from '@/lib/agent-api/acting-session'
import { requireProjectAccess } from '@/lib/authz/projects'
import { NotFoundError, OrgMemoryDisabledError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireMayRememberFrom } from '@/lib/conversations/cross-project-use'
import { requireConversationKeepsMemory } from '@/lib/conversations/temporary'
import { withSystemReader } from '@/lib/db/tenant-context'
import { PROJECT_MEMORY_MAX_RESTRICTED_FOLDERS, type ProjectMemoryItem } from '@/lib/db/schema/project-memory'
import { agentOrganizationMemoryBodySchema, agentProjectMemoryBodySchema } from './agent-memory-wire'
import { createProjectMemoryItem, createProjectMemoryItemForProject, type CreateMemoryOptions } from './memory-create'
import { memoryJudgeVerdictSchema, recordMemoryJudgeVerdict, recordRefusedMemoryJudgeVerdict } from './memory-judge-audit'
import { resolveProjectTopicForWrite } from './memory-topics'
import { withOfficeTopic } from './office-memory-topics'
import { MEMORY_WRITE_PERMISSIONS } from './service'

const agentFields = {
  provenanceType: z.enum(['agent', 'distillation']).default('agent'),
  salience: z.number().min(0).max(1).optional(),
  restrictionJudge: memoryJudgeVerdictSchema.optional(),
}

export const agentProjectMemorySchema = agentProjectMemoryBodySchema
  .extend({
    ...agentFields,
    restrictedCollections: z
      .array(z.string().regex(/^[A-Za-z0-9_-]{1,200}_r[0-9a-f]{12}$/))
      .min(1)
      .max(PROJECT_MEMORY_MAX_RESTRICTED_FOLDERS)
      .optional(),
  })
  .strict()

export const agentOrganizationMemorySchema = agentOrganizationMemoryBodySchema.extend(agentFields).strict()

export type AgentProjectMemoryInput = z.infer<typeof agentProjectMemorySchema>
export type AgentOrganizationMemoryInput = z.infer<typeof agentOrganizationMemorySchema>

export interface AgentMemoryWrite {
  item: ProjectMemoryItem
  supersededId: string | null
  created: boolean
}

export function agentOrgMemoryAllowed(): boolean {
  return (process.env.ALLOW_AGENT_ORG_MEMORY ?? '').toLowerCase() === 'true'
}

async function turnConversationKeepingMemory(organizationId: string): Promise<string | null> {
  const conversationId = actingTurn()?.conversationId ?? null
  if (!conversationId) return null
  await withSystemReader(organizationId, 'conversation-memory', async () => {
    await requireMayRememberFrom(conversationId, organizationId)
    await requireConversationKeepsMemory(conversationId, organizationId)
  })
  return conversationId
}

function noteOf(input: AgentProjectMemoryInput | AgentOrganizationMemoryInput, sourceConversationId: string | null) {
  return {
    kind: input.kind,
    content: input.content,
    confidence: input.confidence ?? 'medium',
    provenanceType: input.provenanceType,
    sourceConversationId,
    ...(input.salience === undefined ? {} : { salience: input.salience }),
  }
}

async function written(
  input: Pick<AgentProjectMemoryInput, 'supersedesContent' | 'restrictionJudge'>,
  write: (options: CreateMemoryOptions) => Promise<ProjectMemoryItem | null>,
): Promise<AgentMemoryWrite> {
  let supersededId: string | null = null
  const item = await write({
    supersedesContent: input.supersedesContent,
    onSuperseded: (id) => {
      supersededId = id
    },
  })
  if (!item) throw new NotFoundError('Unknown project')
  if (input.restrictionJudge) await recordMemoryJudgeVerdict(item, input.restrictionJudge)
  return { item, supersededId, created: item.createdAt.getTime() === item.updatedAt.getTime() }
}

export async function addAgentProjectMemoryItem(
  session: AuthorizedSession,
  projectId: string,
  input: AgentProjectMemoryInput,
): Promise<AgentMemoryWrite> {
  await requireProjectAccess(session, projectId, MEMORY_WRITE_PERMISSIONS)
  const sourceConversationId = await turnConversationKeepingMemory(session.organizationId)
  const topic =
    input.topic === undefined ? undefined : await resolveProjectTopicForWrite(projectId, session.organizationId, input.topic)
  return written(input, (options) =>
    createProjectMemoryItemForProject(
      projectId,
      {
        ...noteOf(input, sourceConversationId),
        ...(input.restrictedCollections ? { restrictedCollections: input.restrictedCollections } : {}),
        ...(input.restrictionJudge ? { restrictionJudge: input.restrictionJudge.verdict } : {}),
        ...(topic === undefined ? {} : { topic }),
      },
      options,
    ),
  )
}

export async function addAgentOrganizationMemoryItem(
  session: AuthorizedSession,
  input: AgentOrganizationMemoryInput,
): Promise<AgentMemoryWrite> {
  const { organizationId } = session
  if (!agentOrgMemoryAllowed()) {
    if (input.restrictionJudge) {
      const refused = { organizationId, provenanceType: input.provenanceType, sourceConversationId: actingTurn()?.conversationId ?? null }
      await recordRefusedMemoryJudgeVerdict(refused, input.restrictionJudge)
    }
    throw new OrgMemoryDisabledError('Agent organization-scoped memory is disabled')
  }
  const sourceConversationId = await turnConversationKeepingMemory(organizationId)
  const { topic } = await withOfficeTopic(organizationId, { topic: input.topic })
  return written(input, (options) =>
    createProjectMemoryItem(
      {
        scope: 'organization',
        projectId: null,
        organizationId,
        ...noteOf(input, sourceConversationId),
        ...(topic === undefined ? {} : { topic }),
      },
      options,
    ),
  )
}
