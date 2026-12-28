import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { memberReader } from '@/lib/documents/document-reader'
import { DOCUMENT_ID_LOOKUP_MAX_IDS } from '@/lib/documents/id-lookup'
import { findProjectDocumentsByIds } from '@/lib/documents/repository'
import { isAsKept, keptAmong, pathKeyOf } from './kept-repository'
import { joined, placeOf } from './mount'
import type { Mounted } from './reach'
import type { InProject } from './wire'

type Row = Record<string, unknown>
interface FileRow extends Row {
  path: string
  size?: number
  modified?: string
}

const isFile = (row: Row): row is FileRow => typeof row.path === 'string' && row.kind !== 'folder' && row.problem === undefined

async function documentsSeen(session: AuthorizedSession, projectId: string, ids: readonly string[]): Promise<ReadonlySet<string>> {
  const options = { hiddenFolderIds: await getHiddenFolderIds(session, projectId), reader: memberReader(session.userId) }
  const turns = Array.from({ length: Math.ceil(ids.length / DOCUMENT_ID_LOOKUP_MAX_IDS) }, (_, turn) => ids.slice(turn * DOCUMENT_ID_LOOKUP_MAX_IDS, (turn + 1) * DOCUMENT_ID_LOOKUP_MAX_IDS))
  const found = await Promise.all(turns.map((some) => findProjectDocumentsByIds(projectId, session.organizationId, some, options)))
  return new Set(found.flat().map(({ id }) => id))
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
  const seen = await documentsSeen(session, projectId, [...new Set(kept.map(({ documentId }) => documentId))])
  const latest = new Map(kept.filter(({ documentId }) => seen.has(documentId)).toReversed().map((one) => [one.pathKey, one]))
  return rows.map((row, at) => {
    const known = latest.get(keys[at] ?? '')
    return known ? { ...row, in_project: { document_id: known.documentId, newer: !isAsKept(known, row) } } : row
  })
}
