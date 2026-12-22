import 'server-only'
import { and, desc, eq } from 'drizzle-orm'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { lastProjectActivityByUser } from '@/lib/conversations/repository'
import { getDb } from '@/lib/db'
import { documentSearchFacets } from '@/lib/db/schema/document-search'
import { documents } from '@/lib/db/schema/documents'
import { documentDisplayName } from '@/lib/documents/display-name'
import { documentStatusFacts } from '@/lib/documents/document-status'
import { outsideHiddenFolders } from '@/lib/documents/repository'
import { documentVisibleTo } from '@/lib/documents/visibility'
import { FIRST_FINDINGS_ROWS, type FirstFindings } from './first-findings-types'
import type { ProjectOverviewReader } from './overview-query'
import { projectOverviewReader } from './overview-reader'
import { startersFrom, STARTER_POOL } from './starters'

async function newestRead(organizationId: string, projectId: string, { hiddenFolderIds, reader }: ProjectOverviewReader) {
  return getDb()
    .select({
      id: documents.id,
      filename: documents.filename,
      displayName: documents.displayName,
      status: documents.status,
      finding: documentSearchFacets.summary,
      documentType: documentSearchFacets.documentType,
      superseded: documentSearchFacets.superseded,
    })
    .from(documents)
    .leftJoin(
      documentSearchFacets,
      and(eq(documentSearchFacets.documentId, documents.id), eq(documentSearchFacets.organizationId, organizationId))
    )
    .where(
      and(
        eq(documents.projectId, projectId),
        eq(documents.organizationId, organizationId),
        eq(documents.scope, 'project'),
        ...outsideHiddenFolders(hiddenFolderIds),
        documentVisibleTo(reader)
      )
    )
    .orderBy(desc(documents.createdAt), desc(documents.id))
    .limit(STARTER_POOL)
}

/** What the files say and what to ask them, for a person who has not written in the project; null for anyone else. */
export async function getFirstFindings(session: AuthorizedSession, projectId: string): Promise<FirstFindings | null> {
  await requireProjectAccess(session, projectId, 'project:view')
  const { organizationId, userId } = session
  const activity = await lastProjectActivityByUser(organizationId, userId, [projectId])
  if (activity[projectId] !== undefined) return null
  const rows = await newestRead(organizationId, projectId, await projectOverviewReader(session, projectId))
  if (rows.length === 0) return null
  return {
    projectId,
    documents: rows.slice(0, FIRST_FINDINGS_ROWS).map((row) => ({
      id: row.id,
      name: documentDisplayName(row),
      finding: row.finding?.trim() || null,
      reading: documentStatusFacts(row.status)?.phase === 'in-flight',
    })),
    starters: startersFrom(rows),
  }
}
