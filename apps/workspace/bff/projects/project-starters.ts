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
import { READING_ENDS_WITHIN_MS, STARTER_COUNT, type Starter } from './project-starters-types'
import { startersFrom, STARTER_POOL } from './starters'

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
  const summaryFollows = family === 'readable' && !finding?.trim()
  return (family === 'reading' || summaryFollows) && Date.now() - updatedAt.getTime() < READING_ENDS_WITHIN_MS
}

/** All first questions at once, none while a file being read could change them; null for a person who has written here. */
export async function getProjectStarters(session: AuthorizedSession, projectId: string): Promise<Starter[] | null> {
  await requireProjectAccess(session, projectId, 'project:view')
  const { organizationId, userId } = session
  const activity = await lastProjectActivityByUser(organizationId, userId, [projectId])
  if (activity[projectId] !== undefined) return null
  const rows = await newestRead(organizationId, projectId, await projectOverviewReader(session, projectId))
  const starters = startersFrom(rows)
  if (starters.length < STARTER_COUNT && rows.some(beingRead)) return []
  return starters.length > 0 ? starters : null
}
