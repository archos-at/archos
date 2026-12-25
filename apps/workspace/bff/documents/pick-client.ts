import { documentTitle } from '@/lib/documents/display-name'
import { isPage } from '@/lib/pages/page-document'

export type PickableShelf = 'project' | 'office'

export interface PickableDocument {
  id: string
  name: string
  isPage: boolean
  folder: string | null
  version: string | null
  updatedAt: string | null
}

interface ListedDocumentRow {
  id: string
  filename: string
  displayName?: string | null
  contentType?: string | null
  authoredBy?: string | null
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

const PICK_LIMIT = 50

export async function searchDocuments(projectId: string, shelf: PickableShelf, q: string, signal?: AbortSignal): Promise<PickableDocument[]> {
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
    isPage: isPage(doc),
    folder: folderOf(doc),
    version: versionOf(doc),
    updatedAt: doc.updatedAt ?? null,
  }))
}
