import { z } from 'zod'
import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { requireVerifiedContext } from '@/lib/api/internal-envelope'
import { withOptionalSystemReader, withTenant } from '@/lib/db/tenant-context'
import { NotFoundError } from '@/lib/api/errors'
import { refuseLicensedFileForScript } from '@/lib/base-knowledge/door-guard'
import { restrictedCollectionBase } from '@/lib/authz/folder-access-rule'
import { drawableRestrictedCollections } from '@/lib/conversations/restricted-use'
import { decisionFromRequest, withTurnShelves } from '@/lib/conversation-context'
import type { ConversationDecision } from '@/lib/conversation-context/wire'
import { AmbiguousDocumentNameError } from '@/lib/documents/ambiguous-name'
import {
  findReadableStoredFileById,
  findStoredFilesByCollectionAndFilename,
  findUncheckedDocumentOf,
  type StoredDocumentFile,
  type StoredFileName,
  type StoredFileReader,
} from '@/lib/documents/repository'
import { UncheckedDocumentError } from '@/lib/documents/unchecked-document'
import { listVersionsToServe } from '@/lib/documents/version-repository'
import { selectServedVersion, VersionNotServedError, versionHistory, versionSelectorSchema } from '@/lib/documents/served-version'
import { activeCalibrationsOfPage } from '@/lib/drawing-calibrations/page-read'
import { symbolSortingOfPage } from '@/lib/drawing-symbol-sorting/page-read'
import { type VerifiedRequestContext } from '@/lib/request-context'
import { isPersonalShelfCollectionName, personalShelfCollectionName } from '@/lib/personal-shelf/collection'
import { admitPersonalShelf } from '@/lib/conversations/personal-shelf-use'


const querySchema = z
  .object({
    collection: z.string().min(1),
    documentId: z.guid().optional(),
    filename: z.string().min(1).optional(),
    organizationId: z.string().min(1).optional(),
    version: versionSelectorSchema.optional(),
    history: z.literal('1').optional(),
    calibrationsPage: z.coerce.number().int().min(1).optional(),
    forScript: z.literal('1').optional(),
  })
  .transform(({ documentId, filename, ...rest }, ctx) => {
    const target: StoredFileName | null = documentId ? { documentId } : filename ? { filename } : null
    if (target) return { ...rest, target }
    ctx.addIssue({ code: 'custom', message: 'name the document by documentId, or by filename' })
    return z.NEVER
  })

type DocumentFileQuery = z.infer<typeof querySchema>

function presentedContext(request: Request): VerifiedRequestContext | null {
  const presented =
    request.headers.has('X-Request-Context') || request.headers.has('X-Request-Context-Sig')
  return presented ? requireVerifiedContext(request) : null
}

function isRestrictedCollection(collection: string): boolean {
  return restrictedCollectionBase(collection.toLowerCase()) !== null
}

function decidedFor(decision: ConversationDecision, context: VerifiedRequestContext, collection: string, restricted: boolean): boolean {
  if (decision.organizationId !== context.organizationId || decision.userId !== context.userId) return false
  if (decision.conversationId !== (context.conversationId ?? null)) return false
  if (!decision.may.shelves.some((entry) => entry.collection === collection)) return false
  return !restricted || decision.may.restrictedCollections.includes(collection)
}

async function requireReadable(
  collection: string,
  context: VerifiedRequestContext | null,
  decision: ConversationDecision | null = null
): Promise<void> {
  const personal = isPersonalShelfCollectionName(collection.toLowerCase())
  const restricted = isRestrictedCollection(collection) || personal
  if (!context) {
    if (restricted) throw new NotFoundError('Document not found')
    return
  }
  if (!context.collectionScope.includes(collection)) throw new NotFoundError('Document not found')
  if (decision && !decidedFor(decision, context, collection, restricted)) throw new NotFoundError('Document not found')
  if (!restricted) return
  if (!context.conversationId && collection === personalShelfCollectionName(context.organizationId, context.userId)) return
  if (!context.conversationId) throw new NotFoundError('Document not found')
  if (personal) {
    const request = {
      organizationId: context.organizationId,
      conversationId: context.conversationId,
      userId: context.userId,
      answerMessageId: decision?.answerMessageId ?? null,
    }
    if ((await admitPersonalShelf(request, [collection], decision)).length === 0) throw new NotFoundError('Document not found')
    return
  }
  const drawable = await drawableRestrictedCollections(
    {
      organizationId: context.organizationId,
      conversationId: context.conversationId,
      userId: context.userId,
      projectId: context.projectId,
    },
    [collection]
  )
  if (!drawable.includes(collection)) throw new NotFoundError('Document not found')
}

async function onlyDocumentNamed(
  collection: string,
  filename: string,
  organizationId: string | undefined,
  reader: StoredFileReader
): Promise<StoredDocumentFile | null> {
  const rows = await findStoredFilesByCollectionAndFilename(collection, filename, organizationId, reader)
  if (rows.length > 1) throw new AmbiguousDocumentNameError()
  return rows[0] ?? null
}

async function whyNotRead(
  collection: string,
  target: StoredFileName,
  organizationId: string | undefined,
  { userId }: StoredFileReader
): Promise<NotFoundError | UncheckedDocumentError> {
  const unchecked = organizationId && userId ? await findUncheckedDocumentOf(userId, target, collection, organizationId) : null
  return unchecked ? new UncheckedDocumentError(unchecked) : new NotFoundError('Document not found')
}

async function lookUp(
  { collection, target, version, history }: DocumentFileQuery,
  organizationId: string | undefined,
  reader: StoredFileReader
) {
  const document =
    'documentId' in target
      ? await findReadableStoredFileById(target.documentId, collection, organizationId, reader)
      : await onlyDocumentNamed(collection, target.filename, organizationId, reader)
  if (!document) throw await whyNotRead(collection, target, organizationId, reader)
  const picks = [...(document.versionId ? [{ id: document.versionId }] : []), ...(version ? [version] : [])]
  const versions = await listVersionsToServe(document.id, document.organizationId, picks)
  const answer = selectServedVersion(document, versions, version)
  if (answer.kind === 'refused') throw new VersionNotServedError(answer.reason)
  return {
    documentId: document.id,
    ...answer.served,
    ...(history ? { versions: versionHistory(document, versions) } : {}),
  }
}

type Found = Awaited<ReturnType<typeof lookUp>>

async function withCalibrations(found: Found, page: number | undefined, context: VerifiedRequestContext | null) {
  if (page === undefined) return found
  if (!context || !found.versionId) return { ...found, calibrations: [], symbolSorting: null }
  const target = { documentId: found.documentId, versionId: found.versionId, page }
  const [calibrations, symbolSorting] = await Promise.all([
    activeCalibrationsOfPage(context.organizationId, target),
    symbolSortingOfPage(context.organizationId, target),
  ])
  return { ...found, calibrations, symbolSorting }
}

export const GET = internalApiRoute(
  'document-file',
  async ({ request }) => {
    const query = parseQuery(request, querySchema)
    const presented = presentedContext(request)
    if (presented) {
      const context = withTurnShelves(request, presented)
      const decision = decisionFromRequest(request)
      if (query.organizationId && query.organizationId !== context.organizationId) {
        throw new NotFoundError('Document not found')
      }
      return withTenant({ organizationId: context.organizationId, userId: context.userId }, async () => {
        await requireReadable(query.collection, context, decision)
        const found = await lookUp(query, context.organizationId, { userId: context.userId })
        if (query.forScript) await refuseLicensedFileForScript(context.organizationId, found.documentId)
        return withCalibrations(found, query.calibrationsPage, context)
      })
    }
    return withOptionalSystemReader(
      query.organizationId,
      'ingestion',
      'document addressed by collection name, with no envelope and no organization supplied',
      async () => {
        await requireReadable(query.collection, null)
        return withCalibrations(await lookUp(query, query.organizationId, {}), query.calibrationsPage, null)
      }
    )
  },
  { tenancy: { fromPayload: 'the signed envelope, or ?organizationId when the collection is an Archiv' } }
)
