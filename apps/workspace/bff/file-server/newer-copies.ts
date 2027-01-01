import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentListRow } from '@/lib/documents/repository'
import type { FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { inPool } from '@/lib/utils/in-pool'
import { documentsSeen } from './in-project'
import { heldContents, lastKeptIn, RECOGNISED } from './kept-repository'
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

interface Newer {
  copied: Copied
  changed: ServerCopy | null
  next: ServerCopy | null
}

function newerOf(copied: Copied, beside: readonly ServerCopy[], held: readonly Held[]): Newer {
  const { kept, document, place } = copied
  const itself = beside.find(({ place: { below } }) => spelled(below) === spelled(place.below))
  const changed = itself && stateOf({ kept, document, held }, { ...itself, sha256: null }) === 'newer' ? itself : null
  return { copied, changed, next: nextIndexAmong(lastNameOf(place.below), changed ? kept.modifiedAt : (itself?.modified ?? kept.modifiedAt), beside, lastNameOf) }
}

const shownPath = ({ place: { mounted, below } }: ServerCopy): string => mountPath(mounted.name, below)

export interface NewerCopy {
  kept: FileServerKeptFile
  keptBy: string
  newer: NewerOnServer
}

export const newerOnServer = async (session: AuthorizedSession, projectId: string, signal?: AbortSignal): Promise<NewerOnServer[]> => (await newerCopies(session, projectId, signal)).map(({ newer }) => newer)

/** The documents of a project whose file on the office's server has a newer state, or its next index beside it. A look at the folders they came from tells, and no file is opened for it. */
export async function newerCopies(session: AuthorizedSession, projectId: string, signal?: AbortSignal): Promise<NewerCopy[]> {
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
    return together.map((copied) => newerOf(copied, beside, heldBy.get(copied.document.id) ?? []))
  })
  const all = found.flat()
  const free = new Set(await unclaimed(session, projectId, all.flatMap(({ next }) => next ?? [])))
  return all.flatMap(({ copied: { kept, document }, changed, next }) => {
    const follows = next !== null && free.has(next) ? next : null
    const newest = follows ?? changed
    if (!newest) return []
    return [{ kept, keptBy: kept.keptBy === RECOGNISED ? document.createdBy : kept.keptBy, newer: { documentId: document.id, name: document.filename, path: shownPath(newest), modified: newest.modified.toISOString(), isNextIndex: follows !== null, ...(follows && changed ? { changed: shownPath(changed) } : {}) } }]
  })
}
