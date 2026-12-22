import 'server-only'
import { and, desc, eq } from 'drizzle-orm'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { lastProjectActivityByUser } from '@/lib/conversations/repository'
import { getDb } from '@/lib/db'
import { documentSearchFacets } from '@/lib/db/schema/document-search'
import { documents } from '@/lib/db/schema/documents'
import { documentReadFamily } from '@/lib/documents/document-status'
import { listingWhere } from '@/lib/documents/repository/list'
import { projectShelf } from '@/lib/documents/shelf'
import type { ProjectOverviewReader } from './overview-query'
import { projectOverviewReader } from './overview-reader'
import type { ProjectStarters } from './project-starters-types'
import { startersFrom, STARTER_POOL } from './starters'

/** The summary follows the text of a file by some seconds; after this long, none is coming. */
export const SUMMARY_FOLLOWS_WITHIN_MS = 5 * 60 * 1000

async function newestRead(organizationId: string, projectId: string, seenBy: ProjectOverviewReader) {
  return getDb()
    .select({
      filename: documents.filename,
      displayName: documents.displayName,
      status: documents.status,
      updatedAt: documents.updatedAt,
      finding: documentSearchFacets.summary,
      documentType: documentSearchFacets.documentType,
      superseded: documentSearchFacets.superseded,
    })
    .from(documents)
    .leftJoin(
      documentSearchFacets,
      and(eq(documentSearchFacets.documentId, documents.id), eq(documentSearchFacets.organizationId, organizationId))
    )
    .where(listingWhere(projectShelf(projectId), organizationId, seenBy))
    .orderBy(desc(documents.createdAt), desc(documents.id))
    .limit(STARTER_POOL)
}

type NewestRead = Awaited<ReturnType<typeof newestRead>>[number]

function beingRead({ status, finding, updatedAt }: NewestRead): boolean {
  const family = documentReadFamily(status)
  if (family !== 'readable') return family === 'reading'
  return !finding?.trim() && Date.now() - updatedAt.getTime() < SUMMARY_FOLLOWS_WITHIN_MS
}

/** What to ask the project's files first, for a person who has not written in the project; null for anyone else. */
export async function getProjectStarters(session: AuthorizedSession, projectId: string): Promise<ProjectStarters | null> {
  await requireProjectAccess(session, projectId, 'project:view')
  const { organizationId, userId } = session
  const activity = await lastProjectActivityByUser(organizationId, userId, [projectId])
  if (activity[projectId] !== undefined) return null
  const rows = await newestRead(organizationId, projectId, await projectOverviewReader(session, projectId))
  const starters = startersFrom(rows)
  const reading = rows.some(beingRead)
  return starters.length > 0 || reading ? { starters, reading } : null
}
