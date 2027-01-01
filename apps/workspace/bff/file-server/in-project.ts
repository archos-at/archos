import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { DOCUMENT_ID_LOOKUP_MAX_IDS } from '@/lib/documents/id-lookup'
import { findProjectDocumentsByIds, type DocumentListRow } from '@/lib/documents/repository'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { heldContents, keptAmong, pathKeyOf } from './kept-repository'
import { joined, placeOf } from './mount'
import type { Mounted } from './reach'
import { stateOf, type Compared } from './standing'
import type { InProject } from './wire'

type Row = Record<string, unknown>
interface FileRow extends Row {
  path: string
  size?: number
  modified?: string
}

/** One that left its place still says which document was copied from there. */
const isFile = (row: Row): row is FileRow => typeof row.path === 'string' && row.kind !== 'folder' && (row.problem === undefined || row.problem === 'not_found')

export async function documentsSeen(session: AuthorizedSession, projectId: string, ids: readonly string[]): Promise<Map<string, DocumentListRow>> {
  const [hiddenFolderIds, reader] = await Promise.all([getHiddenFolderIds(session, projectId), shelfReaderFor(session, { scope: 'project', projectId })])
  const options = { hiddenFolderIds, reader }
  const turns = Array.from({ length: Math.ceil(ids.length / DOCUMENT_ID_LOOKUP_MAX_IDS) }, (_, turn) => ids.slice(turn * DOCUMENT_ID_LOOKUP_MAX_IDS, (turn + 1) * DOCUMENT_ID_LOOKUP_MAX_IDS))
  const found = await Promise.all(turns.map((some) => findProjectDocumentsByIds(projectId, session.organizationId, some, options)))
  return new Map(found.flat().map((document) => [document.id, document]))
}

function standingInRow(compared: Compared, documentId: string, { size, modified }: FileRow): InProject {
  const state = size === undefined || modified === undefined ? null : stateOf(compared, { size, modified: new Date(modified), sha256: null })
  return { document_id: documentId, newer: state === 'newer', ...(state === 'same' || state === 'newer' ? {} : { differs: true }) }
}

/** The same rows, each file that this person finds in the project saying so. */
export async function withInProject<One extends Row>(session: AuthorizedSession, projectId: string, mounted: readonly Mounted[], rows: readonly One[]): Promise<(One & { in_project?: InProject })[]> {
  const keys = rows.map((row) => {
    const place = isFile(row) ? placeOf(row.path, mounted) : null
    return place === null || place === 'root' ? null : pathKeyOf(place.mounted.server, joined(place.mounted.folder, place.below))
  })
  const asked = keys.filter((key) => key !== null)
  const kept = asked.length > 0 ? await keptAmong(session.organizationId, projectId, asked) : []
  if (kept.length === 0) return [...rows]
  const ids = [...new Set(kept.map(({ documentId }) => documentId))]
  const [seen, held] = await Promise.all([documentsSeen(session, projectId, ids), heldContents(session.organizationId, ids)])
  const heldBy = Map.groupBy(held, ({ documentId }) => documentId)
  const latest = new Map(kept.filter(({ documentId }) => seen.has(documentId)).toReversed().map((one) => [one.pathKey, one]))
  return rows.map((row, at) => {
    const known = latest.get(keys[at] ?? '')
    const document = known && seen.get(known.documentId)
    return document && isFile(row) ? { ...row, in_project: standingInRow({ kept: known, document, held: heldBy.get(document.id) ?? [] }, document.id, row) } : row
  })
}
