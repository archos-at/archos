import { changeDocuments } from '@/lib/documents/document-changes'
import { refusalOf } from '@/adapters/api/api-error'
import { deleteSessionDocument } from '@/adapters/api/session-documents-client'

const DELETE_ROUTE: Record<'project' | 'office_shelf' | 'personal', (id: string) => string> = {
  project: (id) => `/api/documents/${encodeURIComponent(id)}`,
  office_shelf: (id) => `/api/documents/${encodeURIComponent(id)}`,
  personal: (id) => `/api/documents/${encodeURIComponent(id)}`,
}

export async function deleteShelfDocument(
  shelf: 'project' | 'office_shelf' | 'personal' | 'session',
  documentId: string
): Promise<void> {
  if (shelf === 'session') return deleteSessionDocument(documentId)
  const response = await changeDocuments(DELETE_ROUTE[shelf](documentId), { method: 'DELETE' })
  if (response.ok || response.status === 404) return
  throw await refusalOf(response, 'Delete failed')
}
