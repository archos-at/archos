import { documents, type Document } from '@/lib/db/schema/documents'

export type ShelvedDocument = Pick<Document, 'id' | 'organizationId' | 'scope' | 'folderId' | 'filename' | 'contentType' | 'authoredBy'>

export const shelvedDocumentColumns = {
  id: documents.id,
  organizationId: documents.organizationId,
  scope: documents.scope,
  folderId: documents.folderId,
  filename: documents.filename,
  contentType: documents.contentType,
  authoredBy: documents.authoredBy,
}
