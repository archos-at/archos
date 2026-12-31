import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { getAccessibleDocument } from '@/lib/documents/access'
import { hasPassedScreening } from '@/lib/documents/document-reader'
import { findProjectInOrg } from '@/lib/projects/repository'
import { maySeeHeld } from '@/lib/upload-screening/quarantine-reviewers'
import { heldContents, noteSeen, originOf, RECOGNISED } from './kept-repository'
import { lastNameOf, mountPath, parentOf, type MountPlace } from './mount'
import { foldersFor, placeIn, type Mounted } from './reach'
import { contentOf, laterAmong, rememberCopy, unclaimed } from './recognise'
import { mayBeNextStateInProject, nextIndexAmong, samePlan } from './next-index'
import { answersNow, filesBeside, filesLike, filesNamed, identicalAmong, lookAt, type ServerCopy } from './server-copies'
import { stateOf, type Compared, type There } from './standing'
import type { OriginNow, ServerOrigin, ServerStanding } from './wire'

const COMPARED_PER_OPENING = 3
const ALIKE_AT_MOST = 3

type InProject = Pick<Document, 'id' | 'projectId'>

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

const isCertain = (state: ServerStanding['state'], later: ServerCopy | null, complete: boolean): boolean => complete || later !== null || state !== 'same'

function alikeAmong(files: readonly ServerCopy[], document: Document, projectName: string): Pick<OriginNow, 'alike'> {
  const { filename } = document
  const sizes = contentOf(document).map(({ size }) => size)
  const ranked = files
    .map((file) => {
      const same = samePlan(lastNameOf(file.path), filename)
      return { file, ahead: same ? same.own - same.other : 0, isSameSheet: same?.isSameSheet ?? false, mayBeNext: mayBeNextStateInProject(filename, lastNameOf(file.path), projectName) }
    })
    .filter(({ ahead }) => ahead >= 0)
    .toSorted((one, other) => other.ahead - one.ahead || Number(other.mayBeNext) - Number(one.mayBeNext) || other.file.modified.getTime() - one.file.modified.getTime())
  const alike = ranked.slice(0, ALIKE_AT_MOST).map(({ file, ahead, isSameSheet, mayBeNext }, at) => ({ path: pathOf(file.place), modified: file.modified.toISOString(), newer: at === 0 && ahead > 0 && isSameSheet, ...(at === 0 && mayBeNext ? { perhapsNewer: true as const } : {}), differs: sizes.length > 0 && !sizes.includes(file.size) }))
  return alike.length > 0 ? { alike } : {}
}

async function foundByContent(session: AuthorizedSession, document: Document, projectId: string, mounted: readonly Mounted[], signal?: AbortSignal): Promise<OriginNow> {
  const { files, complete } = await filesNamed(session, mounted, [document.filename], signal)
  const named = await unclaimed(session, projectId, files)
  const sameName = await identicalAmong(session, named, contentOf(document), { atMost: COMPARED_PER_OPENING, signal })
  const called = sameName ? null : await filesLike(session, mounted, document.filename, signal)
  const like = called ? await unclaimed(session, projectId, called.files) : []
  const identical = sameName ?? (await identicalAmong(session, like.filter((file) => !named.some((known) => pathOf(known.place) === pathOf(file.place))), contentOf(document), { atMost: COMPARED_PER_OPENING, signal }))
  if (!identical) {
    const sawEveryAlike = complete && called?.complete && named.length === files.length && like.length === called.files.length
    return { origin: null, standing: null, ...alikeAmong(like, document, like.length > 0 ? ((await findProjectInOrg(projectId, session.organizationId))?.name ?? '') : ''), ...(sawEveryAlike ? { sawEveryAlike } : {}) }
  }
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
  const next = place && (await nextIndexOf(session, kept.projectId, place, kept.modifiedAt, signal))
  if (!moved) {
    const later = laterAmong(named, { modified: kept.modifiedAt })
    if (!later && next) return { origin: originView(kept, place), standing: { state: 'gone', modified: null, likely: likelyIn(next, true) } }
    const newer = later !== null && stateOf(known, { ...later, sha256: null }) === 'newer'
    return { origin: originView(kept, place), standing: place && { state: 'gone', modified: null, likely: likelyIn(later, newer) } }
  }
  const state = stateOf(known, moved)
  const later = laterAmong(named, moved)
  const likely = later === null && state === 'same' ? likelyIn(next, next !== null) : likelyIn(later)
  const origin = originView({ ...kept, serverName: moved.place.mounted.server.name, path: moved.path }, moved.place)
  return { origin, standing: state && isCertain(state, later ?? next, complete) ? { state, modified: moved.modified.toISOString(), likely } : null }
}

/** The next index of a sheet lies beside it under a name of its own: the file at the old place stays as it was. */
async function nextIndexOf(session: AuthorizedSession, projectId: string, { mounted, below }: MountPlace<Mounted>, since: Date, signal?: AbortSignal): Promise<ServerCopy | null> {
  const beside = await filesBeside(session, mounted, parentOf(below), signal)
  const next = nextIndexAmong(lastNameOf(below), since, beside, lastNameOf)
  return next && ((await unclaimed(session, projectId, [next]))[0] ?? null)
}

export async function originNow(session: AuthorizedSession, documentId: string, signal?: AbortSignal): Promise<OriginNow> {
  const document = await getAccessibleDocument(session, documentId, 'read')
  if (!hasPassedScreening(document) && !(await maySeeHeld(session, document))) throw new NotFoundError()
  const { projectId } = document
  const [kept, mounted] = await Promise.all([originOf(session.organizationId, documentId), foldersFor(session, projectId)])
  if (projectId === null || mounted.length === 0 || (kept && kept.projectId !== projectId)) return { origin: originView(kept, null), standing: null }
  if (!mounted.some(answersNow)) return { origin: originView(kept, kept && placeIn(mounted, kept)), standing: null, away: true }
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
  const next = state === 'same' ? await nextIndexOf(session, projectId, place, modified, signal) : null
  return { origin: originView({ ...kept, modifiedAt: state === 'same' ? modified : kept.modifiedAt }, place), standing: { state, modified: modified.toISOString(), likely: likelyIn(next, next !== null) } }
}
