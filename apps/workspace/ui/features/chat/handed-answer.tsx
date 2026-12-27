'use client'

import { useMemo, type JSX } from 'react'
import type { HandedAnswer as Answer } from '@/lib/project-issues/wire'
import { AgentResponse } from './components/AgentResponse'
import { mapServerMessageToChatMessage } from './lib/server-message-mapper'

/** An answer shown away from its chat, to someone who may not open that chat. */
export function HandedAnswer({ answer }: { answer: Answer }): JSX.Element | null {
  const message = useMemo(
    () =>
      mapServerMessageToChatMessage({
        id: 'handed-over',
        role: 'assistant',
        content: answer.content,
        createdAt: answer.answeredAt,
        metadata: answer.metadata,
      }),
    [answer]
  )
  return message && <AgentResponse readOnly content={message.content} citations={message.citations} cards={message.cards} />
}
