import 'server-only'
import { and, eq, exists, inArray, isNotNull, isNull, ne, notExists, or, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canWriteFolder, getProjectFolderAccess } from '@/lib/authz/folder-access'
import { getDb } from '@/lib/db'
import { annotationPhotos } from '@/lib/db/schema/annotation-photos'
import { bcfImports } from '@/lib/db/schema/bcf-imports'
import { bimCheckConfirmations, bimModels } from '@/lib/db/schema/bim'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { documentRoles } from '@/lib/db/schema/document-roles'
import { documentRoomCorrections } from '@/lib/db/schema/document-rooms'
import { documentVersionReviews, documentVersions } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import { drawingCalibrations } from '@/lib/db/schema/drawing-calibrations'
import { drawingReviews } from '@/lib/db/schema/drawing-reviews'
import { fileServerKeptFiles } from '@/lib/db/schema/file-servers'
import { markSitePhotos } from '@/lib/db/schema/mark-site-photos'
import { officeShelfReferences } from '@/lib/db/schema/office-shelf-references'
import { pageLinks, pages } from '@/lib/db/schema/pages'
import { planDrawings } from '@/lib/db/schema/plan-drawings'
import { projectDecisionSources } from '@/lib/db/schema/project-decisions'
import { projectIssues } from '@/lib/db/schema/project-issues'
import { resourceAssignments } from '@/lib/db/schema/resource-assignments'
import { reviewGuestLinks } from '@/lib/db/schema/review-guest-links'
import { reviewMeetingRecords, reviewMeetings, reviewMinutes } from '@/lib/db/schema/review-meetings'
import { withTenant } from '@/lib/db/tenant-context'
import { documentVisibleTo, SCREENED_ONLY } from '@/lib/documents/visibility'
import { personFactKey } from '@/lib/documents/person-facts'
import type { DocumentListRow } from '@/lib/documents/repository'
import { RECOGNISED } from './kept-repository'

/** A row here is something a person did with the document. */
export const WORK_ON_A_DOCUMENT: readonly AnyPgColumn[] = [
  annotationPhotos.documentId,
  bcfImports.documentId,
  documentAnnotations.documentId,
  documentRoles.documentId,
  documentRoomCorrections.documentId,
  documentVersionReviews.documentId,
  drawingCalibrations.documentId,
  drawingReviews.documentId,
  markSitePhotos.photoDocumentId,
  officeShelfReferences.sourceDocumentId,
  pageLinks.targetDocumentId,
  pages.parentDocumentId,
  planDrawings.documentId,
  projectDecisionSources.documentId,
  projectIssues.homeDocumentId,
  reviewGuestLinks.documentId,
  reviewMeetingRecords.documentId,
  reviewMeetings.documentId,
  reviewMinutes.documentId,
]

const aRow = { one: sql`1` }
const workOn = (column: AnyPgColumn) => getDb().select(aRow).from(column.table).where(eq(column, documents.id))

/** Every version has to be known as copied: a file that was there before, and only has the same content, is the project's own. */
const recordsOfCopying = (serverId: string) =>
  getDb()
    .select(aRow)
    .from(fileServerKeptFiles)
    .where(and(eq(fileServerKeptFiles.versionId, documentVersions.id), eq(fileServerKeptFiles.documentId, documentVersions.documentId), eq(fileServerKeptFiles.serverId, serverId), ne(fileServerKeptFiles.keptBy, RECOGNISED)))

const versionsOf = () => getDb().select(aRow).from(documentVersions)
const ofThisDocument = eq(documentVersions.documentId, documents.id)

const asCopied = (organizationId: string, ids: readonly string[], serverId: string) =>
  getDb()
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.organizationId, organizationId),
        inArray(documents.id, [...ids]),
        documentVisibleTo(SCREENED_ONLY),
        isNull(sql`${documents.metadata} -> ${personFactKey.tags}::text`),
        isNull(sql`${documents.metadata} -> ${personFactKey.topics}::text`),
        exists(versionsOf().where(ofThisDocument)),
        notExists(versionsOf().where(and(ofThisDocument, or(isNotNull(documentVersions.submittedBy), isNotNull(documentVersions.approvedBy), notExists(recordsOfCopying(serverId)))))),
        ...WORK_ON_A_DOCUMENT.map((column) => notExists(workOn(column))),
        notExists(getDb().select(aRow).from(reviewMeetings).where(sql`${documents.id} = ANY (${reviewMeetings.documentIds})`)),
        notExists(getDb().select(aRow).from(bimCheckConfirmations).innerJoin(bimModels, eq(bimModels.id, bimCheckConfirmations.modelId)).where(eq(bimModels.documentId, documents.id))),
        notExists(getDb().select(aRow).from(resourceAssignments).where(and(eq(resourceAssignments.resourceType, 'document'), eq(resourceAssignments.resourceId, sql`${documents.id}::text`)))),
        sql`NOT legal_hold_blocks('document', ${documents.id}::text, ${organizationId})`
      )
    )

/** The copies nobody has worked on since, as far as this person may delete them: what can go with the server. */
export async function untouchedCopies(session: AuthorizedSession, serverId: string, projectId: string, seen: readonly DocumentListRow[]): Promise<ReadonlySet<string>> {
  if (seen.length === 0 || !(await canWriteFolder(session, projectId, null))) return new Set()
  const access = await getProjectFolderAccess(session, projectId, '')
  const ids = seen.filter(({ folderId }) => access.levelOf(folderId) === 'write').map(({ id }) => id)
  if (ids.length === 0) return new Set()
  const { organizationId } = session
  const rows = await withTenant({ organizationId }, () => asCopied(organizationId, ids, serverId))
  return new Set(rows.map(({ id }) => id))
}
