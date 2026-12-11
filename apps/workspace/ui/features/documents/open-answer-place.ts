import { pointAnswerPlace, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { openDocumentPeek } from './lib/open-filed-document'
import { isDocumentShown } from './lib/open-subject-file'

export interface AnswerPlaceTarget {
  messageId: string
  documentId: string
  letter: string
  projectId?: string | null
}

export async function openAnswerPlace(
  { messageId, documentId, letter, projectId }: AnswerPlaceTarget,
  open: typeof openDocumentPeek = openDocumentPeek
): Promise<boolean> {
  const { picked, pointed } = useAnswerOnPlan.getState()
  const key = pointAnswerPlace(messageId, letter, 'text', documentId)
  if (isDocumentShown(documentId)) return true
  const stillWanted = () => useAnswerOnPlan.getState().pointed?.key === key
  const opened = await open({ documentId, projectId, source: projectId ? 'project' : 'session', stillWanted })
  if (opened || !stillWanted()) return true
  useAnswerOnPlan.setState({ picked, pointed })
  return false
}
