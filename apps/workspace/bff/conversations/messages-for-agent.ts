import 'server-only'

import { answerTextForAgent } from '@/lib/agent-asks/answer-text'
import { citationStylesFor } from '@/lib/citations/style'
import { projectFactResolver } from '@/lib/project-profile/answer-bindings'
import { findProjectProfile } from '@/lib/projects/repository'
import { projectKeysIn, type ProjectKey } from '@/lib/text/answer-directives'
import { parseMessageIncludes } from './message-view'
import { findConversationTenancy } from './repository'
import type { MessageListResponse, MessageView } from './message-view'

export async function projectValuesFor(
  content: string,
  projectId: string | null,
  organizationId: string
): Promise<((key: ProjectKey) => string | null) | undefined> {
  if (!projectId || projectKeysIn(content).length === 0) return undefined
  const resolve = projectFactResolver(await findProjectProfile(projectId, organizationId))
  return (key) => resolve(key).text
}

export function agentMessagesQuery<Query extends { include?: string }>(query: Query): Query {
  const asked = parseMessageIncludes(query.include)
  return asked.has('citations') ? query : { ...query, include: [...asked, 'citations'].join(',') }
}

function withoutUnaskedCitations(message: MessageView, askedCitations: boolean): MessageView {
  if (askedCitations || !message.metadata) return message
  const { citations: _citations, readSources: _readSources, ...rest } = message.metadata
  const { metadata: _metadata, ...bare } = message
  return Object.keys(rest).length > 0 ? { ...bare, metadata: rest } : bare
}

export async function messagesForAgent(
  page: MessageListResponse,
  conversationId: string,
  organizationId: string,
  askedInclude?: string
): Promise<MessageListResponse> {
  const askedCitations = parseMessageIncludes(askedInclude).has('citations')
  const answers = page.messages.filter((message) => message.role === 'assistant')
  if (answers.length === 0) {
    return { ...page, messages: page.messages.map((message) => withoutUnaskedCitations(message, askedCitations)) }
  }
  const bound = answers.map((message) => message.content).join('\n')
  const projectId = projectKeysIn(bound).length > 0 ? ((await findConversationTenancy(conversationId))?.projectId ?? null) : null
  const [projectValue, styles] = await Promise.all([
    projectValuesFor(bound, projectId, organizationId),
    answers.some((message) => message.metadata?.citations !== undefined) ? citationStylesFor(organizationId) : null,
  ])
  return {
    ...page,
    messages: page.messages.map((message) =>
      withoutUnaskedCitations(
        message.role === 'assistant'
          ? {
              ...message,
              content: answerTextForAgent(message.content, {
                projectValue,
                cards: message.metadata?.cards,
                citations: message.metadata?.citations,
                answeredAt: message.createdAt,
                styles: styles ?? undefined,
              }),
            }
          : message,
        askedCitations
      )
    ),
  }
}
