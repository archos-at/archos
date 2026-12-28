import 'server-only'
import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getAccessibleDocument } from '@/lib/documents/access'
import { hasPassedScreening } from '@/lib/documents/document-reader'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { uploadExtensionOf } from '@/shared/config/file-upload'
import { ask } from './ask'
import { badQuestion, savesNothing, unknownPlace } from './errors'
import { joined, lastNameOf, mountPath, placeOf } from './mount'
import { requireMounted, requireReachable } from './reach'
import type { SavedFile, SaveRequest } from './wire'

const LONGEST_MS = 10 * 60_000

/** A name given without its ending gets the document’s own, so that the office’s programs still open it. */
function nameFor(filename: string, asked: string | undefined): string {
  if (asked === undefined) return filename
  const extension = uploadExtensionOf(filename)
  return !extension || uploadExtensionOf(asked) === extension ? asked : `${asked}${filename.slice(filename.lastIndexOf('.'))}`
}

export async function saveToServer(session: AuthorizedSession, projectId: string, { documentId, path, name }: SaveRequest, request: Request): Promise<SavedFile> {
  const mounted = await requireMounted(session, projectId)
  await requireProjectAccess(session, projectId, 'project:documents:write')
  const document = await getAccessibleDocument(session, documentId, 'read')
  if (document.projectId !== projectId || !hasPassedScreening(document)) throw new NotFoundError()
  const { fileId, contentHash, fileSize } = document
  const sha256 = contentHash?.replace(/^sha256:/, '')
  if (!fileId || !sha256 || fileSize === null) throw new UnprocessableError('This document has no file of its own that could be saved on the server.')

  const place = placeOf(path, mounted)
  if (place === null) throw unknownPlace(path, mounted.map((one) => one.name))
  if (place === 'root') throw badQuestion('Name one of the linked folders in `path`, or a folder in it.')
  requireReachable(place.mounted)
  const { server, folder, share } = place.mounted
  if (!share?.saves) throw savesNothing(server.name, folder)

  await recordDocumentAccess(session, document, 'download')
  const { result } = await ask(
    session,
    server,
    {
      tool: 'save',
      arguments: { folder, path: joined(place.below, nameFor(document.filename, name)), index: 0, size: fileSize, sha256 },
      files: [{ index: 0, direction: 'download', fileId, size: fileSize }],
      timeoutMs: LONGEST_MS,
    },
    request.signal
  )
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'file_server.file_saved',
    targetType: 'document',
    targetId: document.id,
    alsoTargets: [{ type: 'file_server', id: server.id }],
    metadata: { projectId, fileSize },
    request,
  })
  return { path: mountPath(place.mounted.name, result.path), name: lastNameOf(result.path), size: result.size ?? fileSize, modified: result.modified ?? null }
}
