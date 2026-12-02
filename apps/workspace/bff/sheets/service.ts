import 'server-only'
import { offsetPageOf, pageOfList } from '@/lib/api/offset-page'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { requireProjectAccess } from '@/lib/authz/projects'
import { isForeignKeyViolation } from '@/lib/db/errors'
import { withTenant } from '@/lib/db/tenant-context'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { findMappableDocument, listProjectSheets, replacePageMap } from './repository'
import { drawingKey, withLaterIndexes } from './sheet-index'
import {
  SHEET_SCAN_MAX,
  type SheetListQuery,
  type SheetListResponse,
  type StorePageMapRequest,
  type StorePageMapResponse,
} from './sheet-wire'

const NOT_STORED: StorePageMapResponse = { stored: false, pages: 0 }

export async function storePageMap(body: StorePageMapRequest): Promise<StorePageMapResponse> {
  const { organizationId, documentId, collection, model, pages } = body
  return withTenant({ organizationId }, async () => {
    if (!(await findMappableDocument(organizationId, documentId, collection))) return NOT_STORED
    try {
      await replacePageMap(organizationId, documentId, model, pages)
    } catch (error) {
      if (isForeignKeyViolation(error)) return NOT_STORED
      throw error
    }
    return { stored: true, pages: pages.length }
  })
}

export async function listSheets(
  session: AuthorizedSession,
  projectId: string,
  query: SheetListQuery
): Promise<SheetListResponse> {
  await requireProjectAccess(session, projectId, 'project:view')
  const page = offsetPageOf(query)
  const key = query.drawingNumber ? drawingKey(query.drawingNumber) : undefined
  if (key === null) return { sheets: [], nextCursor: null, truncated: false }
  const reader = await shelfReaderFor(session, { scope: 'project', projectId })
  const rows = await withTenant({ organizationId: session.organizationId }, async () =>
    listProjectSheets(
      {
        organizationId: session.organizationId,
        projectId,
        hiddenFolderIds: await getHiddenFolderIds(session, projectId),
        kind: query.kind,
        drawingKey: key,
        limit: SHEET_SCAN_MAX,
      },
      reader
    )
  )
  const truncated = rows.length > SHEET_SCAN_MAX
  const { rows: sheets, nextCursor } = pageOfList(withLaterIndexes(rows.slice(0, SHEET_SCAN_MAX)), page)
  return { sheets, nextCursor, truncated }
}
