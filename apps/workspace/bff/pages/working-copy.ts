import 'server-only'
import type { DocumentSubmitActor, DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import type { PageRow } from '@/lib/db/schema/pages'
import { answered } from '@/lib/documents/file-answers'
import { fileOf } from '@/lib/documents/file-of'
import { readNewestFile } from '@/lib/documents/read-newest-file'
import { findOpenVersion, findPublishedVersion, latestRoundOf } from '@/lib/documents/version-repository'
import { files } from '@/lib/files/client'
import { isPage } from './page-document'
import { EMPTY_PAGE_HASH } from './empty-page'
import { settlesByItself, type AgentEdit, type PageStanding } from './page-wire'
import { findPage, findVersionByPersonBefore } from './repository'

export interface WorkingCopy {
  document: Document
  page: PageRow | null
  standing: PageStanding
  published: DocumentVersion | null
  draft: DocumentVersion | null
  fileId: string
  contentHash: string
}

function standingOf(draft: DocumentVersion | null, page: PageRow | null, inReview: boolean): PageStanding {
  if (!draft) return 'settled'
  if (inReview) return 'in_review'
  if (draft.createdByActor === 'agent') return 'agent_edit'
  return page?.settlesAt || page?.held ? 'typing' : 'draft'
}

export async function workingCopyOf(document: Document): Promise<WorkingCopy> {
  const { id, organizationId } = document
  const [page, draft, published] = await Promise.all([
    findPage(id, organizationId),
    findOpenVersion(id, organizationId),
    findPublishedVersion(id, organizationId),
  ])
  const round = draft ? await latestRoundOf(draft.id, organizationId) : null
  const current = draft ?? published ?? document
  return {
    document,
    page,
    draft,
    published,
    standing: standingOf(draft, page, round?.outcome === 'requested'),
    fileId: fileOf(current),
    contentHash: current.contentHash ?? '',
  }
}

/** The text the agent's edits were made over: null where a person wrote last, `before` null where there was no text. */
export async function agentEditOf({ document, draft, published }: WorkingCopy): Promise<{ made: DocumentVersion; before: DocumentVersion | null } | null> {
  const made = draft ?? published
  if (made?.createdByActor !== 'agent') return null
  const before = await findVersionByPersonBefore(document.id, document.organizationId, made.versionNumber)
  return { made, before: before?.contentHash === EMPTY_PAGE_HASH ? null : before }
}

export async function agentEditView(working: WorkingCopy): Promise<AgentEdit | null> {
  const edit = await agentEditOf(working)
  return edit && { versionId: edit.made.id, beforeVersionId: edit.before?.id ?? null }
}

export const readWorkingCopy = <Read>(document: Document, read: (working: WorkingCopy) => Promise<Read>): Promise<Read> =>
  readNewestFile(() => workingCopyOf(document), read)

export const writtenBy = (copied: DocumentVersion | null): DocumentSubmitActor => copied?.createdByActor ?? 'human'

export interface NewestBytes {
  fileId: string
  size: number
  writtenBy: DocumentSubmitActor
}

async function newestBytesOf(document: Document): Promise<NewestBytes> {
  const working = isPage(document) ? await workingCopyOf(document) : null
  const typed = working?.page?.settlesAt && settlesByItself(working.standing) ? working.draft : null
  const version = typed ?? working?.published ?? null
  const newest = version ?? document
  return { fileId: fileOf(newest), size: newest.fileSize ?? 0, writtenBy: writtenBy(version) }
}

export const withNewestBytes = <Made>(document: Document, make: (bytes: NewestBytes) => Promise<Made>): Promise<Made> =>
  readNewestFile(() => newestBytesOf(document), make)

export async function storedText(organizationId: string, fileId: string): Promise<string> {
  return (await answered(files.bytes(organizationId, fileId))).text()
}
