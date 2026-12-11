import { dropAskFrame, holdAskFrame, type FramedRegion } from '@/features/chat/ask-frame'
import { AnnotationRequestError, documentThread } from '@/lib/annotations/client'
import { documentDisplayName } from '@/lib/documents/display-name'
import type { DocumentScope } from '../components/document-actions'
import type { FileItem } from '../components/project-file-workspace'
import { conversationHref } from './conversation-href'
import { useFilePreviewStore } from '../stores/file-preview-store'

export interface AskInDocument {
  projectId: string | null
  file: FileItem
  scope?: DocumentScope
  frame?: FramedRegion | null
  navigate: (href: string) => void
  resolveThread?: typeof documentThread
}

export type AskInDocumentOutcome = 'opened' | 'refused' | 'failed'

export async function askInDocumentConversation({
  projectId,
  file,
  scope = 'files',
  frame = null,
  navigate,
  resolveThread = documentThread,
}: AskInDocument): Promise<AskInDocumentOutcome> {
  let conversationId: string
  try {
    conversationId = await resolveThread(file.id, { title: documentDisplayName(file) })
  } catch (error) {
    dropAskFrame(file.id)
    return error instanceof AnnotationRequestError && error.status === 403 ? 'refused' : 'failed'
  }
  if (frame) holdAskFrame(file.id, frame)
  const preview = useFilePreviewStore.getState()
  if (preview.file?.id === file.id) preview.peek()
  else preview.open(file, 'peek', { projectId: projectId ?? undefined, scope })
  preview.beginHandoff()
  navigate(conversationHref(conversationId, projectId))
  return 'opened'
}
