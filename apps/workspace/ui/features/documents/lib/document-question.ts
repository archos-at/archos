import type { ComposerSubject } from '@/features/chat/composer-types'
import { PERSONAL_CHAT_PATH } from '@/components/shell/rail-mode'
import { isUuid } from '@/lib/ids'
import type { FileItem } from '../file-types'
import { toFileItem, type DocumentWireRow } from './file-item'

export function documentAskQuestion(name: string, kind: 'open' | 'keyPoints' | 'oib' = 'open'): string {
  switch (kind) {
    case 'keyPoints':
      return `Was sind die Kernaussagen in „${name}“?`
    case 'oib':
      return `Welche OIB-Stellen gelten für „${name}“?`
    default:
      return `Was steht in „${name}“?`
  }
}

export type OutsideProjectShelf = 'office_shelf' | 'personal'

export type DocumentShelfPlace = { projectId: string } | { projectId: null; shelf: OutsideProjectShelf }

const OUTSIDE_PROJECT_SHELVES: readonly OutsideProjectShelf[] = ['office_shelf', 'personal']

export function documentQuestionHref(
  place: string | DocumentShelfPlace,
  documentId: string,
  options: { ask?: string; filename?: string } = {},
): string {
  const at: DocumentShelfPlace = typeof place === 'string' ? { projectId: place } : place
  const params = new URLSearchParams({ new: '1', doc: documentId })
  if (options.ask) params.set('ask', options.ask)
  if (options.filename) params.set('file', options.filename)
  if (at.projectId !== null) return `/app/projects/${encodeURIComponent(at.projectId)}/chat?${params.toString()}`
  params.set('shelf', at.shelf)
  return `${PERSONAL_CHAT_PATH}?${params.toString()}`
}

export interface DocumentQuestionArrival {
  ask: string
  subject: ComposerSubject | null
}

export function documentQuestionArrival(params: URLSearchParams | null | undefined): DocumentQuestionArrival | null {
  const documentId = params?.get('doc') ?? null
  const question = params?.get('ask') ?? ''
  if (documentId === null) return question ? { ask: question, subject: null } : null
  if (!documentId || !isUuid(documentId)) return null
  const filename = params?.get('file') ?? null
  const shelf = OUTSIDE_PROJECT_SHELVES.find((value) => value === params?.get('shelf'))
  if (!shelf) return null
  return {
    ask: question,
    subject: { resourceType: 'document', resourceId: documentId, filename, title: filename, shelf },
  }
}

export function documentFilesHref(projectId: string, documentId: string): string {
  return `/app/projects/${encodeURIComponent(projectId)}/files?doc=${encodeURIComponent(documentId)}`
}

export function projectIdFromDocumentHref(href: string | null | undefined): string | null {
  if (!href) return null
  const match = /^\/app\/projects\/([^/?#]+)\/files(?:[/?#]|$)/.exec(href)
  return match ? decodeURIComponent(match[1]) : null
}

type DocumentStatusBody = Pick<DocumentWireRow, 'id' | 'filename'> &
  Partial<Omit<DocumentWireRow, 'authoredBy'>> & { authoredBy?: DocumentWireRow['authoredBy'] | null }

export function fileItemFromStatus(body: DocumentStatusBody): FileItem {
  const authoredBy = body.authoredBy ?? undefined
  const row: DocumentWireRow = {
    ...body,
    authoredBy,
    fileSize: body.fileSize ?? null,
    contentType: body.contentType ?? null,
    status: body.status ?? null,
    createdAt: body.createdAt ?? new Date().toISOString(),
  }
  return { ...toFileItem(row), authoredBy, pageFacts: body.pageFacts }
}
