'use client'

import type { JSX } from 'react'
import { ShownByAnswer } from '@/features/cad'
import { answerShowedModel } from '../../lib/open-model-words'
import { useChatStore } from '../../store'

/** The control for what this answer highlighted in the open model, above the words about it. */
export function AnswerInModel({ answerId }: { answerId?: string }): JSX.Element | null {
  const projectId = useChatStore((state) => state.projectId)
  const showed = useChatStore(
    (state) => answerId !== undefined && answerShowedModel(state.currentConversation?.messages ?? [], answerId)
  )
  return showed && projectId && answerId ? <ShownByAnswer projectId={projectId} answerId={answerId} /> : null
}
