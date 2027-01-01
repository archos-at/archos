import { bestEffort } from '@/lib/best-effort'
import { mayBelongTo } from '@/lib/projects/belongs-elsewhere'
import { apiRoute, parseFormData } from '@/lib/api/handler'
import { DOCUMENT_UPLOAD_LIMIT } from '@/lib/limits'
import { BadRequestError, ForbiddenError } from '@/lib/api/errors'
import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { readRevisionOf } from '@/lib/documents/revision-upload'
import { readNameConflictResolution } from '@/lib/documents/name-conflict'
import { readOlderRevisionChoice } from '@/lib/documents/older-revision'
import { uploadDocument, type UploadConflictPolicy } from '@/lib/documents/shelf-upload'
import { SHELF_SCOPES, shelfOf } from '@/lib/documents/shelf-scope'
import { uploadKeyIn } from '@/lib/documents/upload-key'
import { uploadToOfficeShelf } from '@/lib/base-knowledge/office/norm-intake'
import { lookSoon } from '@/lib/file-server/recognise'
import { uploadToPersonalShelf } from '@/lib/personal-shelf/service'
import { announceNormReadingAtUpload } from '@/lib/base-knowledge/office/upload-reading-event'
import { readMailRelease, readScreeningRelease } from '@/lib/upload-screening/service'
import { readUploadBatchId } from '@/lib/upload-batches/service'
import { getLocale } from '@/i18n/server'
import { requireMayFileFrom } from '@/lib/conversations/restricted-egress'
import { shelfCollectionName } from '@/lib/documents/shelf-collection'
import { requireShelfWrite } from '@/lib/documents/shelf-authz'
import { joinOfficePages } from '@/lib/office-shelf/office-pages'
import { requireResourceAccess } from '@/lib/sharing/access'
import { forgetLinkedUpload, linkedUploadFile, releaseLinkedUpload } from '@/lib/documents/upload-links'

const text = (value: FormDataEntryValue | null): string | undefined =>
  typeof value === 'string' && value ? value : undefined

function mailReleaseIn(formData: FormData): boolean {
  const released = readMailRelease(formData.get('mailRelease'))
  if (released && actingReaderIsAgent()) throw new ForbiddenError('Only a person releases an e-mail to the whole project')
  return released
}

type FileSource = File | { stagedFileId: string; name: string }

function fileSource(formData: FormData): FileSource {
  const file = formData.get('file')
  const stagedFileId = text(formData.get('stagedFileId'))
  if (stagedFileId === undefined) {
    if (!(file instanceof File)) throw new BadRequestError('file is required')
    return file
  }
  if (file !== null) throw new BadRequestError('send either file or stagedFileId, not both')
  const name = text(formData.get('name'))
  if (!name) throw new BadRequestError('name is required with stagedFileId')
  return { stagedFileId, name }
}

export const POST = apiRoute(
  async ({ session, request }) => {
    const formData = await parseFormData(request)
    const source = fileSource(formData)
    const scope = text(formData.get('scope'))
    if (scope !== undefined && !(SHELF_SCOPES as readonly string[]).includes(scope)) {
      throw new BadRequestError(`scope must be one of ${SHELF_SCOPES.join(', ')}`)
    }
    const shelf = shelfOf({ scope: scope as (typeof SHELF_SCOPES)[number] | undefined, projectId: text(formData.get('projectId')) }, request, session)
    const onConflict: UploadConflictPolicy = readNameConflictResolution(formData.get('onConflict')) ?? 'refuse'
    const input = {
      folderId: text(formData.get('folderId')) ?? null,
      originPath: text(formData.get('originPath')) ?? null,
      screeningRelease: readScreeningRelease(formData.get('screeningRelease')),
      mailRelease: mailReleaseIn(formData),
      uploadBatchId: readUploadBatchId(formData.get('uploadBatchId')),
      revisionOf: readRevisionOf(formData.get('revisionOf') ?? formData.get('fassungOf')),
      originConversationId: text(formData.get('originConversationId')) ?? null,
      onConflict,
      olderRevision: readOlderRevisionChoice(formData.get('olderRevision')),
      uploadKey: uploadKeyIn(request),
    }
    const { originConversationId } = input
    if (originConversationId) {
      const arriving = source instanceof File ? source : { name: source.name, type: '' }
      await requireShelfWrite(session, shelf, () => joinOfficePages(session.organizationId, [arriving], input.folderId))
      await requireResourceAccess(session, 'conversation', originConversationId, 'viewer')
      await requireMayFileFrom(
        { conversationId: originConversationId, locale: await getLocale() },
        {
          organizationId: session.organizationId,
          projectId: shelf.kind === 'project' ? shelf.projectId : null,
          projectCollection: (await shelfCollectionName(shelf, session.organizationId)) ?? '',
          folderId: input.folderId,
        },
      )
    }
    const file = source instanceof File ? source : await linkedUploadFile(session, source.stagedFileId, source.name)
    const upload = () =>
      shelf.kind === 'personal'
        ? uploadToPersonalShelf(session, file, request, input)
        : shelf.kind === 'project'
          ? uploadDocument(session, { projectId: shelf.projectId, file, ...input }, request)
          : uploadToOfficeShelf(session, file, request, { ...input, asNorm: text(formData.get('asNorm')) === 'true' })
    const uploaded =
      source instanceof File
        ? await upload()
        : await upload().catch(async (error: unknown) => {
            await releaseLinkedUpload(session, source.stagedFileId)
            throw error
          })
    if (!(source instanceof File)) await forgetLinkedUpload(session, source.stagedFileId)
    if (shelf.kind === 'personal') return uploaded
    if (shelf.kind === 'project' && !uploaded.unchanged && !uploaded.skipped) lookSoon(session, shelf.projectId, uploaded.documentId)
    announceNormReadingAtUpload(session, {
      shelf: shelf.kind === 'project' ? 'project' : 'office_shelf',
      fileName: file.name,
      uploadId: input.uploadBatchId,
      revisionOf: input.revisionOf,
    })
    if (shelf.kind !== 'project' || uploaded.unchanged || uploaded.skipped || uploaded.replaced || input.revisionOf) return uploaded
    const { projectId } = shelf
    const elsewhere = await bestEffort('looking whether a file belongs to another project', () =>
      mayBelongTo(session, { projectId, folderId: input.folderId, name: file.name, originPath: input.originPath })
    )
    return elsewhere ? { ...uploaded, mayBelongTo: elsewhere } : uploaded
  },
  {
    authz: {
      enforcedBy:
        'uploadDocument (requireProjectAccess project:documents:write) | uploadToOfficeShelf → uploadOfficeShelfDocument (canManageOfficeShelf, or any member for a new page or a picture for one) | uploadToPersonalShelf (the caller’s own shelf only: shelfOf names session.userId)',
    },
    limits: { rule: DOCUMENT_UPLOAD_LIMIT },
  }
)
