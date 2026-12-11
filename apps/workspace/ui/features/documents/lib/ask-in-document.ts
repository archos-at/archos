import { holdAskFrame, type FramedRegion } from '@/features/chat/lib/ask-frame'
import { documentThread } from '@/lib/annotations/client'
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

export async function askInDocumentConversation({
  projectId,
  file,
  scope = 'files',
  frame = null,
  navigate,
  resolveThread = documentThread,
}: AskInDocument): Promise<void> {
  if (frame) holdAskFrame(file.id, frame)
  const conversationId = await resolveThread(file.id, { title: documentDisplayName(file) })
  const preview = useFilePreviewStore.getState()
  if (preview.file?.id === file.id) preview.peek()
  else preview.open(file, 'peek', { projectId: projectId ?? undefined, scope })
  preview.beginHandoff()
  navigate(conversationHref(conversationId, projectId))
}
