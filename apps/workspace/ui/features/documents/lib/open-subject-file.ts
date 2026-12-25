'use client'

import type { ComposerSubject } from '@/features/chat/composer-types'
import { useChatStore } from '@/features/chat/store'
import { isMobileLayoutNow } from '@/hooks/use-is-mobile'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { fileItemFromStatus } from './document-question'
import { STATUS_FIELDS } from './document-status-reads'
import { refreshedFileFields } from './file-item'
import { openDocumentPeek, readDocumentStatus, type DocumentPeekTarget } from './open-filed-document'

const SOURCE: Record<NonNullable<ComposerSubject['shelf']>, DocumentPeekTarget['source']> = {
  project: 'project',
  office_shelf: 'office',
  personal: 'personal',
  session: 'session',
}

export const shownDocument = ({ file, hidden, mode }: Pick<ReturnType<typeof useFilePreviewStore.getState>, 'file' | 'hidden' | 'mode'>): string | null =>
  file && !hidden && !(mode === 'peek' && isMobileLayoutNow()) ? file.id : null

/** A phone has no room beside the answer, so the plan takes the screen there. */
export const presentationForAnswerPlace = (): DocumentPeekTarget['presentation'] => (isMobileLayoutNow() ? 'expanded' : undefined)

export function isDocumentShown(documentId: string): boolean {
  return shownDocument(useFilePreviewStore.getState()) === documentId
}

export async function refreshShownDocument(documentId: string): Promise<void> {
  if (useFilePreviewStore.getState().file?.id !== documentId) return
  const row = await readDocumentStatus(documentId)
  const held = useFilePreviewStore.getState().file
  if (!row || held?.id !== documentId) return
  const patch = refreshedFileFields(held, fileItemFromStatus(row), STATUS_FIELDS)
  if (patch) useFilePreviewStore.getState().patchFile(documentId, patch)
}

export async function openSubjectFile(subject: ComposerSubject, projectId: string | null | undefined): Promise<boolean> {
  const preview = useFilePreviewStore.getState()
  if (preview.file?.id === subject.resourceId) {
    preview.peek()
    return true
  }
  const source = subject.shelf ? SOURCE[subject.shelf] : projectId ? 'project' : 'session'
  return openDocumentPeek({
    documentId: subject.resourceId,
    source,
    projectId: source === 'project' ? projectId : null,
    stillWanted: () => useChatStore.getState().composerSubject?.resourceId === subject.resourceId,
  })
}
