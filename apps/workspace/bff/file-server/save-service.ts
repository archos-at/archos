import 'server-only'
import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { filedInOf } from '@/lib/audit/document-names'
import { recordAuditEvent, recordAuditEventOrThrow } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { bestEffort } from '@/lib/best-effort'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getAccessibleDocument } from '@/lib/documents/access'
import { hasPassedScreening } from '@/lib/documents/document-reader'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { uploadExtensionOf } from '@/shared/config/file-upload'
import { badQuestion, reasonOf, savesNothing, unknownPlace } from './errors'
import { askIn, followingFolders } from './follow-folder'
import { rememberCopy } from './recognise'
import { joined, lastNameOf, mountPath, placeOf, type MountPlace } from './mount'
import { requireMounted, requireReachable, type Mounted } from './reach'
import type { SavedFile, SaveRequest } from './wire'

const LONGEST_MS = 10 * 60_000
const AUDIT_CHARACTERS = 500

/** A name given without its ending gets the document’s own, so that the office’s programs still open it. */
function nameFor(filename: string, asked: string | undefined): string {
  if (asked === undefined) return filename
  const extension = uploadExtensionOf(filename)
  return !extension || uploadExtensionOf(asked) === extension ? asked : `${asked}${filename.slice(filename.lastIndexOf('.'))}`
}

function placeToSave(path: string, mounted: readonly Mounted[]): MountPlace<Mounted> {
  const place = placeOf(path, mounted)
  if (place === null) throw unknownPlace(path, mounted.map((one) => one.name))
  if (place === 'root') throw badQuestion('Name one of the linked folders in `path`, or a folder in it.')
  requireReachable(place.mounted)
  const { server, folder, share } = place.mounted
  if (!share?.saves) throw savesNothing(server.name, folder)
  return place
}

const auditedFolder = ({ mounted, below }: MountPlace<Mounted>): string => joined(mounted.folder, below).slice(0, AUDIT_CHARACTERS)

export async function saveToServer(session: AuthorizedSession, projectId: string, { documentId, path, name }: SaveRequest, request: Request): Promise<SavedFile> {
  const mounted = await requireMounted(session, projectId)
  await requireProjectAccess(session, projectId, 'project:documents:write')
  const document = await getAccessibleDocument(session, documentId, 'read')
  if (document.projectId !== projectId || !hasPassedScreening(document)) throw new NotFoundError()
  const { fileId, contentHash, fileSize } = document
  const sha256 = contentHash?.replace(/^sha256:/, '')
  if (!fileId || !sha256 || fileSize === null) throw new UnprocessableError('This document has no file of its own that could be saved on the server.')

  let place = placeToSave(path, mounted)
  const saveName = nameFor(document.filename, name)
  const saving = {
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    targetType: 'document',
    targetId: document.id,
    alsoTargets: [{ type: 'file_server', id: place.mounted.server.id }],
    filedIn: filedInOf(document),
    request,
  }
  const metadata = () => ({ projectId, folder: auditedFolder(place), filename: saveName.slice(0, AUDIT_CHARACTERS), fileSize })
  await recordDocumentAccess(session, document, 'download')
  await recordAuditEventOrThrow({ ...saving, action: 'file_server.save_started', metadata: metadata() })
  const ended = (outcome: string) => recordAuditEvent({ ...saving, action: 'file_server.save_ended', metadata: { ...metadata(), outcome } })
  const {
    result: { result },
  } = await followingFolders(session, projectId, (now) => {
    place = placeToSave(path, now)
    return askIn(session, place.mounted, { tool: 'save', arguments: { path: joined(place.below, saveName), size: fileSize, sha256 }, file: { fileId, size: fileSize }, timeoutMs: LONGEST_MS }, request.signal)
  }).catch(async (error: unknown) => {
    await ended(reasonOf(error))
    throw error
  })
  await ended('saved')
  const { size = fileSize, modified = null } = result
  if (modified) {
    const saved = { place: { mounted: place.mounted, below: result.path }, path: joined(place.mounted.folder, result.path), size, modified: new Date(modified), sha256 }
    await bestEffort('remembering where a document was saved on the office’s server', () => rememberCopy(session, projectId, document.id, saved))
  }
  return { path: mountPath(place.mounted.name, result.path), name: lastNameOf(result.path), size, modified }
}
