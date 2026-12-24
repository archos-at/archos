'use client'

import type { JSX } from 'react'
import { ShownByAnswer } from '@/features/cad'
import { answerHasModelElements } from '../../lib/open-model-words'
import { useChatStore } from '../../store'

/** The control for the elements of the open model this answer highlighted or read, above the words about it. */
export function AnswerInModel({ answerId }: { answerId?: string }): JSX.Element | null {
  const projectId = useChatStore((state) => state.projectId)
  const showed = useChatStore(
    (state) => answerId !== undefined && answerHasModelElements(state.currentConversation?.messages ?? [], answerId)
  )
  return showed && projectId && answerId ? <ShownByAnswer projectId={projectId} answerId={answerId} /> : null
}
