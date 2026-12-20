import { useChatStore } from '@/features/chat/store'
import type { ComposerSubject } from '@/features/chat/composer-types'
import type { DraftMention } from '@/lib/mentions/mention-text'
import { documentDisplayName } from '@/lib/documents/display-name'
import type { FileItem } from '../components/project-file-workspace'
import { documentAskQuestion, documentQuestionHref, type DocumentShelfPlace } from './document-question'
import { useFilePreviewStore, type FilePreviewContext } from '../stores/file-preview-store'

export { documentAskQuestion }

export type AskAboutFileOptions = DocumentShelfPlace & {
  file: FileItem
  ask?: string
  mentions?: DraftMention[]
  navigate: (href: string) => void
}

function peekContextOf(place: DocumentShelfPlace): FilePreviewContext {
  if (place.projectId !== null) return { projectId: place.projectId, scope: 'files' }
  return place.shelf === 'personal'
    ? { projectId: undefined, projectName: undefined, scope: 'personal', shelf: null }
    : { projectId: undefined, projectName: undefined, scope: 'officeShelf', shelf: 'office_shelf' }
}

export function askAboutFile(options: AskAboutFileOptions): void {
  const place: DocumentShelfPlace =
    options.projectId !== null ? { projectId: options.projectId } : { projectId: null, shelf: options.shelf }
  const name = documentDisplayName(options.file)
  const ask = options.ask?.trim() ?? ''
  const preview = useFilePreviewStore.getState()
  if (preview.file?.id === options.file.id) {
    preview.peek()
  } else {
    preview.open(options.file, 'peek', peekContextOf(place))
  }
  preview.beginHandoff()

  const subject: ComposerSubject = {
    resourceType: 'document',
    resourceId: options.file.id,
    title: name,
    filename: options.file.filename,
    shelf: place.projectId !== null ? 'project' : place.shelf,
  }
  const href = documentQuestionHref(
    place,
    options.file.id,
    ask ? { ask, filename: options.file.filename } : { filename: options.file.filename },
  )
  const chat = useChatStore.getState()
  if (!chat.currentUserId) {
    options.navigate(href)
    return
  }
  const alreadyThisFile = chat.currentConversation?.subjectResourceId === options.file.id
  if (!alreadyThisFile) {
    chat.startNewSessionDraft()
  }
  chat.setComposerPrefill(ask, options.mentions, subject)
  options.navigate(href)
}
