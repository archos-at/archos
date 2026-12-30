import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentListRow } from '@/lib/documents/repository'
import type { FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { inPool } from '@/lib/utils/in-pool'
import { documentsSeen } from './in-project'
import { heldContents, lastKeptIn } from './kept-repository'
import { lastNameOf, mountPath, parentOf, spelled, type MountPlace } from './mount'
import { nextIndexAmong } from './next-index'
import { mountedFor, placeIn, type Mounted } from './reach'
import { unclaimed } from './recognise'
import { answersNow, filesBeside, type ServerCopy } from './server-copies'
import { stateOf, type Held } from './standing'
import type { NewerOnServer } from './wire'

const DOCUMENTS_AT_MOST = 500
const FOLDERS_AT_MOST = 24
const AT_ONCE = 3

interface Copied {
  kept: FileServerKeptFile
  document: DocumentListRow
  place: MountPlace<Mounted>
}

const folderKeyOf = ({ place: { mounted, below } }: Copied): string => JSON.stringify([mounted.server.id, mounted.folder, spelled(parentOf(below))])

function newerOf({ kept, document, place }: Copied, beside: readonly ServerCopy[], held: readonly Held[]): ServerCopy | null {
  const itself = beside.find(({ place: { below } }) => spelled(below) === spelled(place.below))
  if (itself && stateOf({ kept, document, held }, { ...itself, sha256: null }) === 'newer') return itself
  return nextIndexAmong(lastNameOf(place.below), itself?.modified ?? kept.modifiedAt, beside, lastNameOf)
}

/** The documents of a project whose file on the office's server has a newer state, or its next index beside it. A look at the folders they came from tells, and no file is opened for it. */
export async function newerOnServer(session: AuthorizedSession, projectId: string, signal?: AbortSignal): Promise<NewerOnServer[]> {
  const mounted = (await mountedFor(session, projectId)).filter(answersNow)
  if (mounted.length === 0) return []
  const kept = await lastKeptIn(session.organizationId, projectId, DOCUMENTS_AT_MOST)
  const placed = kept.flatMap((one) => {
    const place = placeIn(mounted, one)
    return place ? [{ kept: one, place }] : []
  })
  if (placed.length === 0) return []
  const ids = placed.map((one) => one.kept.documentId)
  const [seen, held] = await Promise.all([documentsSeen(session, projectId, ids), heldContents(session.organizationId, ids)])
  const heldBy = Map.groupBy(held, ({ documentId }) => documentId)
  const copies = placed.flatMap((one): Copied[] => {
    const document = seen.get(one.kept.documentId)
    return document ? [{ ...one, document }] : []
  })
  const folders = [...Map.groupBy(copies, folderKeyOf).values()].slice(0, FOLDERS_AT_MOST)
  const found = await inPool(folders, AT_ONCE, async (together) => {
    const { mounted: where, below } = together[0].place
    const beside = await filesBeside(session, where, parentOf(below), signal)
    return together.flatMap((copied) => {
      const newer = newerOf(copied, beside, heldBy.get(copied.document.id) ?? [])
      return newer ? [{ copied, newer }] : []
    })
  })
  const all = found.flat()
  const others = all.filter(({ copied, newer }) => newer.path !== copied.kept.path).map(({ newer }) => newer)
  const free = new Set(await unclaimed(session, projectId, others))
  return all.flatMap(({ copied, newer }) =>
    newer.path === copied.kept.path || free.has(newer)
      ? [{ documentId: copied.document.id, name: copied.document.filename, path: mountPath(newer.place.mounted.name, newer.place.below), modified: newer.modified.toISOString(), isNextIndex: newer.path !== copied.kept.path }]
      : []
  )
}
