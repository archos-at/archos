import 'server-only'
import { randomUUID } from 'node:crypto'
import { ApiError, ConflictError, InsufficientStorageError, NotFoundError, PayloadTooLargeError, ServiceUnavailableError, UnauthorizedError } from '@/lib/api/errors'
import { declaredContentLength, streamBodyTo } from '@/lib/api/bounded-body'
import { recordAuditEvent } from '@/lib/audit/service'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { isOrgAdmin } from '@/lib/authz/organizations'
import type { FileServer, FileServerCall } from '@/lib/db/schema/file-servers'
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
import { abandonedAmong, attachFile, claimCalls, finishCall, noteRefused, openCallsOf, returnUndelivered, runningCall, settleLost, type Finish } from './call-repository'
import { tellWhoMadeTheLink } from './connected-notice'
import { codeHashOf, serverTokens } from './credential'
import { lostCall, notConnected } from './errors'
import { callTopic, serverTopic, tellOffice, wake } from './live'
import { currentOffer, offeredUpdate, openInstaller, withCodeInName } from './release'
import { exchangeCode, findOpenCode, findServerBySelector, isConnected, isUsedCode, officeOfCode, officeOfSelector, recordSync, signOff, stillConnected } from './server-repository'
import { outageOver, tellWhenReadThrough } from './standing-notices'
import { saidOrByHand } from './server-update'
import { LINK_USED, toolInputSchemas, toolResultSchemas, type CallResult, type ConnectRequest, type ConnectResponse, type FileServerInvitation, type OfficeResponse, type SyncRequest, type SyncResponse } from './wire'

const FILE_TYPE = 'application/octet-stream'

const codeUsedUp = () => new UnauthorizedError('This code is used up, too old or mistyped. Make a new one.')
const linkUsed = () => new ConflictError('A server was connected with this link.', { reason: LINK_USED })
const notJustNow = () => new ServiceUnavailableError('The code could not be checked just now. Try again shortly.')
const nobodyWaits = () => new NotFoundError('Nobody waits for this call any more.')

const bearerOf = (request: Request): string => /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? ''

export async function requireServer(request: Request): Promise<FileServer> {
  const token = bearerOf(request)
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
    throw notJustNow()
  })
  if (!session || !isOrgAdmin(session) || !isFileServerEnabled(session)) throw codeUsedUp()
  return session
}

async function openCode(typed: string, now: Date): Promise<{ codeHash: string; organizationId: string; expiresAt: Date; administrator: AuthorizedSession }> {
  const codeHash = codeHashOf(typed)
  const organizationId = codeHash && (await officeOfCode(codeHash))
  const made = organizationId && (await findOpenCode(organizationId, codeHash, now))
  if (!made) throw codeUsedUp()
  return { codeHash, organizationId, expiresAt: made.expiresAt, administrator: await administratorOf(organizationId, made.createdBy) }
}

async function wasUsed(typed: string): Promise<boolean> {
  const codeHash = codeHashOf(typed)
  const organizationId = codeHash && (await officeOfCode(codeHash))
  return organizationId ? isUsedCode(organizationId, codeHash) : false
}

/** Whoever holds a code reads whose it is before anything connects. The code stays as good as it was. */
export async function whoseCode(request: Request, now = new Date()): Promise<OfficeResponse> {
  const { administrator } = await openCode(bearerOf(request), now)
  if (!administrator.organizationName) throw notJustNow()
  return { organizationName: administrator.organizationName }
}

export async function invitationOf(request: Request, now = new Date()): Promise<FileServerInvitation> {
  const code = bearerOf(request)
  if (await wasUsed(code)) throw linkUsed()
  const { expiresAt, administrator } = await openCode(code, now)
  const { organizationName, name, email } = administrator
  if (!organizationName || !email) throw notJustNow()
  const { installers, containerImage } = await currentOffer()
  return {
    organizationName,
    invitedBy: { name, email },
    expiresAt: expiresAt.toISOString(),
    installers: installers.map((one) => ({ ...one, href: one.href && `/api/file-server/invitation/${one.system}` })),
    containerImage,
  }
}

export async function downloadWithCode(code: string, system: string, signal: AbortSignal, now = new Date()): Promise<Response> {
  await openCode(code, now)
  return withCodeInName(await openInstaller(system, signal), code)
}

export async function connect(arriving: ConnectRequest, request: Request, now = new Date()): Promise<ConnectResponse> {
  const { codeHash, organizationId, administrator } = await openCode(arriving.code, now)
  const minted = serverTokens.mint()
  const exchanged = await exchangeCode(organizationId, codeHash, minted, arriving, now)
  if (!exchanged) throw codeUsedUp()
  const { server, byLink } = exchanged
  await wake(serverTopic(server.id))
  await tellOffice(organizationId)
  await recordAuditEvent({
    organizationId,
    actor: { userId: administrator.userId, email: administrator.email },
    action: 'file_server.connected',
    targetType: 'file_server',
    targetId: server.id,
    metadata: { name: server.name, platform: server.platform, folders: server.folders.length, byLink },
    request,
  })
  if (byLink) await tellWhoMadeTheLink(server)
  await outageOver(server)
  return { token: minted.token, organizationName: administrator.organizationName ?? null }
}

export async function leave(server: FileServer, request: Request): Promise<void> {
  if (!(await signOff(server))) throw notConnected()
  const waiting = await openCallsOf(server, server.id)
  await Promise.all([serverTopic(server.id), ...waiting.map(callTopic)].map(wake))
  await tellOffice(server.organizationId)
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

async function tellWhatChanged(before: FileServer, after: FileServer, now: Date): Promise<void> {
  const shows = ({ version, folders, reportedUpdate }: FileServer) => JSON.stringify([version, folders, reportedUpdate])
  if (!isConnected(before, now) || shows(before) !== shows(after)) await tellOffice(after.organizationId)
  if (!isConnected(before, now)) await outageOver(after)
  await tellWhenReadThrough(before, after, now)
}

const wireCall = ({ id, tool, arguments: asked, deadlineAt }: FileServerCall): SyncResponse['calls'][number] => ({ id, name: tool, arguments: asked, deadlineAt: deadlineAt.toISOString() })

export async function sync(server: FileServer, report: SyncRequest, signal: AbortSignal, now = new Date()): Promise<SyncResponse> {
  const update = await offeredUpdate(report.version)
  const current = await recordSync(server, report, saidOrByHand(report.update, update), now)
  if (!current) throw notConnected()
  await tellWhatChanged(server, current, now)
  const lost = await settleLost(server, report.workingOn, now, lostCall)
  await forgetBlobs(server.organizationId, lost.leftFiles)
  await Promise.all(lost.failed.map((callId) => wake(callTopic(callId))))

  const nextCalls = async (): Promise<{ claimed: FileServerCall[]; abandoned: string[] } | 'ended' | null> => {
    const abandoned = await abandonedAmong(server, report.workingOn)
    const claimed = await claimCalls(server, report.free, new Date())
    if (claimed.length + abandoned.length > 0) return { claimed, abandoned }
    return (await stillConnected(current)) ? null : 'ended'
  }
  const next = await untilAnswered(serverTopic(server.id), nextCalls, { waitMs: report.waitSeconds * 1000, signal })
  if (next === 'ended') throw notConnected()
  const { claimed, abandoned } = next ?? { claimed: [], abandoned: [] }
  if (signal.aborted && claimed.length > 0) {
    await returnUndelivered(server, claimed.map(({ id }) => id))
    return { calls: [], abandoned, update }
  }
  return { calls: claimed.map(wireCall), abandoned, update }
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

/** A file on its way from the server is a staged upload of the person who asked: it counts against the quota, and is forgotten with it when nobody uses it. */
export async function acceptFile(server: FileServer, callId: string, request: Request): Promise<void> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== FILE_TYPE) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', `Send the file as ${FILE_TYPE}.`)
  const call = await runningCall(server, callId)
  if (call?.tool !== 'send') throw nobodyWaits()
  if (call.fileId) throw new ConflictError('This file came already.')
  const asked = toolInputSchemas.send.parse(call.arguments)
  const length = declaredContentLength(request)
  if (length === 0) return
  if (length > asked.max_bytes) {
    await noteRefused(server, callId, 'too_large')
    throw new PayloadTooLargeError(asked.max_bytes)
  }
  const fileId = randomUUID()
  const { organizationId } = server
  const forget = () => forgetBlobs(organizationId, [fileId])
  await recordUploadLink({ fileId, organizationId, userId: call.askedBy, size: length, expiresAt: new Date(Date.now() + UPLOAD_LINK_SECONDS * 1000) })
  const stored = await streamBodyTo(request, { expectedLength: length, maxBytes: length }, (body) =>
    stageFile(organizationId, fileId, uploadLinkHome(call.askedBy), { body, length, contentType: mimeTypeForFileName(asked.path) || FILE_TYPE })
  ).catch(async (error: unknown) => {
    await forget()
    if (error instanceof InsufficientStorageError) await noteRefused(server, callId, 'quota')
    throw error
  })
  await claimUploadLinkPut(organizationId, fileId)
  if (await attachFile(server, callId, { fileId, size: stored.fileSize, sha256: stored.contentHash.replace(/^sha256:/, '') })) return
  await forget()
  throw nobodyWaits()
}

export async function handOutFile(server: FileServer, callId: string): Promise<Response> {
  const call = await runningCall(server, callId)
  if (call?.tool !== 'save' || !call.fileId) throw nobodyWaits()
  const bytes = await answered(files.bytes(server.organizationId, call.fileId))
  return new Response(bytes.body, { headers: { 'Content-Type': FILE_TYPE, 'Content-Length': String(call.fileSize), 'Cache-Control': 'private, no-store' } })
}
