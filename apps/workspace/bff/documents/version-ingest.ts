import 'server-only'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { resolvePeople } from '@/lib/sharing/directory'
import type { FilesAgentAuthorship } from '../files-contract/types.generated'
import { declareOrLeaveToReconcile } from './declare-changed'

export async function ingestPublishedUpload(organizationId: string, document: Document, version: DocumentVersion): Promise<void> {
  if (version.contentHash !== null && version.contentHash === document.screenedHash) return
  await declareOrLeaveToReconcile(organizationId, [document.id], 'published version')
}

export async function agentProvenance(
  organizationId: string,
  document: Document,
  version: DocumentVersion,
): Promise<FilesAgentAuthorship> {
  const signedOffBy = version.approvedBy ?? version.publishedBy
  const signedOffAt = version.approvedAt ?? version.publishedAt
  const approver = signedOffBy ? (await resolvePeople(organizationId, [signedOffBy])).get(signedOffBy) : undefined
  return {
    approved_by: approver?.name ?? null,
    approved_at: signedOffAt?.toISOString() ?? null,
    producer: document.authoredByProducer,
  }
}
