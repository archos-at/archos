import 'server-only'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import type { Document } from '@/lib/db/schema/documents'
import type { FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { getAccessibleDocument } from '@/lib/documents/access'
import { hasPassedScreening } from '@/lib/documents/document-reader'
import { maySeeHeld } from '@/lib/upload-screening/quarantine-reviewers'
import { heldContents, noteSeen, originOf, pathKeyOf, RECOGNISED } from './kept-repository'
import { folded, lastNameOf, mountPath, spelled, type MountPlace } from './mount'
import { mountedFor, type Mounted } from './reach'
import { contentOf, laterAmong, rememberCopy, unclaimed } from './recognise'
import { answersNow, filesNamed, identicalAmong, lookAt, type ServerCopy } from './server-copies'
import { stateOf, type Compared, type There } from './standing'
import type { OriginNow, ServerOrigin, ServerStanding } from './wire'

const COMPARED_PER_OPENING = 3

type InProject = Pick<Document, 'id' | 'projectId'>

function placeIn(mounted: readonly Mounted[], { path, pathKey }: FileServerKeptFile): MountPlace<Mounted> | null {
  const within = mounted.find(({ server, folder }) => pathKeyOf(server, path) === pathKey && folded(path).startsWith(`${folded(folder)}/`))
  return within ? { mounted: within, below: spelled(path).slice(spelled(within.folder).length + 1) } : null
}

const pathOf = ({ mounted, below }: MountPlace<Mounted>): string => mountPath(mounted.name, below)

type Origin = Pick<FileServerKeptFile, 'serverName' | 'path' | 'modifiedAt' | 'keptAt' | 'keptBy' | 'versionId'>

function originView(kept: Origin | null, place: MountPlace<Mounted> | null): ServerOrigin | null {
  if (!kept || (kept.keptBy === RECOGNISED && !place)) return null
  return {
    serverName: kept.serverName,
    path: kept.path,
    at: place && pathOf(place),
    modified: kept.modifiedAt.toISOString(),
    keptAt: kept.keptAt.toISOString(),
    keptBy: kept.keptBy,
    versionId: kept.versionId,
  }
}

async function foldersFor(session: AuthorizedSession, projectId: string | null): Promise<Mounted[]> {
  if (projectId === null || !isFileServerEnabled(session)) return []
  return mountedFor(session, projectId).catch((error: unknown) => {
    if (error instanceof ApiError) return []
    throw error
  })
}

export async function serverOriginOf(session: AuthorizedSession, { id, projectId }: InProject): Promise<{ serverOrigin: ServerOrigin | null; serverLinked: boolean }> {
  const [kept, mounted] = await Promise.all([originOf(session.organizationId, id), foldersFor(session, projectId)])
  return { serverOrigin: originView(kept, kept?.projectId === projectId ? placeIn(mounted, kept) : null), serverLinked: mounted.length > 0 }
}

type Known = Compared & { kept: FileServerKeptFile; document: Document }
type Now = { state: ServerStanding['state']; there: There }

/** How the file at its place stands to the document: null where it lies no more, undefined where the server cannot say. Its bytes are read only when its size and date leave it open. */
async function standingAt(session: AuthorizedSession, place: MountPlace<Mounted>, known: Known, signal?: AbortSignal): Promise<Now | null | undefined> {
  if (!answersNow(place.mounted)) return undefined
  for (const fingerprint of [false, true]) {
    const there = await lookAt(session, place, { fingerprint, signal })
    const state = there && stateOf(known, there)
    if (!there) return there
    if (state) return { state, there }
  }
  return undefined
}

const likelyIn = (later: ServerCopy | null, newer = false): ServerStanding['likely'] => later && { path: pathOf(later.place), modified: later.modified.toISOString(), newer }

const foundAt = ({ place, path, modified }: ServerCopy): Origin => ({ serverName: place.mounted.server.name, path, modifiedAt: modified, keptAt: new Date(), keptBy: RECOGNISED, versionId: null })

/** A file of the name that nobody could see may be the later one. */
const isCertain = (state: ServerStanding['state'], later: ServerCopy | null, complete: boolean): boolean => complete || later !== null || state !== 'same'

async function foundByContent(session: AuthorizedSession, document: Document, projectId: string, mounted: readonly Mounted[], signal?: AbortSignal): Promise<OriginNow> {
  const { files, complete } = await filesNamed(session, mounted, [document.filename], signal)
  const named = await unclaimed(session, projectId, files)
  const identical = await identicalAmong(session, named, contentOf(document), { atMost: COMPARED_PER_OPENING, signal })
  if (!identical) return { origin: null, standing: null }
  const later = laterAmong(named, identical)
  if (!later && complete) await rememberCopy(session, projectId, document.id, identical)
  return { origin: originView(foundAt(identical), identical.place), standing: isCertain('same', later, complete) ? { state: 'same', modified: identical.modified.toISOString(), likely: likelyIn(later) } : null }
}

/** Shows a file that left its place where it lies now, and keeps in mind the place it left: the next state may be saved there. What only has its name is shown, never taken for it. */
async function lyingElsewhere(session: AuthorizedSession, known: Known, place: MountPlace<Mounted> | null, mounted: readonly Mounted[], signal?: AbortSignal): Promise<OriginNow> {
  const { kept, document } = known
  const { files, complete } = await filesNamed(session, mounted, [lastNameOf(kept.path)], signal)
  const named = await unclaimed(session, kept.projectId, files, document.id)
  const moved = await identicalAmong(session, named, [...contentOf(document), { size: kept.size, sha256: kept.sha256 }], { kept, atMost: COMPARED_PER_OPENING, signal })
  if (!moved) {
    const later = laterAmong(named, { modified: kept.modifiedAt })
    const newer = later !== null && stateOf(known, { ...later, sha256: null }) === 'newer'
    return { origin: originView(kept, place), standing: place && { state: 'gone', modified: null, likely: likelyIn(later, newer) } }
  }
  const state = stateOf(known, moved)
  const later = laterAmong(named, moved)
  const origin = originView({ ...kept, serverName: moved.place.mounted.server.name, path: moved.path }, moved.place)
  return { origin, standing: state && isCertain(state, later, complete) ? { state, modified: moved.modified.toISOString(), likely: likelyIn(later) } : null }
}

export async function originNow(session: AuthorizedSession, documentId: string, signal?: AbortSignal): Promise<OriginNow> {
  const document = await getAccessibleDocument(session, documentId, 'read')
  if (!hasPassedScreening(document) && !(await maySeeHeld(session, document))) throw new NotFoundError()
  const { projectId } = document
  const [kept, mounted] = await Promise.all([originOf(session.organizationId, documentId), foldersFor(session, projectId)])
  if (projectId === null || mounted.length === 0 || (kept && kept.projectId !== projectId)) return { origin: originView(kept, null), standing: null }
  if (!kept) return foundByContent(session, document, projectId, mounted, signal)
  const known = { kept, document, held: await heldContents(session.organizationId, [documentId]) }
  const place = placeIn(mounted, kept)
  const now = place && (await standingAt(session, place, known, signal))
  if (now === undefined) return { origin: originView(kept, place), standing: null }
  if (!place || !now) return lyingElsewhere(session, known, place, mounted, signal)
  const { state, there } = now
  const { size, modified, sha256 } = there
  if (sha256 === kept.sha256) await noteSeen(kept, modified)
  else if (state === 'same' && sha256) await rememberCopy(session, projectId, documentId, { place, path: kept.path, size, modified, sha256 })
  return { origin: originView({ ...kept, modifiedAt: state === 'same' ? modified : kept.modifiedAt }, place), standing: { state, modified: modified.toISOString(), likely: null } }
}
