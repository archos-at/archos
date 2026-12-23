'use client'

import { useMemo, type ReactNode } from 'react'
import { AnswerActions, type AnswerActionsProps } from '../AnswerActions'
import { NO_DOCUMENTS } from './answer-prose'

interface AnswerInTheRow extends Omit<AnswerActionsProps, 'className' | 'pending'> {
  offered: boolean
  /** Still being written, or failed: the row keeps its place and holds nothing to act on. */
  inert: boolean
}

export function useAnswerActions({ offered, inert, cards, conversationId, messageId, projectId, ...answer }: AnswerInTheRow): ReactNode {
  const content = inert ? '' : answer.content
  const body = inert ? '' : answer.body
  const lead = inert ? undefined : answer.lead
  const documents = inert ? NO_DOCUMENTS : answer.documents
  return useMemo(
    () =>
      offered ? (
        <AnswerActions
          content={content}
          body={body}
          lead={lead}
          documents={documents}
          cards={cards}
          conversationId={conversationId}
          messageId={messageId}
          projectId={projectId}
          pending={inert}
        />
      ) : null,
    [offered, content, body, lead, documents, cards, conversationId, messageId, projectId, inert]
  )
}
