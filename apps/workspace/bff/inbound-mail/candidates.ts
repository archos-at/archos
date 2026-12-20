import 'server-only'

import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import type { InboundMailPartRow, InboundMailRow } from '@/lib/db/schema/inbound-mail'
import { MAIL_THREAD_MAX_ENTRIES, MAIL_THREAD_MAX_RENDERED_BYTES } from '@/lib/mail-thread/mail-thread-vocabulary'
import {
  domainOf,
  MAX_SHOWN_THREAD_CANDIDATES,
  threadPreselection,
  type SenderEvidence,
  type ThreadMatch,
} from '@/lib/mail-thread/mail-threading'
import type {
  InboundMailDocumentRefView,
  InboundMailFiledAsView,
  InboundMailRevisionCandidateView,
  InboundMailThreadCandidateView,
} from './inbound-mail-wire'
import {
  findCandidateDocuments,
  findThreadDocuments,
  findVersionNumbers,
  type CandidateDocument,
  type ThreadDocument,
} from './repository'

export function senderEvidenceOf(
  mail: Pick<InboundMailRow, 'senderTrust' | 'senderFlags' | 'signedHeaders' | 'senderAddress'>,
): SenderEvidence {
  return {
    senderTrust: mail.senderTrust ?? 'external_unverified',
    senderFlags: mail.senderFlags,
    signedHeaders: mail.signedHeaders,
    senderDomain: domainOf(mail.senderAddress),
  }
}

export function threadIsFull(thread: Pick<ThreadDocument, 'entryCount' | 'renderedBytes'>): boolean {
  return thread.entryCount >= MAIL_THREAD_MAX_ENTRIES || thread.renderedBytes >= MAIL_THREAD_MAX_RENDERED_BYTES
}

const readable = (folderId: string | null, hidden: ReadonlySet<string>): boolean => folderId === null || !hidden.has(folderId)

export function threadCandidatesFor(
  matches: readonly ThreadMatch[],
  sender: SenderEvidence,
  threads: ReadonlyMap<string, ThreadDocument>,
  hiddenFolders: ReadonlySet<string>,
): { shown: InboundMailThreadCandidateView[]; hidden: number } {
  const shown: InboundMailThreadCandidateView[] = []
  let hidden = 0
  for (const match of matches) {
    const thread = threads.get(match.threadId)
    if (!thread) continue
    if (!readable(thread.folderId, hiddenFolders)) {
      hidden += 1
      continue
    }
    if (shown.length >= MAX_SHOWN_THREAD_CANDIDATES) continue
    const full = threadIsFull(thread)
    const { preselected, blocks } = threadPreselection(match, sender, thread)
    shown.push({
      threadId: thread.threadId,
      documentId: thread.documentId,
      name: thread.name,
      folderPath: thread.folderPath,
      nextVersion: thread.nextVersion,
      strength: match.strength,
      preselected: preselected && !full,
      blocks,
      full,
    })
  }
  return { shown, hidden }
}

export interface PartCandidates {
  duplicateOf: InboundMailDocumentRefView | null
  revisionCandidate: InboundMailRevisionCandidateView | null
  revisionCandidateHidden: boolean
}

const refOf = (document: CandidateDocument): InboundMailDocumentRefView => ({
  documentId: document.documentId,
  name: document.name,
  folderPath: document.folderPath,
})

export function partCandidatesFor(
  part: Pick<InboundMailPartRow, 'duplicateOfDocumentId' | 'revisionCandidateDocumentId'>,
  documents: ReadonlyMap<string, CandidateDocument>,
  hiddenFolders: ReadonlySet<string>,
): PartCandidates {
  const duplicate = part.duplicateOfDocumentId ? documents.get(part.duplicateOfDocumentId) : undefined
  const revision = part.revisionCandidateDocumentId ? documents.get(part.revisionCandidateDocumentId) : undefined
  const revisionReadable = revision !== undefined && readable(revision.folderId, hiddenFolders)
  return {
    duplicateOf: duplicate && readable(duplicate.folderId, hiddenFolders) ? refOf(duplicate) : null,
    revisionCandidate:
      revision && revisionReadable
        ? {
            ...refOf(revision),
            nextVersion: revision.nextVersion,
            ...(revision.openDraftVersion ? { openDraftVersion: revision.openDraftVersion } : {}),
          }
        : null,
    revisionCandidateHidden: revision !== undefined && !revisionReadable,
  }
}

export function filedAsFor(
  part: Pick<InboundMailPartRow, 'kind' | 'documentId' | 'documentVersionId'>,
  documents: ReadonlyMap<string, CandidateDocument>,
  versions: ReadonlyMap<string, number>,
  hiddenFolders: ReadonlySet<string>,
): InboundMailFiledAsView | null {
  const document = part.documentId ? documents.get(part.documentId) : undefined
  if (!document || !readable(document.folderId, hiddenFolders)) return null
  return {
    name: part.kind === 'message' ? document.name.replace(/\.md$/i, '') : document.name,
    folderPath: document.folderPath,
    version: part.documentVersionId ? (versions.get(part.documentVersionId) ?? null) : null,
  }
}

export interface ViewerCandidates {
  threads(mail: Pick<InboundMailRow, 'threadMatch' | 'senderTrust' | 'senderFlags' | 'signedHeaders' | 'senderAddress'>): {
    shown: InboundMailThreadCandidateView[]
    hidden: number
  }
  part(part: Pick<InboundMailPartRow, 'duplicateOfDocumentId' | 'revisionCandidateDocumentId'>): PartCandidates
  readsFolder(folderId: string | null): boolean
  readsDocument(documentId: string): boolean
  filedAs(part: Pick<InboundMailPartRow, 'kind' | 'documentId' | 'documentVersionId'>): InboundMailFiledAsView | null
}

export async function candidatesFor(
  session: AuthorizedSession,
  projectId: string,
  mails: ReadonlyArray<Pick<InboundMailRow, 'threadMatch'>>,
  parts: ReadonlyArray<Pick<InboundMailPartRow, 'duplicateOfDocumentId' | 'revisionCandidateDocumentId' | 'documentId' | 'documentVersionId'>>,
): Promise<ViewerCandidates> {
  const threadIds = mails.flatMap((mail) => mail.threadMatch.map((match) => match.threadId))
  const documentIds = parts.flatMap((part) =>
    [part.duplicateOfDocumentId, part.revisionCandidateDocumentId, part.documentId].filter((id): id is string => id !== null),
  )
  const versionIds = parts.flatMap((part) => (part.documentVersionId ? [part.documentVersionId] : []))
  const [threadRows, documentRows, versions, hiddenIds] = await Promise.all([
    findThreadDocuments(projectId, threadIds),
    findCandidateDocuments(projectId, documentIds),
    findVersionNumbers(projectId, versionIds),
    getHiddenFolderIds(session, projectId),
  ])
  const threads = new Map(threadRows.map((thread) => [thread.threadId, thread]))
  const documents = new Map(documentRows.map((document) => [document.documentId, document]))
  const hidden = new Set(hiddenIds)
  return {
    threads: (mail) => threadCandidatesFor(mail.threadMatch, senderEvidenceOf(mail), threads, hidden),
    part: (part) => partCandidatesFor(part, documents, hidden),
    readsFolder: (folderId) => readable(folderId, hidden),
    readsDocument: (documentId) => {
      const document = documents.get(documentId)
      return document !== undefined && readable(document.folderId, hidden)
    },
    filedAs: (part) => filedAsFor(part, documents, versions, hidden),
  }
}
