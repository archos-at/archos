import type { ComposerSubject } from '@/features/chat/composer-types'
import { PERSONAL_CHAT_PATH } from '@/components/shell/rail-mode'
import { isUuid } from '@/lib/ids'
import type { DocumentAuthor } from '@/lib/db/schema/documents'
import type { InFlight } from '@/lib/documents/in-flight'
import type { ModelCopy } from '@/lib/documents/model-copy'
import type { PhotoCapture } from '@/lib/documents/photo-capture'
import type { RevisionFacts } from '@/lib/documents/revision-facts'
import type { RevisionLinks } from '@/lib/documents/revision-links'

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

export function fileItemFromStatus(body: {
  id: string
  filename: string
  displayName?: string | null
  modelCopy?: ModelCopy | null
  inFlight?: InFlight | null
  fileSize?: number | null
  contentType?: string | null
  contentHash?: string | null
  status?: string | null
  createdAt?: string | Date
  errorMessage?: string | null
  summary?: string | null
  pageCount?: number | null
  chunkCount?: number | null
  contentTypes?: string[] | null
  tags?: string[] | null
  topics?: string[] | null
  capture?: PhotoCapture | null
  authoredBy?: DocumentAuthor | null
  versionCount?: number | null
  revisionFacts?: RevisionFacts | null
  revision?: RevisionLinks | null
}): {
  id: string
  filename: string
  displayName: string | null
  modelCopy: ModelCopy | null
  inFlight: InFlight | null
  fileSize: number | null
  contentType: string | null
  contentHash?: string | null
  status: string | null
  folderId: null
  createdAt: string
  errorMessage: string | null
  summary: string | null
  pageCount: number | null
  chunkCount: number | null
  contentTypes: string[] | null
  tags: string[] | null
  topics: string[] | null
  capture: PhotoCapture | null
  authoredBy?: DocumentAuthor
  versionCount: number | null
  revisionFacts: RevisionFacts | null
  revision: RevisionLinks | null
} {
  return {
    id: body.id,
    filename: body.filename,
    displayName: body.displayName ?? null,
    modelCopy: body.modelCopy ?? null,
    inFlight: body.inFlight ?? null,
    fileSize: body.fileSize ?? null,
    contentType: body.contentType ?? null,
    ...(body.contentHash !== undefined ? { contentHash: body.contentHash } : {}),
    status: body.status ?? null,
    folderId: null,
    createdAt:
      typeof body.createdAt === 'string'
        ? body.createdAt
        : (body.createdAt?.toISOString() ?? new Date().toISOString()),
    errorMessage: body.errorMessage ?? null,
    summary: body.summary ?? null,
    pageCount: body.pageCount ?? null,
    chunkCount: body.chunkCount ?? null,
    contentTypes: body.contentTypes ?? null,
    tags: body.tags ?? null,
    topics: body.topics ?? null,
    capture: body.capture ?? null,
    versionCount: body.versionCount ?? null,
    revisionFacts: body.revisionFacts ?? null,
    revision: body.revision ?? null,
    ...(body.authoredBy ? { authoredBy: body.authoredBy } : {}),
  }
}
