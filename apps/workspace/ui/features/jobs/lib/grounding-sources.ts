import { documentTitle } from '@/lib/documents/display-name'

export type DocumentShelf = 'project' | 'office'

export interface PickableDocument {
  id: string
  name: string
  folder: string | null
  version: string | null
  updatedAt: string | null
}

export interface DocumentDetail {
  folder: string | null
  version: string | null
}

interface ListedDocumentRow {
  id: string
  filename: string
  displayName?: string | null
  originPath?: string | null
  versionCount?: number | null
  revisionFacts?: { revision?: string | null } | null
  updatedAt?: string
}

const folderOf = (row: ListedDocumentRow): string | null => {
  const path = row.originPath?.replace(/\\/g, '/') ?? ''
  const cut = path.lastIndexOf('/')
  return cut > 0 ? path.slice(0, cut).replace(/^\/+/, '') : null
}

const versionOf = (row: ListedDocumentRow): string | null =>
  row.revisionFacts?.revision ?? (row.versionCount && row.versionCount > 1 ? `V${row.versionCount}` : null)

export interface PickableNorm {
  id: string
  short: string
  title: string
}

const PICK_LIMIT = 50

export async function searchDocuments(
  projectId: string,
  shelf: DocumentShelf,
  q: string,
  signal?: AbortSignal,
): Promise<PickableDocument[]> {
  const query = new URLSearchParams({ limit: String(PICK_LIMIT), subtree: 'true' })
  if (shelf === 'project') query.set('projectId', projectId)
  else query.set('scope', 'office_shelf')
  if (q.trim()) query.set('q', q.trim())
  const response = await fetch(`/api/documents?${query.toString()}`, { signal })
  if (!response.ok) throw new Error(`Failed to list documents: ${response.status}`)
  const body = (await response.json()) as { documents?: ListedDocumentRow[] }
  return (body.documents ?? []).map((doc) => ({
    id: doc.id,
    name: documentTitle(doc),
    folder: folderOf(doc),
    version: versionOf(doc),
    updatedAt: doc.updatedAt ?? null,
  }))
}

export async function searchNorms(q: string, signal?: AbortSignal): Promise<PickableNorm[]> {
  const query = new URLSearchParams({ limit: String(PICK_LIMIT) })
  if (q.trim()) query.set('topic', q.trim())
  const response = await fetch(`/api/norms?${query.toString()}`, { signal })
  if (!response.ok) throw new Error(`Failed to list norms: ${response.status}`)
  const body = (await response.json()) as { norms?: PickableNorm[] }
  return (body.norms ?? []).map((norm) => ({ id: norm.id, short: norm.short, title: norm.title }))
}
