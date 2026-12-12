import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { declareOrLeaveToReconcile } from '@/lib/documents/declare-changed'
import { markDocumentNotIndexed } from '@/lib/documents/repository'
import { findOfficeShelfDocument } from '@/lib/office-shelf/repository'
import { deleteSearchFacets } from '@/lib/search/facets-repository'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'

async function shelfDocument(session: AuthorizedSession, documentId: string) {
  const reader = await shelfReaderFor(session, { scope: 'office_shelf', projectId: null })
  return findOfficeShelfDocument(documentId, session.organizationId, reader)
}

export async function withholdText(session: AuthorizedSession, documentId: string): Promise<boolean> {
  const doc = await shelfDocument(session, documentId)
  if (!doc) return false
  await markDocumentNotIndexed(doc.id, session.organizationId)
  await deleteSearchFacets(session.organizationId, doc.id)
  return declareOrLeaveToReconcile(session.organizationId, [doc.id], 'licence hold')
}

export async function declareTextUse(session: AuthorizedSession, documentId: string): Promise<boolean> {
  const doc = await shelfDocument(session, documentId)
  if (!doc) return false
  return declareOrLeaveToReconcile(session.organizationId, [doc.id], 'text use')
}
