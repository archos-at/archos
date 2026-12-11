import { pointAnswerPlace } from '@/features/chat/answer-on-plan'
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
): Promise<void> {
  pointAnswerPlace(messageId, letter, 'text')
  if (isDocumentShown(documentId)) return
  await open({ documentId, projectId, source: projectId ? 'project' : 'session' })
}
