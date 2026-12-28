import 'server-only'
import { randomUUID } from 'node:crypto'
import { ApiError, BadRequestError, ConflictError, InsufficientStorageError, NotFoundError, PayloadTooLargeError, ServiceUnavailableError, UnauthorizedError } from '@/lib/api/errors'
import { declaredContentLength, streamBodyTo } from '@/lib/api/bounded-body'
import { recordAuditEvent } from '@/lib/audit/service'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { isOrgAdmin } from '@/lib/authz/organizations'
import type { FileServer, FileServerCall, FileServerCallFile } from '@/lib/db/schema/file-servers'
import { answered } from '@/lib/documents/file-answers'
import { claimUploadLinkPut, recordUploadLink } from '@/lib/documents/upload-link-stagings'
import { UPLOAD_LINK_SECONDS } from '@/lib/documents/upload-link-wire'
import { forgetBlobs } from '@/lib/files/blobs'
import { files } from '@/lib/files/client'
import { uploadLinkHome } from '@/lib/files/home'
import { untilAnswered } from '@/lib/realtime/until-answered'
import { selectorOf } from '@/lib/selector-token/token'
import { stageFile } from '@/lib/storage/admission'
import { mimeTypeForFileName } from '@/shared/config/file-upload'
import { attachFile, claimCalls, failForgotten, filesOfCall, finishCall, noteRefused, returnUndelivered, runningCall, type Finish } from './call-repository'
import { codeHashOf, serverTokens } from './credential'
import { callTopic, serverTopic, tellOffice, wake } from './live'
import { offeredUpdate } from './release'
import { exchangeCode, findServerBySelector, isConnected, officeOfCode, officeOfSelector, recordSync, signOff, stillConnected, whoMadeCode } from './server-repository'
import { toolInputSchemas, toolResultSchemas, type CallResult, type ConnectRequest, type ConnectResponse, type SyncRequest, type SyncResponse } from './wire'

const FILE_TYPE = 'application/octet-stream'
const DELIVERY_GRACE_MS = 5_000

const notConnected = () => new UnauthorizedError('This server is not connected. Connect it again with a new code.')
const codeUsedUp = () => new UnauthorizedError('This code is used up, too old or mistyped. Make a new one.')
const nobodyWaits = () => new NotFoundError('Nobody waits for this call any more.')

export async function requireServer(request: Request): Promise<FileServer> {
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? ''
  const selector = selectorOf(token)
  const office = selector ? await officeOfSelector(selector) : null
  const server = office && selector ? await findServerBySelector(office, selector) : null
  if (!serverTokens.matches(token, server?.credentialHash ?? null) || !server) throw notConnected()
  return server
}

/** Who made the code, as they stand now: a code dies with the right to make one. */
async function administratorOf(organizationId: string, userId: string): Promise<AuthorizedSession> {
  const session = await resolvePinnedRequesterSessionStrict({ organizationId, userId, email: null }).catch((error: unknown) => {
    console.warn('[file-server] whoever made a code could not be looked up:', error)
    throw new ServiceUnavailableError('The code could not be checked just now. Try again shortly.')
  })
  if (!session || !isOrgAdmin(session) || !isFileServerEnabled(session)) throw codeUsedUp()
  return session
}

export async function connect(arriving: ConnectRequest, request: Request, now = new Date()): Promise<ConnectResponse> {
  const codeHash = codeHashOf(arriving.code)
  const organizationId = codeHash && (await officeOfCode(codeHash))
  const createdBy = organizationId && (await whoMadeCode(organizationId, codeHash, now))
  if (!createdBy) throw codeUsedUp()
  const administrator = await administratorOf(organizationId, createdBy)
  const minted = serverTokens.mint()
  const server = await exchangeCode(organizationId, codeHash, minted, arriving, now)
  if (!server) throw codeUsedUp()
  await wake(serverTopic(server.id))
  await tellOffice(organizationId, { kind: 'file-server.servers' })
  await recordAuditEvent({
    organizationId,
    actor: { userId: createdBy, email: administrator.email },
    action: 'file_server.connected',
    targetType: 'file_server',
    targetId: server.id,
    metadata: { name: server.name, platform: server.platform, folders: server.folders.length },
    request,
  })
  return { token: minted.token, organizationName: administrator.organizationName ?? null }
}

export async function leave(server: FileServer, request: Request): Promise<void> {
  if (!(await signOff(server))) throw notConnected()
  await loseCalls(server, [], new Date(), 'The office’s server signed off while it worked on this.')
  await wake(serverTopic(server.id))
  await tellOffice(server.organizationId, { kind: 'file-server.servers' })
  await recordAuditEvent({
    organizationId: server.organizationId,
    actor: { userId: server.connectedBy },
    action: 'file_server.disconnected',
    targetType: 'file_server',
    targetId: server.id,
    metadata: { because: 'server', name: server.name, platform: server.platform },
    request,
  })
}

async function loseCalls(server: FileServer, workingOn: readonly string[], startedBefore: Date, message: string): Promise<void> {
  const lost = await failForgotten(server, workingOn, startedBefore, { code: 'internal', message: `${message} Ask again.` }, new Date())
  await Promise.all(lost.map((callId) => wake(callTopic(callId))))
}

const sameJson = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other)

async function tellWhatChanged(before: FileServer, after: FileServer, now: Date): Promise<void> {
  if (!isConnected(before, now) || before.version !== after.version || !sameJson(before.folders, after.folders)) await tellOffice(after.organizationId, { kind: 'file-server.servers' })
  else if (!sameJson(before.reading, after.reading)) await tellOffice(after.organizationId, { kind: 'file-server.reading' })
}

const wireCall = ({ id, tool, arguments: asked, deadlineAt }: FileServerCall): SyncResponse['calls'][number] => ({ id, name: tool, arguments: asked, deadlineAt: deadlineAt.toISOString() })

export async function sync(server: FileServer, report: SyncRequest, signal: AbortSignal, now = new Date()): Promise<SyncResponse> {
  const current = await recordSync(server, report, now)
  if (!current) throw notConnected()
  await tellWhatChanged(server, current, now)
  await loseCalls(server, report.workingOn, new Date(now.getTime() - DELIVERY_GRACE_MS), 'The program on the office’s server was restarted while it worked on this.')
  const update = await offeredUpdate(report.version)

  const nextCalls = async (): Promise<FileServerCall[] | 'ended' | null> => {
    const claimed = await claimCalls(server, report.free, new Date())
    if (claimed.length > 0) return claimed
    return (await stillConnected(current)) ? null : 'ended'
  }
  const calls = await untilAnswered(serverTopic(server.id), nextCalls, { waitMs: report.waitSeconds * 1000, signal })
  if (calls === 'ended') throw notConnected()
  if (!calls) return { calls: [], update }
  if (signal.aborted) {
    await returnUndelivered(server, calls.map(({ id }) => id))
    return { calls: [], update }
  }
  return { calls: calls.map(wireCall), update }
}

function finishOf(call: FileServerCall, result: CallResult): Finish {
  if (result.outcome === 'failed') return result
  const read = toolResultSchemas[call.tool].safeParse(result.result)
  if (read.success) return { outcome: 'completed', content: JSON.stringify(result.result) }
  console.warn(`[file-server] the answer of ${call.tool} is not one this workspace reads:`, read.error.issues.slice(0, 5))
  return { outcome: 'failed', error: { code: 'internal', message: 'The answer of the office’s server could not be read. Its program may be older than the workspace.' } }
}

export async function acceptResult(server: FileServer, callId: string, result: CallResult): Promise<void> {
  const call = await runningCall(server, callId)
  if (!call || !(await finishCall(server, callId, finishOf(call, result), new Date()))) throw nobodyWaits()
  await wake(callTopic(callId))
}

/** The name the call asked for under this index, so that the bytes are kept as what they are. */
function mediaTypeOf(call: FileServerCall, index: number): string {
  const asked = toolInputSchemas.send.safeParse(call.arguments).data?.files.find((file) => file.index === index)
  return (asked && mimeTypeForFileName(asked.path)) || FILE_TYPE
}

const roomLeft = (call: FileServerCall, sent: readonly FileServerCallFile[]): number =>
  (toolInputSchemas.send.safeParse(call.arguments).data?.max_bytes ?? 0) - sent.reduce((sum, { size }) => sum + (size ?? 0), 0)

/** A file on its way from the server is a staged upload of the person who asked: it counts against the quota, and is forgotten with it when nobody uses it. */
export async function acceptFile(server: FileServer, callId: string, index: number, request: Request): Promise<void> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== FILE_TYPE) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', `Send the file as ${FILE_TYPE}.`)
  const call = await runningCall(server, callId)
  const sent = call ? await filesOfCall(server, callId) : []
  const wanted = sent.find((file) => file.index === index && file.direction === 'upload')
  if (!call || !wanted) throw nobodyWaits()
  if (wanted.fileId) throw new ConflictError('This file came already.')
  const length = declaredContentLength(request)
  if (length === 0) return
  const room = roomLeft(call, sent)
  if (length > room) {
    await noteRefused(server, callId, index, 'too_large')
    throw new PayloadTooLargeError(Math.max(room, 0))
  }
  const fileId = randomUUID()
  const { organizationId } = server
  const forget = () => forgetBlobs(organizationId, [fileId])
  await recordUploadLink({ fileId, organizationId, userId: call.askedBy, size: length, expiresAt: new Date(Date.now() + UPLOAD_LINK_SECONDS * 1000) })
  const stored = await streamBodyTo(request, { expectedLength: length, maxBytes: length }, (body) =>
    stageFile(organizationId, fileId, uploadLinkHome(call.askedBy), { body, length, contentType: mediaTypeOf(call, index) })
  ).catch(async (error: unknown) => {
    await forget()
    if (error instanceof InsufficientStorageError) await noteRefused(server, callId, index, 'quota')
    throw error
  })
  await claimUploadLinkPut(organizationId, fileId)
  if (await attachFile(server, callId, index, { fileId, size: stored.fileSize, sha256: stored.contentHash.replace(/^sha256:/, '') })) return
  await forget()
  throw nobodyWaits()
}

export async function handOutFile(server: FileServer, callId: string, index: number): Promise<Response> {
  const call = await runningCall(server, callId)
  const file = call && (await filesOfCall(server, callId)).find((one) => one.index === index && one.direction === 'download')
  if (!file?.fileId) throw nobodyWaits()
  const bytes = await answered(files.bytes(server.organizationId, file.fileId))
  return new Response(bytes.body, { headers: { 'Content-Type': FILE_TYPE, 'Content-Length': String(file.size), 'Cache-Control': 'private, no-store' } })
}

export function indexOf(given: string): number {
  if (!/^\d{1,2}$/.test(given)) throw new BadRequestError('A file of a call is named by its index.')
  return Number(given)
}
