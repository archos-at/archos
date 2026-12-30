import 'server-only'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, ServiceUnavailableError } from '@/lib/api/errors'
import { declaredContentLength, streamBodyTo } from '@/lib/api/bounded-body'
import { appOriginOf } from '@/lib/app-origin'
import type { AuthorizedSession } from '@/lib/auth/types'
import { readBlob } from '@/lib/files/blobs'
import { FilesRefusal, files } from '@/lib/files/client'
import { uploadLinkHome } from '@/lib/files/home'
import { type SigningKey, type SigningKeys, signingKeysFor } from '@/lib/signing-keys'
import { UNKNOWN_CONTENT_TYPE, forgetFile, stageFile } from '@/lib/storage/admission'
import { assertWithinStorageQuota } from '@/lib/storage/service'
import { admitFileBeforeReading } from './upload-admission'
import {
  claimUploadLinkFiling,
  claimUploadLinkPut,
  recordUploadLink,
  releaseUploadLinkFiling,
  releaseUploadLinkPut,
} from './upload-link-stagings'
import {
  UPLOAD_LINK_SECONDS,
  type LinkedUploadReceived,
  type UploadLinkAnswer,
  type UploadLinkRequest,
} from './upload-link-wire'

const SIGNATURE_DOMAIN = 'grid:upload-link:v1'
const SIGNING_KEY_LABEL = 'grid:upload-link:signing-key:v1'

const NEW_LINK = 'ask for a new one with document-upload `as: link`'

const claimsSchema = z.object({
  organizationId: z.string().min(1),
  userId: z.string().min(1),
  fileId: z.string().uuid(),
  size: z.number().int().positive(),
  media: z.string().min(1),
  exp: z.number().int().positive(),
})
type UploadLinkClaims = z.infer<typeof claimsSchema>

export function uploadLinkSigningKey(internalSecret: string): Buffer {
  return createHmac('sha256', internalSecret).update(SIGNING_KEY_LABEL, 'utf8').digest()
}

function signingKeys(): SigningKeys {
  const keys = signingKeysFor('upload-link', uploadLinkSigningKey)
  if (!keys) throw new ServiceUnavailableError('Upload links are not configured on this deployment; send the file as contentBase64')
  return keys
}

function signatureOf(payload: string, key: SigningKey): string {
  return createHmac('sha256', key.secret).update(`${SIGNATURE_DOMAIN}:${payload}`, 'utf8').digest('hex')
}

export function uploadLinkToken(claims: UploadLinkClaims, key: SigningKey = signingKeys().current): string {
  const payload = Buffer.from(JSON.stringify(claimsSchema.parse(claims)), 'utf8').toString('base64url')
  const signed = `${payload}.${signatureOf(payload, key)}`
  return key.id === null ? signed : `${key.id}.${signed}`
}

export function verifyUploadLinkToken(fileId: string, token: string | null, nowMs: number = Date.now()): UploadLinkClaims {
  const refused = new ForbiddenError(`This upload link is not valid or has expired; ${NEW_LINK}`)
  const parts = (token ?? '').split('.')
  const keyId = parts.length === 3 ? parts.shift()! : null
  const [payload, signature, ...rest] = parts
  if (!payload || !signature || rest.length > 0) throw refused
  const key = signingKeys().find(keyId)
  if (!key) throw refused
  const expected = Buffer.from(signatureOf(payload, key), 'utf8')
  const presented = Buffer.from(signature, 'utf8')
  if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) throw refused
  let decoded: unknown
  try {
    decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  } catch {
    throw refused
  }
  const claims = claimsSchema.safeParse(decoded)
  if (!claims.success || claims.data.fileId !== fileId || claims.data.exp * 1000 <= nowMs) throw refused
  return claims.data
}

function appOrigin(request: Request): string {
  return appOriginOf() ?? new URL(request.url).origin
}

export async function mintUploadLink(
  session: AuthorizedSession,
  request: Request,
  wanted: UploadLinkRequest,
  nowMs: number = Date.now(),
): Promise<UploadLinkAnswer> {
  const { current: key } = signingKeys()
  await admitFileBeforeReading(session, { filename: wanted.name, size: wanted.size })
  await assertWithinStorageQuota(session.organizationId, wanted.size)
  const claims: UploadLinkClaims = {
    organizationId: session.organizationId,
    userId: session.userId,
    fileId: randomUUID(),
    size: wanted.size,
    media: wanted.mimeType || UNKNOWN_CONTENT_TYPE,
    exp: Math.floor(nowMs / 1000) + UPLOAD_LINK_SECONDS,
  }
  await recordUploadLink({
    fileId: claims.fileId,
    organizationId: claims.organizationId,
    userId: claims.userId,
    size: claims.size,
    expiresAt: new Date(claims.exp * 1000),
  })
  const url = `${appOrigin(request)}/api/documents/upload-links/${claims.fileId}?token=${uploadLinkToken(claims, key)}`
  const headers = { 'Content-Type': claims.media }
  return {
    stagedFileId: claims.fileId,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
    put: { method: 'PUT', url, headers },
    curl: `curl -sS -T '<path to the file>' -H 'Content-Type: ${claims.media}' '${url}'`,
    then: {
      operation: 'document-upload',
      input: { as: 'file', body: { fields: { stagedFileId: claims.fileId, name: wanted.name } } },
      add:
        'once the PUT answered 200, call it with these fields plus where the file goes: `projectId` (from project-list) or ' +
        '`scope` (`office_shelf`, `personal`), and optionally `folderId`, `onConflict`, `uploadBatchId`',
    },
  }
}

function usedAlready(): ConflictError {
  return new ConflictError(`This upload link was used already; file its bytes with document-upload, or ${NEW_LINK}`)
}

export async function receiveLinkedUpload(request: Request, fileId: string): Promise<LinkedUploadReceived> {
  const claims = verifyUploadLinkToken(fileId, new URL(request.url).searchParams.get('token'))
  if (declaredContentLength(request) !== claims.size) {
    throw new BadRequestError(`Content-Length must be ${claims.size}, the size this link was made for`)
  }
  const claim = await claimUploadLinkPut(claims.organizationId, claims.fileId)
  if (claim === 'unknown') throw new ForbiddenError(`This upload link is not valid or has expired; ${NEW_LINK}`)
  if (claim === 'used') throw usedAlready()
  try {
    const stored = await streamBodyTo(request, { expectedLength: claims.size, maxBytes: claims.size }, (body) =>
      stageFile(claims.organizationId, claims.fileId, uploadLinkHome(claims.userId), {
        body,
        length: claims.size,
        contentType: claims.media,
      }),
    )
    return {
      stagedFileId: claims.fileId,
      size: stored.fileSize,
      sha256: stored.contentHash,
      next: 'call document-upload with body.fields.stagedFileId and name, and where the file goes',
    }
  } catch (error) {
    if (error instanceof FilesRefusal && (error.refused.error === 'already_stored' || error.refused.error === 'id_in_use')) {
      throw usedAlready()
    }
    await releaseUploadLinkPut(claims.organizationId, claims.fileId)
    throw error
  }
}

export async function linkedUploadFile(session: AuthorizedSession, stagedFileId: string, name: string): Promise<File> {
  const gone = new NotFoundError(`No uploaded file is waiting under this stagedFileId; PUT the bytes first, or ${NEW_LINK}`)
  const staged = await files.file(session.organizationId, stagedFileId)
  if (!staged || staged.home !== uploadLinkHome(session.userId)) throw gone
  if (!(await claimUploadLinkFiling(session.organizationId, session.userId, stagedFileId))) throw gone
  try {
    const bytes = await readBlob(session.organizationId, stagedFileId)
    if (!bytes) throw gone
    return new File([bytes as BlobPart], name, { type: staged.media })
  } catch (error) {
    await releaseUploadLinkFiling(session.organizationId, stagedFileId)
    throw error
  }
}

export async function releaseLinkedUpload(session: AuthorizedSession, stagedFileId: string): Promise<void> {
  await releaseUploadLinkFiling(session.organizationId, stagedFileId)
}

export async function forgetLinkedUpload(session: AuthorizedSession, stagedFileId: string): Promise<void> {
  await forgetFile(session.organizationId, stagedFileId)
}
