import 'server-only'
import { randomUUID } from 'node:crypto'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds, requireFolderWrite } from '@/lib/authz/folder-access'
import { isIfcFilename } from '@/lib/bim/types'
import type { Document } from '@/lib/db/schema/documents'
import type { FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { getAccessibleDocument } from '@/lib/documents/access'
import { memberReader } from '@/lib/documents/document-reader'
import { NameConflictError } from '@/lib/documents/name-conflict'
import type { NameConflict } from '@/lib/documents/name-conflict-wire'
import { findProjectDocumentsByContent, findProjectDocumentsByFilenames } from '@/lib/documents/repository'
import { projectShelf } from '@/lib/documents/shelf'
import { uploadToShelf, type UploadConflictPolicy, type UploadDocumentResult } from '@/lib/documents/shelf-upload'
import { assertUploadTypeAllowed } from '@/lib/documents/upload-type'
import { recordServerFileAccess } from '@/lib/download-log/service'
import { untilAnswered } from '@/lib/realtime/until-answered'
import { contentHashOf } from '@/lib/storage/admission'
import { getEffectiveMaxUploadBytes } from '@/lib/storage/upload-limit'
import { inPool } from '@/lib/utils/in-pool'
import { maxIfcBytesFrom } from '@/shared/config/request-body-limit'
import { forgetSent } from './ask'
import { badQuestion, reasonOf, unknownPlace } from './errors'
import { filingPlaces, type FilingPlaces, type MeantFolder } from './filing-place'
import { askIn, followingFolders, FolderMoved } from './follow-folder'
import { keptBefore, noteSeen, pathKeyOf, recordKept, releaseHold, renewHold, takeHold } from './kept-repository'
import { keepTopic, wake } from './live'
import { folded, joined, lastNameOf, mountPath, parentOf, placeOf, spelled, type MountPlace } from './mount'
import { samePlan } from './next-index'
import { planConflict, planInProject } from './plan-in-project'
import { asLogged, requireMounted, requireReachable, type Mounted } from './reach'
import { isAsKept } from './standing'
import { fetchFile, fileAt, type SentFile } from './transfer'
import { FILE_SERVER_LIMITS, type FiledIn, FilingPlace, type KeepRequest, type KeptFile, type KeptFiles, type KeptStatus, type ToolResult } from './wire'

const AT_ONCE = 4
const HOLD_MS = 20_000
const RENEW_MS = 5_000
const WAIT_MS = 2 * HOLD_MS
const LISTING_MS = 30_000

type Listing = ToolResult<'list'>['entries']

interface Keeping {
  session: AuthorizedSession
  projectId: string
  folderId: string | null | undefined
  places: FilingPlaces
  documentId: string | null
  sameName: KeepRequest['sameName']
  signal?: AbortSignal
  request?: Request
  listings: Map<string, Promise<Listing>>
}

type Outcome = Omit<KeptFile, 'path'>

const said = (status: KeptStatus, documentId: string, name: string, reason?: string): Outcome => ({ status, documentId, name, ...(reason ? { reason } : {}) })

function listingOf({ session, signal, listings }: Keeping, { mounted, below }: MountPlace<Mounted>): Promise<Listing> {
  const parent = parentOf(below)
  const key = JSON.stringify([mounted.name, parent])
  const known = listings.get(key)
  if (known) return known
  const asked = askIn(
    session,
    mounted,
    { tool: 'list', arguments: { ...(parent ? { path: parent } : {}), limit: FILE_SERVER_LIMITS.rows }, timeoutMs: LISTING_MS },
    signal
  )
    .then(({ result }) => result.entries)
    .catch((error: unknown) => {
      if (error instanceof ApiError) return []
      listings.delete(key)
      throw error
    })
  listings.set(key, asked)
  return asked
}

async function isUnchanged(keeping: Keeping, place: MountPlace<Mounted>, kept: FileServerKeptFile): Promise<boolean> {
  const entries = await listingOf(keeping, place)
  const entry = entries.find(({ kind, path }) => kind === 'file' && spelled(path) === spelled(place.below))
  return entry !== undefined && isAsKept(kept, entry)
}

async function documentInProject({ session, projectId }: Keeping, documentId: string): Promise<Document | null> {
  const document = await getAccessibleDocument(session, documentId, 'read').catch((error: unknown) => {
    if (error instanceof NotFoundError) return null
    throw error
  })
  return document?.projectId === projectId ? document : null
}

interface Known {
  kept: FileServerKeptFile | null
  document: Document
}

async function stillThere(keeping: Keeping, earlier: readonly FileServerKeptFile[]): Promise<Known | null> {
  if (keeping.documentId) {
    const document = await documentInProject(keeping, keeping.documentId)
    if (!document) throw new NotFoundError('This document is not in the project any more.')
    return { document, kept: earlier.find(({ documentId }) => documentId === document.id) ?? null }
  }
  for (const kept of earlier) {
    const document = await documentInProject(keeping, kept.documentId)
    if (document) return { kept, document }
  }
  return null
}

type SameContent = Pick<Document, 'id' | 'filename'>

async function sameContentInProject({ session, projectId }: Keeping, sent: SentFile): Promise<{ named: SameContent | null; otherwise: SameContent | null }> {
  const options = { hiddenFolderIds: await getHiddenFolderIds(session, projectId), reader: memberReader(session.userId) }
  const hash = contentHashOf(sent.sha256)
  const [named, alike] = await Promise.all([
    findProjectDocumentsByFilenames(projectId, session.organizationId, [sent.name], options),
    findProjectDocumentsByContent(projectId, session.organizationId, hash, options),
  ])
  return { named: named.find(({ contentHash }) => contentHash === hash) ?? null, otherwise: alike[0] ?? null }
}

const isOneState = (name: string, other: string): boolean => {
  const same = samePlan(name, other)
  return same !== null && same.own === same.other
}

const followsPlan = (filename: string): string => `It is the new revision of “${filename}” now, which stays readable. If that is not the same plan, put this copy into the bin and file it again with sameName: "keep_both".`

const besidePlan = (filename: string): string => `The project also has this plan as “${filename}”. Both are there now, side by side. Tell the person, and which of them is meant.`

/** The next index of a sheet has a name of its own and keeps it, as a sheet uploaded by hand does. */
const isAnotherName = ({ kept, document }: Known, { name }: SentFile): boolean => ![document.filename, ...(kept ? [lastNameOf(kept.path)] : [])].some((known) => folded(known) === folded(name))

async function maxBytesOf(organizationId: string, name: string): Promise<number> {
  return isIfcFilename(name) ? maxIfcBytesFrom(process.env) : getEffectiveMaxUploadBytes(organizationId)
}

interface Destination {
  folderId: string | null
  onConflict: UploadConflictPolicy
  uploadKey?: string
  revisionOf?: string
}

function upload({ session, projectId, request }: Keeping, sent: SentFile, to: Destination): Promise<UploadDocumentResult> {
  const file = { name: sent.name, type: sent.mimeType, size: sent.size, fileId: sent.fileId }
  return uploadToShelf(session, projectShelf(projectId), { file, originPath: sent.folderPath, priority: 'interactive', ...to }, request)
}

type Filed = { result: UploadDocumentResult; filedIn?: FiledIn; reason?: string } | { conflict: NameConflict }

async function fileNew(keeping: Keeping, place: MountPlace<Mounted>, sent: SentFile, uploadKey: string): Promise<Filed> {
  const { sameName } = keeping
  const filedIn = keeping.folderId === undefined ? await keeping.places.open(place) : undefined
  const folderId = filedIn ? filedIn.folderId : (keeping.folderId ?? null)
  if (sameName === 'replace') return { filedIn, result: await upload(keeping, sent, { folderId, uploadKey, onConflict: 'replace' }) }
  try {
    return { filedIn, result: await upload(keeping, sent, { folderId, uploadKey, onConflict: 'refuse' }) }
  } catch (error) {
    if (!(error instanceof NameConflictError)) throw error
    if (sameName === 'ask') return { conflict: error.conflict }
    const result = await upload(keeping, sent, { folderId, uploadKey, onConflict: 'keep_both' })
    return { filedIn, result, reason: `Another file named “${sent.name}” with other content was already in this folder, so this one is named “${result.filename}”. Both are there.` }
  }
}

/** A long keep outlives rights: the folder may be unlinked, or the person taken off the project, before its turn comes. */
async function stillLinked({ session, projectId }: Keeping, { mounted, below }: MountPlace<Mounted>): Promise<MountPlace<Mounted>> {
  const linked = await requireMounted(session, projectId)
  const same = linked.find(({ server, folder }) => server.id === mounted.server.id && folder === mounted.folder)
  if (!same && linked.some(({ server, name }) => server.id === mounted.server.id && name === mounted.name)) throw new FolderMoved()
  if (!same) throw unknownPlace(mountPath(mounted.name, below), linked.map(({ name }) => name))
  return { mounted: same, below }
}

async function keepHeld(keeping: Keeping, asked: MountPlace<Mounted>, pathKey: string): Promise<Outcome> {
  const { session, projectId, signal } = keeping
  const { organizationId, userId } = session
  const place = await stillLinked(keeping, asked)
  const earlier = await keptBefore({ organizationId, projectId, pathKey })
  const known = await stillThere(keeping, earlier)
  if (known?.kept && (await isUnchanged(keeping, place, known.kept))) return said('already_there', known.document.id, known.document.filename)

  const sent = await fetchFile(session, place, await maxBytesOf(organizationId, place.below), signal)
  try {
    await recordServerFileAccess(session, [asLogged(place)], 'download')
    const modifiedAt = new Date(sent.modified)
    if (known?.kept?.sha256 === sent.sha256) {
      await noteSeen(known.kept, modifiedAt)
      return said('already_there', known.document.id, known.document.filename)
    }
    const remember = (documentId: string, versionId: string | null) =>
      recordKept({
        organizationId,
        projectId,
        documentId,
        versionId,
        serverId: place.mounted.server.id,
        serverName: place.mounted.server.name,
        path: sent.folderPath,
        pathKey,
        size: sent.size,
        modifiedAt,
        sha256: sent.sha256,
        keptBy: userId,
      })
    const follow = async ({ id, filename }: SameContent, folderId: string | null): Promise<Outcome> => {
      const result = await upload(keeping, sent, { folderId, revisionOf: id, onConflict: 'keep_both' })
      await remember(result.documentId, result.versionId ?? null)
      if (result.revisionOfIgnored) return { ...said('kept', result.documentId, result.filename, besidePlan(filename)), filedIn: await keeping.places.at(folderId) }
      return { ...said('new_version', result.documentId, result.filename, followsPlan(filename)), filedIn: await keeping.places.at(folderId), follows: { documentId: id, name: filename } }
    }
    if (known && isAnotherName(known, sent)) return await follow(known.document, known.document.folderId)
    if (known) {
      const result = await upload(keeping, sent, { folderId: known.document.folderId, onConflict: { replaces: known.document.id } })
      await remember(result.documentId, result.versionId ?? null)
      return said(result.unchanged ? 'already_there' : 'new_version', result.documentId, result.filename)
    }
    const { named, otherwise } = await sameContentInProject(keeping, sent)
    if (named) {
      await remember(named.id, null)
      return said('already_there', named.id, named.filename, 'The same file was already in the project.')
    }
    if (otherwise && isOneState(sent.name, otherwise.filename)) {
      await remember(otherwise.id, null)
      return said('already_there', otherwise.id, otherwise.filename, `The project already has this plan, with the same content, as “${otherwise.filename}”.`)
    }
    const into = keeping.folderId === undefined ? await keeping.places.look(place) : { folderId: keeping.folderId, isNew: false }
    const plan = await planInProject(session, projectId, sent.name, into.isNew ? undefined : into.folderId)
    const conflict = plan && (await planConflict(session, projectId, plan, sent.name))
    if (conflict?.choices && keeping.sameName === 'ask') return { status: 'name_taken', documentId: null, name: sent.name, conflict }
    if (plan && keeping.sameName !== 'keep_both' && !conflict?.choices) {
      const { id, filename, folderId } = plan.row
      if (folded(filename) !== folded(sent.name)) return await follow(plan.row, keeping.folderId === undefined ? folderId : keeping.folderId)
      const result = await upload(keeping, sent, { folderId, onConflict: { replaces: id } })
      await remember(result.documentId, result.versionId ?? null)
      return said('new_version', result.documentId, result.filename)
    }
    const filed = await fileNew(keeping, place, sent, `file-server:${pathKey}:${earlier[0]?.documentId ?? 'first'}`)
    if ('conflict' in filed) return { status: 'name_taken', documentId: null, name: sent.name, conflict: filed.conflict }
    const { result, filedIn, reason } = filed
    await remember(result.documentId, result.versionId ?? null)
    if (result.unchanged || result.replaced) return said(result.unchanged ? 'already_there' : 'new_version', result.documentId, result.filename, reason)
    return {
      ...said('kept', result.documentId, result.filename, reason ?? (plan ? besidePlan(plan.row.filename) : undefined)),
      ...(filedIn ? { filedIn } : {}),
      ...(otherwise ? { sameAs: { documentId: otherwise.id, name: otherwise.filename } } : {}),
    }
  } finally {
    await forgetSent(session, sent.fileId)
  }
}

/** One at a time for one file of the server in one project, so that two people make one document of it. */
async function alone<T>(keeping: Keeping, pathKey: string, run: () => Promise<T>): Promise<T> {
  const place = { organizationId: keeping.session.organizationId, projectId: keeping.projectId, pathKey }
  const holder = randomUUID()
  const topic = keepTopic(keeping.projectId, pathKey)
  const until = () => new Date(Date.now() + HOLD_MS)
  const held = await untilAnswered(topic, async () => (await takeHold(place, holder, until(), new Date())) || null, { waitMs: WAIT_MS, signal: keeping.signal })
  if (!held) throw new ApiError(409, 'CONFLICT', 'Somebody else is keeping this file right now. Try again in a moment.', { reason: 'busy' })
  const renewing = setInterval(() => {
    renewHold(place, holder, until()).catch((error: unknown) => console.warn('[file-server] the hold on a file could not be renewed:', error))
  }, RENEW_MS)
  try {
    return await run()
  } finally {
    clearInterval(renewing)
    await releaseHold(place, holder)
    await wake(topic)
  }
}

async function keepOne(keeping: Keeping, path: string): Promise<KeptFile> {
  const failed = (reason: string, problem: string): KeptFile => ({ path, status: 'failed', documentId: null, name: lastNameOf(path), reason, problem })
  if (keeping.signal?.aborted) return failed('This file was not started, because nobody waited any more.', 'not_started')
  try {
    const { result } = await followingFolders(keeping.session, keeping.projectId, async (mounted) => {
      const place = fileAt(path, mounted)
      requireReachable(place.mounted)
      await assertUploadTypeAllowed(keeping.session, lastNameOf(place.below), keeping.projectId)
      const pathKey = pathKeyOf(place.mounted.server, joined(place.mounted.folder, place.below))
      return alone(keeping, pathKey, () => keepHeld(keeping, place, pathKey))
    })
    return { path, ...result }
  } catch (error) {
    if (error instanceof ApiError) return failed(error.message, reasonOf(error))
    console.error('[file-server] a file could not be kept:', error)
    return failed('The workspace could not file it. Try again.', 'internal')
  }
}

export async function keepServerFiles(session: AuthorizedSession, projectId: string, { paths, folderId, documentId = null, sameName }: KeepRequest, request: Request): Promise<KeptFiles> {
  if (documentId && paths.length > 1) throw badQuestion('One document has one next version: send `documentId` with a single path.')
  await requireMounted(session, projectId)
  await requireFolderWrite(session, projectId, [folderId ?? null])
  const keeping: Keeping = { session, projectId, folderId, places: filingPlaces(session, projectId), documentId, sameName, signal: request.signal, request, listings: new Map() }
  return { files: await inPool([...new Set(paths)], AT_ONCE, (path) => keepOne(keeping, path)) }
}

export async function keeperOf(session: AuthorizedSession, projectId: string, folderId: string | null | undefined, wholeFolder: string | null = null): Promise<(path: string, sameName: KeepRequest['sameName']) => Promise<KeptFile>> {
  const mounted = await requireMounted(session, projectId)
  await requireFolderWrite(session, projectId, [folderId ?? null])
  const place = folderId !== undefined && wholeFolder !== null ? placeOf(wholeFolder, mounted) : null
  const meant: MeantFolder | undefined = place && place !== 'root' ? { place, folderId: folderId ?? null } : undefined
  const together = { session, projectId, folderId: meant ? undefined : folderId, places: filingPlaces(session, projectId, { meant, keepsFolders: wholeFolder !== null }), documentId: null, listings: new Map() }
  return (path, sameName) => keepOne({ ...together, sameName }, path)
}

export async function filingPlaceFor(session: AuthorizedSession, projectId: string, folder: string): Promise<FilingPlace> {
  const mounted = await requireMounted(session, projectId)
  await requireFolderWrite(session, projectId, [null])
  const place = placeOf(folder, mounted)
  if (place === null || place === 'root') throw unknownPlace(folder, mounted.map(({ name }) => name))
  return filingPlaces(session, projectId).look({ ...place, below: joined(place.below, 'file') })
}
