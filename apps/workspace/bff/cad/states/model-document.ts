import 'server-only'
import type { Document } from '@/lib/db/schema/documents'
import type { AuthorizedSession } from '@/lib/auth/types'
import { internalRead } from '@/lib/documents/document-reader'
import { findDocumentInOrg, folderIsInBin } from '@/lib/documents/repository'
import { uploadDocument, type UploadDocumentInput, type UploadDocumentResult } from '@/lib/documents/shelf-upload'
import type { CadModel } from '@/lib/db/schema/cad'
import { setDocument } from './state-repository'

/** The model's one document where it is now, or null once somebody deleted it. */
export async function documentOf(model: CadModel): Promise<Document | null> {
  if (!model.documentId) return null
  const document = await findDocumentInOrg(model.documentId, model.organizationId, internalRead('identity'))
  if (!document || document.projectId !== model.projectId || document.lifecycle !== 'active') return null
  return (await folderIsInBin(model.organizationId, document.folderId)) ? null : document
}

/** Every version of a model goes to the document it already has, whatever that is called by now. */
export async function fileModelVersion(
  session: AuthorizedSession,
  model: CadModel,
  document: Document | null,
  upload: Pick<UploadDocumentInput, 'file' | 'automatic'> & { folderId: string | null },
  request: Request
): Promise<UploadDocumentResult> {
  const place = document ? { folderId: document.folderId, onConflict: { replaces: document.id } } : { folderId: upload.folderId, onConflict: 'keep_both' as const }
  const filed = await uploadDocument(session, { ...upload, ...place, projectId: model.projectId }, request)
  if (filed.documentId !== model.documentId) await setDocument({ ...model, modelId: model.id }, filed.documentId)
  return filed
}
