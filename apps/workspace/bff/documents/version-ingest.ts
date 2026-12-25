import 'server-only'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { resolvePeople } from '@/lib/sharing/directory'
import type { FilesAgentAuthorship, FilesPriority } from '../files-contract/types.generated'
import { declareDocuments } from '../files/declaration'
import { isNamespacedAgentDocument } from './agent-namespace'
import { declareOrLeaveToReconcile } from './declare-changed'
import type { DocumentStatus } from './document-status'
import { findPublishedVersion } from './version-repository'

export class AgentAuthoredDocumentNotIndexableError extends Error {
  constructor(readonly documentId: string) {
    super(`document ${documentId} was written by a machine and is not a published version, so it must not be indexed`)
    this.name = 'AgentAuthoredDocumentNotIndexableError'
  }
}

export interface RedeclaredDocument {
  status: Extract<DocumentStatus, 'pending' | 'failed'>
}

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

export async function redeclareDocument(
  organizationId: string,
  document: Document,
  priority: FilesPriority,
): Promise<RedeclaredDocument> {
  const [answered] = await declareDocuments(organizationId, [document.id], { readAgain: true, priority })
  return { status: !answered || answered.state === 'failed' ? 'failed' : 'pending' }
}

export async function redispatchPublishedVersion(
  organizationId: string,
  document: Document,
  priority: FilesPriority,
): Promise<RedeclaredDocument> {
  const version = await findPublishedVersion(document.id, organizationId)
  if (!version || !isNamespacedAgentDocument(document)) {
    throw new AgentAuthoredDocumentNotIndexableError(document.id)
  }
  return redeclareDocument(organizationId, document, priority)
}
