import { randomUUID } from 'node:crypto'
import { AGENT_KIND } from '@/lib/agent-kind'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { ConversationDecision } from '@/lib/conversation-context/wire'

/** What the door knows of a turn the person typed into their own chat. */
export function ownTurn(session: AuthorizedSession, conversationId: string, projectId: string, over: Partial<AgentPrincipal> = {}): AgentPrincipal {
  const decision: ConversationDecision = {
    organizationId: session.organizationId,
    userId: session.userId,
    conversationId,
    kind: 'chat',
    answerMessageId: null,
    solo: true,
    recordedRestricted: false,
    audienceVersion: 0,
    issuedAt: Date.now(),
    may: {
      shelves: [],
      restrictedCollections: [],
      otherProjects: { reach: 'none', restrictedFolders: false },
      personalMemory: false,
      personalShelf: true,
      workspaceRead: 'all',
      features: { deepResearch: false, tasks: true },
    },
  }
  return {
    actor: AGENT_KIND,
    credential: 'turn',
    session,
    clientId: null,
    scopes: [],
    conversationId,
    projectId,
    answerMessageId: randomUUID(),
    typedByPerson: true,
    decision,
    ...over,
  }
}
