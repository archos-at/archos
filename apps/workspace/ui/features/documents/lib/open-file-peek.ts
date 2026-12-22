import { toast } from 'sonner'
import { useChatStore } from '@/features/chat/store'
import { documentDisplayName } from '@/lib/documents/display-name'
import type { FileItem } from '../components/project-file-workspace'
import { useFilePreviewStore, type FilePreviewMode } from '../stores/file-preview-store'

let boundSubjectId: string | null = null
let unsubscribe: (() => void) | null = null

const clearBoundSubject = (): void => {
  if (!boundSubjectId) return
  const subject = useChatStore.getState().composerSubject
  if (subject?.resourceId === boundSubjectId) {
    useChatStore.getState().setComposerSubject(null)
  }
  boundSubjectId = null
}

const ensureCloseClearsSubject = (): void => {
  if (unsubscribe) return
  unsubscribe = useFilePreviewStore.subscribe((state, previous) => {
    if (!boundSubjectId || previous.file == null || state.file != null) return
    if (previous.keepsSubject) boundSubjectId = null
    else clearBoundSubject()
  })
}

export interface OpenFilePeekOptions {
  file: FileItem
  source: 'project' | 'office' | 'personal' | 'session' | null
  projectId?: string | null
  projectName?: string | null
  canCollaborate?: boolean
  bindComposerSubject?: boolean
  presentation?: FilePreviewMode
}

export function openFilePeek(options: OpenFilePeekOptions): void {
  const bind = options.bindComposerSubject !== false
  ensureCloseClearsSubject()
  const shelf =
    options.source === 'office' ? 'office_shelf' : options.source === 'session' ? 'session' : options.source === 'project' ? 'project' : undefined
  const subjectShelf = shelf ?? (options.source === 'personal' ? 'personal' : undefined)

  useFilePreviewStore.getState().open(options.file, options.presentation ?? 'peek', {
    projectId: options.source === 'project' ? (options.projectId ?? undefined) : undefined,
    projectName: options.projectName ?? undefined,
    scope: options.source === 'office' ? 'officeShelf' : options.source === 'personal' ? 'personal' : 'files',
    ...(shelf ? { shelf } : {}),
    canManage: false,
    canCollaborate: options.canCollaborate,
  })

  if (!bind) return

  boundSubjectId = options.file.id
  useChatStore.getState().setComposerSubject({
    resourceType: 'document',
    resourceId: options.file.id,
    title: documentDisplayName(options.file),
    filename: options.file.filename,
    ...(subjectShelf ? { shelf: subjectShelf } : {}),
  })
}

export function dropFileSubject(labels: { cleared: string; undo: string }): void {
  const preview = useFilePreviewStore.getState()
  const previous = {
    file: preview.file,
    mode: preview.mode,
    context: preview.context,
    subject: useChatStore.getState().composerSubject,
    chatId: useChatStore.getState().currentConversation?.id,
  }

  useChatStore.getState().setComposerSubject(null)
  preview.close()

  toast(labels.cleared, {
    action: {
      label: labels.undo,
      onClick: () => {
        if (useChatStore.getState().currentConversation?.id !== previous.chatId) return
        if (previous.file) {
          useFilePreviewStore.getState().open(previous.file, previous.mode, previous.context)
        }
        if (previous.subject) useChatStore.getState().setComposerSubject(previous.subject)
      },
    },
  })
}

export const resetFilePeekBinding = (): void => {
  boundSubjectId = null
  unsubscribe?.()
  unsubscribe = null
}
