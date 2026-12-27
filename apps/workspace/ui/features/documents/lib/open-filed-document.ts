'use client'

import type { DocumentAuthor } from '@/lib/db/schema/documents'
import type { InFlight } from '@/lib/documents/in-flight'
import type { RevisionFacts } from '@/lib/documents/revision-facts'
import type { RevisionLinks } from '@/lib/documents/revision-links'
import { readQuarantineVerdict, type QuarantineVerdict } from '@/lib/upload-screening/quarantine'
import type { FilePreviewMode } from '../stores/file-preview-store'
import { fileItemFromStatus } from './document-question'
import { openFilePeek } from './open-file-peek'

export interface DocumentStatusRow {
  id: string
  filename: string
  displayName: string | null
  fileSize: number | null
  contentType: string | null
  contentHash: string | null
  status: string | null
  createdAt: string
  errorMessage: string | null
  quarantine: QuarantineVerdict | null
  inFlight: InFlight | null
  summary: string | null
  pageCount: number | null
  chunkCount: number | null
  contentTypes: string[] | null
  tags: string[] | null
  topics: string[] | null
  versionCount: number | null
  authoredBy: DocumentAuthor | null
  currentRevisionId: string | null
  revisionFacts: RevisionFacts | null
  revision: RevisionLinks | null
}

export interface FiledDocumentTarget {
  documentId: string
  projectId: string
  projectName?: string | null
  canCollaborate?: boolean
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : null

function revisionLinksOf(value: unknown): RevisionLinks | null {
  const links = record(value)
  if (!links || !Array.isArray(links.supersedes)) return null
  const newer = record(links.supersededBy)
  const supersededBy =
    newer && typeof newer.id === 'string' && typeof newer.filename === 'string'
      ? { id: newer.id, filename: newer.filename }
      : null
  return { ...(value as RevisionLinks), supersededBy }
}

function statusRow(body: unknown): DocumentStatusRow | null {
  if (typeof body !== 'object' || body === null) return null
  const row: Record<string, unknown> = { ...body }
  const text = (key: string): string | null => (typeof row[key] === 'string' ? row[key] : null)
  const count = (key: string): number | null => (typeof row[key] === 'number' ? row[key] : null)
  const list = (key: string): string[] | null => {
    const value = row[key]
    return Array.isArray(value) && value.every((entry) => typeof entry === 'string') ? value : null
  }
  const id = text('id')
  const filename = text('filename')
  if (!id || !filename) return null
  return {
    id,
    filename,
    displayName: text('displayName'),
    fileSize: count('fileSize'),
    contentType: text('contentType'),
    contentHash: text('contentHash'),
    status: text('status'),
    createdAt: text('createdAt') ?? new Date().toISOString(),
    errorMessage: text('errorMessage'),
    quarantine: readQuarantineVerdict(row.quarantine),
    inFlight: record(row.inFlight) as InFlight | null,
    summary: text('summary'),
    pageCount: count('pageCount'),
    chunkCount: count('chunkCount'),
    contentTypes: list('contentTypes'),
    tags: list('tags'),
    topics: list('topics'),
    versionCount: count('versionCount'),
    authoredBy: text('authoredBy') === 'agent' ? 'agent' : null,
    currentRevisionId: text('currentRevisionId'),
    revisionFacts: record(row.revisionFacts) as RevisionFacts | null,
    revision: revisionLinksOf(row.revision),
  }
}

export interface DocumentPeekTarget {
  documentId: string
  source: 'project' | 'office' | 'personal' | 'session'
  projectId?: string | null
  projectName?: string | null
  canCollaborate?: boolean
  presentation?: FilePreviewMode
  stillWanted?: () => boolean
  /** False when the caller shows the document another way once it is read: the peek stays closed. */
  beforeOpen?: (row: DocumentStatusRow) => boolean
}

export async function readDocumentStatus(documentId: string): Promise<DocumentStatusRow | null> {
  try {
    const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/status`)
    if (!response.ok) return null
    return statusRow(await response.json())
  } catch (error) {
    console.debug('[documents] could not read the document to open', error)
    return null
  }
}

export async function openDocumentPeek(target: DocumentPeekTarget): Promise<boolean> {
  const row = await readDocumentStatus(target.documentId)
  if (!row) return false
  if (target.stillWanted && !target.stillWanted()) return true
  if (target.beforeOpen && !target.beforeOpen(row)) return true

  const file = fileItemFromStatus(row)
  openFilePeek({
    file: row.authoredBy === 'agent' ? { ...file, authoredBy: 'agent' } : file,
    source: target.source,
    projectId: target.projectId,
    projectName: target.projectName,
    canCollaborate: target.canCollaborate,
    presentation: target.presentation,
    bindComposerSubject: false,
  })
  return true
}

export function openFiledDocument(target: FiledDocumentTarget): Promise<boolean> {
  return openDocumentPeek({ ...target, source: 'project' })
}
