import 'server-only'
import { drewOnOtherProjects } from '@/lib/conversations/cross-project-use'
import type { AuthorizedSession } from '@/lib/auth/types'
import { NotFoundError } from '@/lib/api/errors'
import { withPlatformAccess } from '@/lib/db/tenant-context'
import { requireProjectAccess } from '@/lib/authz/projects'
import { CHAT_PERMISSIONS } from '@/lib/authz/chat'
import { findConversationStartedAt, findConversationTenancy } from '@/lib/conversations/repository'
import { requireResourceAccess } from '@/lib/sharing/access'
import { loadProjectPromptView } from '@/lib/project-profile/prompt-view-load'
import { resolveOrgInstructions } from '@/lib/org-instructions/service'
import { buildMemoryDigests } from '@/lib/projects/memory-service'
import { buildPersonalMemoryDigest } from '@/lib/personal-memory/service'
import { isTemporaryConversation } from '@/lib/conversations/temporary'
import type { DigestTiming } from '@/lib/projects/memory-recall'
import { buildDecisionLogBlock } from '@/lib/project-decisions/prompt-block'
import { buildProposalDecisionsBlock } from '@/lib/projects/proposal-decisions'
import { buildReviewDecisionsBlock } from '@/lib/documents/review-decisions'
import { buildFolderDescriptionBlocks } from '@/lib/filing/folder-descriptions-block'
import type { VerifiedRequestContext } from '@/lib/request-context'
import { promptFacts, type PromptFacts } from '@/lib/conversation-context'
import type { ContextKind } from '@/lib/conversation-context/types'
import type { ConversationDecision } from '@/lib/conversation-context/wire'
import { recordDecidedAnswer } from '@/lib/conversation-context/record'
import { markAnswerRestrictedUse } from '@/lib/conversations/restricted-use-repository'
import { getDb } from '@/lib/db'
import { countInboxBadge, EVERY_INBOX_TYPE } from '@/lib/inbox/repository'
import { listConversationProposals } from '@/lib/proposals/repository'
import { findProjectInOrg } from '@/lib/projects/repository'
import { countActiveRunsInProject } from '@/lib/tasks/repository'
import { buildConversationRunBlock } from '@/lib/tasks/run-chat'
import { isConnectorsEnabled, isFileServerEnabled } from '@/lib/authz/feature-flags'
import { serverInProject } from '@/lib/file-server/service'
import { connectorsForTurn } from '@/lib/connectors/turn-facts'
import { officeConventionsForTurn } from '@/lib/office-conventions/service'
import { baseKnowledgeForTurn, type TurnKnowledge } from '@/lib/base-knowledge/office/service'
import { officeStandardsEnabled } from '@/lib/base-knowledge/office/access'
import { knowledgeContextForTurn } from '@/lib/base-knowledge/context/service'
import { goldenTurnFor } from '@/lib/base-knowledge/golden/turn'
import { changesForTurn, openModelsForTurn } from '@/lib/cad/connection-service'
import { cadStandingForTurn } from '@/lib/cad/turn-standing'
import { filedModelsForTurn } from '@/lib/cad/filed-models'
import { projectModelKinds } from '@/lib/bim/model-kinds-repository'
import { turnProjectModels } from './project-models'
import type { ProjectAccess } from '@/lib/authz/projects'
import { TurnContextTiming } from './timing'
import type { TurnContextPart, TurnContextRequest, TurnContextResponse } from './wire'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { calendarDayIn } from '@/lib/format'
import {
  MAX_WORKSPACE_PROPOSALS,
  type WorkspaceFacts,
  appliedModelChangeOf,
  proposalOutcomeOf,
  proposalSummaryOf,
  renderWorkspaceBlock,
} from './workspace-block'

async function advisory<T>(what: string, load: () => Promise<T>): Promise<T | null> {
  try {
    return await load()
  } catch (error) {
    console.warn(`[Turn Context API] Failed to ${what}:`, error)
    return null
  }
}

function advisoryPart(missed: Set<TurnContextPart>) {
  return async <T>(part: TurnContextPart, what: string, load: () => Promise<T>): Promise<T | null> => {
    try {
      return await load()
    } catch (error) {
      console.warn(`[Turn Context API] Failed to ${what}:`, error)
      missed.add(part)
      return null
    }
  }
}

async function modelsForTurn(session: AuthorizedSession, projectId: string): Promise<Pick<WorkspaceFacts, 'openModels' | 'filedModels'>> {
  const openModels = await openModelsForTurn(session, projectId)
  if (openModels.some(({ linked }) => linked)) return { openModels }
  return { openModels, filedModels: await advisory('list the filed models', () => filedModelsForTurn(session, projectId)) }
}

async function loadWorkspaceBlock(
  session: AuthorizedSession,
  context: VerifiedRequestContext,
  projectAccess: ProjectAccess | null,
  { query, askedOnComputer }: TurnContextRequest,
  decided: PromptFacts,
  kind: ContextKind | null,
): Promise<string> {
  const { organizationId, projectId, conversationId, userId } = context
  const ownChat = conversationId && decided.solo && kind === 'chat' && isConnectorsEnabled(session) ? conversationId : null
  const [project, inboxWaiting, activeRuns, proposals, officeConventions, models, modelChanges, cadStanding, connectors, officeServer] = await Promise.all([
    projectId ? advisory('load the project', () => findProjectInOrg(projectId, organizationId)) : Promise.resolve(null),
    advisory('count the inbox', async () => (await countInboxBadge(organizationId, userId, EVERY_INBOX_TYPE)).pending),
    projectId
      ? advisory('count the project runs', () => countActiveRunsInProject(projectId, organizationId))
      : Promise.resolve(null),
    conversationId
      ? advisory('list the conversation proposals', () =>
          listConversationProposals(organizationId, conversationId, MAX_WORKSPACE_PROPOSALS + 1),
        )
      : Promise.resolve(null),
    advisory('load the office conventions', () => officeConventionsForTurn(organizationId, query)),
    projectId && decided.workspaceRead === 'all'
      ? advisory('list the open CAD models', () => modelsForTurn(session, projectId))
      : Promise.resolve(null),
    projectId && conversationId
      ? advisory('list the changes to the CAD model', () => changesForTurn(session, conversationId))
      : Promise.resolve(null),
    advisory('see how the asker stands with the CAD program', () =>
      cadStandingForTurn(session, decided.workspaceRead === 'all', askedOnComputer ?? null),
    ),
    ownChat ? advisory('list the connectors', () => connectorsForTurn(session, ownChat)) : Promise.resolve(null),
    projectId && decided.workspaceRead === 'all' && isFileServerEnabled(session)
      ? advisory('see what the project reaches of the office’s server', () => serverInProject(session, projectId))
      : Promise.resolve(null),
  ])
  const toldAsChange = new Set(modelChanges?.map(({ changeId }) => changeId))
  const facts: WorkspaceFacts = {
    organizationRole: session.role || null,
    projectRole: projectAccess?.role ?? null,
    project: projectId && project ? { id: projectId, name: project.name, status: project.status } : null,
    conversation: conversationId ? { id: conversationId, workspaceRead: decided.workspaceRead } : null,
    inboxWaiting,
    activeRuns,
    connectors,
    officeServer,
    proposals: (proposals ?? [])
      .slice(0, MAX_WORKSPACE_PROPOSALS)
      .filter((row) => !toldAsChange.has(appliedModelChangeOf(row.kind, row.payload) ?? ''))
      .map((row) => ({
      id: row.id,
      kind: row.kind,
      status: row.status,
      summary: proposalSummaryOf(row.kind, row.payload),
      outcome: proposalOutcomeOf(row.results),
    })),
    proposalsTruncated: (proposals?.length ?? 0) > MAX_WORKSPACE_PROPOSALS,
    officeConventions,
    ...models,
    modelChanges: modelChanges?.map(({ fact }) => fact),
    cadStanding,
  }
  return renderWorkspaceBlock(facts)
}

async function loadPersonalMemory(
  context: VerifiedRequestContext,
  decided: PromptFacts,
  part: ReturnType<typeof advisoryPart>,
): Promise<string | null> {
  if (!decided.personalMemory) return null
  return part('personalMemory', 'load the personal memory', () =>
    buildPersonalMemoryDigest({ organizationId: context.organizationId, userId: context.userId }),
  )
}

async function recordTurnAnswer(context: VerifiedRequestContext, decision: ConversationDecision): Promise<void> {
  if (decision.conversationId !== context.conversationId || decision.userId !== context.userId) return
  if (!(await recordDecidedAnswer(decision, context.projectId))) return
  await markAnswerRestrictedUse(getDb(), context.organizationId, decision.conversationId!, decision.answerMessageId!)
}

async function loadOfficeStandards(
  organizationId: string,
  projectId: string | null,
  knowledge: Promise<TurnKnowledge>,
  today: string | null,
) {
  if (!(await officeStandardsEnabled(organizationId))) return null
  return baseKnowledgeForTurn(organizationId, projectId, knowledge, today)
}

async function conversationDay(organizationId: string, conversationId: string | null | undefined): Promise<string | null> {
  if (!conversationId) return null
  const startedAt = await findConversationStartedAt(conversationId, organizationId)
  return startedAt ? calendarDayIn(await officeTimeZone(organizationId), startedAt) : null
}

async function checkAccess(session: AuthorizedSession, context: VerifiedRequestContext): Promise<ProjectAccess | null> {
  const { organizationId, projectId, conversationId } = context
  const projectAccess = projectId ? await requireProjectAccess(session, projectId, CHAT_PERMISSIONS, { unavailableWhenUnread: true }) : null
  if (conversationId) {
    const tenancy = await withPlatformAccess(
      'turn-context conversation existence probe; all access is checked before prompt reads',
      () => findConversationTenancy(conversationId),
    )
    if (tenancy) {
      if (tenancy.organizationId !== organizationId || tenancy.deletedAt) throw new NotFoundError()
      await requireResourceAccess(session, 'conversation', conversationId, 'viewer', { unavailableWhenUnread: true })
    }
  }
  return projectAccess
}

export async function loadTurnContext(
  session: AuthorizedSession,
  context: VerifiedRequestContext,
  input: TurnContextRequest,
  timing: TurnContextTiming = new TurnContextTiming(),
  decision: ConversationDecision | null = null,
): Promise<TurnContextResponse> {
  const { organizationId, conversationId } = context
  const access = await timing.time('access', () => checkAccess(session, context))
  const query = input.query || undefined
  const digestTiming: DigestTiming = {}
  const timed = <T>(name: string, load: () => Promise<T>) => timing.time(name, load)
  const goldenTurn = goldenTurnFor(organizationId, conversationId)
  const [decided] = await Promise.all([
    timing.time('decision', () => promptFacts(context, decision)),
    decision ? timing.time('answer-record', () => recordTurnAnswer(context, decision)) : Promise.resolve(),
  ])
  const projectId = decided.closed ? null : context.projectId
  const projectAccess = decided.closed ? null : access
  const today = await conversationDay(organizationId, conversationId)
  const missed = new Set<TurnContextPart>()
  const part = advisoryPart(missed)
  const knowledge = goldenTurn.then(
    (golden) =>
      golden?.knowledgeContext ??
      knowledgeContextForTurn(organizationId, projectId ?? null, timed, conversationId ?? null, 'turn', today),
  )

  const [projectContext, orgInstructions, memory, personalMemory, temporary, decisionLog, decisions, reviewDecisions, conversationRun, drewOnOthers, folders, workspace, baseKnowledge, knowledgeContext, projectModels] = await Promise.all([
    projectId ? timed('profile', () => loadProjectPromptView(projectId, organizationId)) : Promise.resolve(null),
    timed('instructions', () => resolveOrgInstructions(organizationId)),
    timed('memory', () => buildMemoryDigests(projectId ?? undefined, organizationId, { query, timing: digestTiming })),
    timed('personal-memory', () => loadPersonalMemory(context, decided, part)),
    timed('temporary', () => isTemporaryConversation(conversationId, organizationId)),
    projectId
      ? timed('decision-log', () => part('decisionLog', 'load the decision log', () => buildDecisionLogBlock(projectId, organizationId)))
      : Promise.resolve(null),
    projectId
      ? timed('decisions', () => part('proposalDecisions', 'load proposal decisions', () => buildProposalDecisionsBlock(projectId, organizationId)))
      : Promise.resolve(null),
    conversationId && !decided.closed
      ? timed('reviews', () => part('reviewDecisions', 'load review decisions', () => buildReviewDecisionsBlock(conversationId, organizationId)))
      : Promise.resolve(null),
    conversationId && !decided.closed
      ? timed('conversation-run', () => part('conversationRun', 'load the run of this chat', () => buildConversationRunBlock(conversationId, organizationId)))
      : Promise.resolve(null),
    conversationId ? timed('cross-project', () => drewOnOtherProjects(conversationId, organizationId)) : Promise.resolve(false),
    timed('folders', () => part('folderDescriptions', 'load folder descriptions', () => buildFolderDescriptionBlocks(organizationId, projectId ?? null))),
    timed('workspace', () =>
      advisory('load the workspace block', () =>
        loadWorkspaceBlock(session, { ...context, projectId }, projectAccess, { query, askedOnComputer: input.askedOnComputer }, decided, decision?.kind ?? null),
      ),
    ),
    timed('base-knowledge', () => part('baseKnowledge', 'load the base knowledge', () => loadOfficeStandards(organizationId, projectId ?? null, knowledge, today))),
    knowledge,
    projectId
      ? timed('models', () => advisory('read the project models', () => projectModelKinds(organizationId, projectId, conversationId ?? null)))
      : Promise.resolve(null),
  ])
  if (digestTiming.dense) timing.describe('memory', digestTiming.dense)
  return {
    projectContext: (await goldenTurn)?.projectContext ?? projectContext,
    projectMemory: memory.ranked,
    standingProjectMemory: memory.standingProject,
    officeMemory: memory.standingOffice,
    recalledMemory: memory.recalled,
    decisionLog,
    proposalDecisions: decisions,
    reviewDecisions,
    conversationRun,
    folderDescriptions: folders?.project ?? null,
    officeFolderDescriptions: folders?.office ?? null,
    orgInstructions,
    personalMemory,
    temporary,
    drewOnOtherProjects: drewOnOthers,
    workspace,
    baseKnowledge: baseKnowledge?.block ?? null,
    baseKnowledgeLabels: (baseKnowledge?.labels ?? []).map((label) => ({ ...label })),
    knowledgeContext,
    projectModels: turnProjectModels(projectModels, session),
    unavailable: [...missed].sort(),
  }
}
