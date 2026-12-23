import 'server-only'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import type { PageRow } from '@/lib/db/schema/pages'
import { answered } from '@/lib/documents/file-answers'
import { fileOf } from '@/lib/documents/file-of'
import { findOpenVersion, findPublishedVersion, latestRoundOf } from '@/lib/documents/version-repository'
import { files } from '@/lib/files/client'
import { isPage } from './page-document'
import type { PageStanding } from './page-wire'
import { findPage } from './repository'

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

export async function newestBytesOf(document: Document): Promise<{ fileId: string; size: number }> {
  const working = isPage(document) ? await workingCopyOf(document) : null
  const newest = (working?.standing === 'typing' && !working.page?.held && working.draft) || document
  return { fileId: fileOf(newest), size: newest.fileSize ?? 0 }
}

export async function storedText(organizationId: string, fileId: string): Promise<string> {
  return (await answered(files.bytes(organizationId, fileId))).text()
}
