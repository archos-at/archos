import 'server-only'
import { bestEffort, bestEffortInBackground } from '@/lib/best-effort'
import { ApiError, ConflictError, NotFoundError, ServiceUnavailableError, UnauthorizedError } from '@/lib/api/errors'
import { declaredContentLength, streamBodyTo } from '@/lib/api/bounded-body'
import { resolvePerson } from '@/lib/auth/person'
import { MAX_IFC_BYTES } from '@/lib/bim/service'
import type { CadCall, CadDevice } from '@/lib/db/schema/cad'
import { forgetBlobs } from '@/lib/files/blobs'
import { uploadLinkHome } from '@/lib/files/home'
import { untilAnswered } from '@/lib/realtime/until-answered'
import { selectorOf } from '@/lib/selector-token/token'
import { modelSharingOn } from '@/lib/organizations/model-sharing'
import { stageFile } from '@/lib/storage/admission'
import { attachFile, changesOfPurpose, claimNextCall, failForgottenCalls, findCall, finishCall, returnUndelivered } from './call-repository'
import { inputItReads, takesToldTo } from './connector-accepts'
import { noteCallFinished, noteConnected, noteSync } from './computer-journey'
import { sendsNewStates } from './copy-rule'
import { cadTokens } from './credential'
import { endDevice, endEarlierConnections, endedWithMembership } from './device-ending'
import { bindingsFor, exchangeCode, findDeviceBySelector, listDevices, ownerOfSelector, recordSync, stillConnected } from './device-repository'
import { deviceTopic, tellPerson, wakeCaller, wakeDevice, type CadOwner } from './live'
import { tellOfOutdatedComputer } from './outdated-notice'
import { updateStanding } from './release-offer'
import { recordUpdatesTold } from './update-outcomes'
import type { CadUpdateAnswer } from './update-wire'
import type { CadResult, CadSyncRequest, cadEnrollSchema } from './wire'
import type { output } from 'zod'

export const IFC_CONTENT_TYPE = 'application/x-step'
const DELIVERY_GRACE_MS = 5_000

const ownerOf = (device: CadDevice): CadOwner => ({ organizationId: device.organizationId, userId: device.userId })

async function deviceWith(token: string, credential: CadDevice['credential']): Promise<CadDevice | null> {
  const selector = selectorOf(token)
  const owner = selector ? await ownerOfSelector(selector) : null
  const device = owner && selector ? await findDeviceBySelector(owner, selector) : null
  const matches = cadTokens.matches(token, device?.credentialHash ?? null)
  return matches && device?.credential === credential ? device : null
}

const notConnected = () => new UnauthorizedError('This machine is not connected. Connect it again.')

export async function requireDevice(request: Request): Promise<CadDevice> {
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
  const device = token ? await deviceWith(token, 'token') : null
  if (!device || (await endedWithMembership(ownerOf(device)))) throw notConnected()
  return device
}

/** Archicad asks "connect with this person of this office?", so a code is not used up while either name is unknown. */
async function namesToAskWith({ organizationId, userId }: CadDevice): Promise<{ personName: string; organizationName: string }> {
  const person = await resolvePerson(organizationId, userId).catch(() => null)
  const personName = person?.name || person?.email
  if (!personName || !person?.organizationName) throw new ServiceUnavailableError('The person of this code cannot be named right now. Try again.')
  return { personName, organizationName: person.organizationName }
}

export async function enroll(input: output<typeof cadEnrollSchema>, now = new Date()) {
  const code = await deviceWith(input.code, 'code')
  const names = code && (await namesToAskWith(code))
  const minted = cadTokens.mint()
  const device =
    code &&
    (await exchangeCode(
      ownerOf(code),
      code,
      minted,
      { name: input.deviceName, platform: input.platform, model: input.deviceModel, connectorVersion: input.connectorVersion },
      now
    ))
  if (!device || !names) throw new UnauthorizedError('This code is used up or too old. Ask for a new one.')
  const before = (await bestEffort('reading the connections a machine had before', () => listDevices(ownerOf(device)))) ?? []
  await bestEffort('ending the earlier connections of a machine that signed in anew', () => endEarlierConnections(device, now))
  await bestEffort('recording that a computer connected', () => noteConnected(device, input.telemetry, before))
  await tellPerson(ownerOf(device), { kind: 'cad.connection' })
  return { token: minted.token, ...names }
}

export const leave = (device: CadDevice, request: Request): Promise<void> =>
  endDevice(ownerOf(device), device.id, { because: 'machine', actor: { userId: device.userId }, request })

async function announce(device: CadDevice, call: CadCall): Promise<void> {
  await wakeCaller(call.id)
  if (call.purpose?.use !== 'change' && call.purpose?.use !== 'zones') return
  for (const change of changesOfPurpose(call.purpose)) await tellPerson(ownerOf(device), { kind: 'cad.change', ...change })
}

/** `share`: the machine may send this model's state. Everything else about sending is asked again as it sends. */
export interface CadBinding {
  projectKey: string
  projectId: string
  projectName: string
  share: boolean
}

async function linkedModels(owner: CadOwner, projectKeys: readonly string[]): Promise<CadBinding[]> {
  const linked = await bindingsFor(owner, projectKeys)
  const officeOn = linked.some(({ shared, paused }) => shared && !paused) && (await modelSharingOn(owner.organizationId))
  return linked.map(({ shared, paused, ...binding }) => ({ ...binding, share: sendsNewStates({ saidYesInProgram: shared, officeOn, modelOn: !paused }) }))
}

export interface SyncAnswer {
  call: { id: string; instanceId: string; kind: string; input: unknown; deadlineAt: string } | null
  bindings: CadBinding[]
  /** Only to a connector that accepts it, and only with something to say. */
  update?: CadUpdateAnswer
  /** What this workspace reads that an earlier one refused; the connector sends it only once it is named. */
  takes?: readonly string[]
}

export async function sync(device: CadDevice, report: CadSyncRequest, signal: AbortSignal, now = new Date()): Promise<SyncAnswer> {
  const owner = ownerOf(device)
  const changes = await recordSync(device, report, now)
  await bestEffort('recording what a computer may tell and that it is back', () => noteSync(device, report, now))
  await recordUpdatesTold({ ...device, telemetry: report.telemetry }, report.updates ?? [], now)
  const updating = await updateStanding(device, report, now)
  if (changes.connection) {
    await tellPerson(owner, { kind: 'cad.connection' })
    await bestEffort('telling the office of a computer that runs an older version', () => tellOfOutdatedComputer(device, updating.runs, updating))
  }
  if (changes.selection) await tellPerson(owner, { kind: 'cad.selection' })
  if (changes.model) await tellPerson(owner, { kind: 'cad.model' })
  const answered = { bindings: await linkedModels(owner, report.instances.map((instance) => instance.projectKey)), ...(updating.answer ? { update: updating.answer } : {}), ...takesToldTo(report.accepts) }
  if (report.busy) return { call: null, ...answered }

  const lost = await failForgottenCalls(device, report.workingOn, new Date(now.getTime() - DELIVERY_GRACE_MS), now)
  for (const call of lost) {
    await announce(device, call)
    bestEffortInBackground('recording a call its computer forgot', () => noteCallFinished(device, call, 'lost'))
  }

  const nextCall = async () => (await claimNextCall(device, new Date())) ?? ((await stillConnected(device)) ? null : 'ended')
  const claimed = await untilAnswered(deviceTopic(device.id), nextCall, { waitMs: report.waitSeconds * 1000, signal })
  if (claimed === 'ended') throw notConnected()
  if (!claimed) return { call: null, ...answered }
  if (signal.aborted) {
    await returnUndelivered(device, claimed.id)
    return { call: null, ...answered }
  }
  const { id, instanceId, kind, input, deadlineAt } = claimed
  return { call: { id, instanceId, kind, input: inputItReads(kind, input, report.accepts), deadlineAt: deadlineAt.toISOString() }, ...answered }
}

export async function acceptResult(device: CadDevice, callId: string, result: CadResult): Promise<void> {
  const missingFile = async () => {
    const call = result.outcome === 'completed' ? await findCall(ownerOf(device), callId) : null
    return call?.kind === 'publish' && call.fileId === null
  }
  const settled: CadResult = (await missingFile())
    ? { outcome: 'failed', error: { code: 'internal', message: 'The exported model did not arrive.', changed: 'none' } }
    : result
  const call = await finishCall(device, callId, settled, new Date())
  if (!call) throw new NotFoundError('Nobody waits for this call any more.')
  if (call.purpose?.use === 'change') await wakeDevice(device.id)
  await announce(device, call)
  bestEffortInBackground('recording how a call ended', () => noteCallFinished(device, call, call.status === 'completed' ? 'completed' : 'failed'))
}

export async function acceptFile(device: CadDevice, callId: string, request: Request): Promise<void> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== IFC_CONTENT_TYPE) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', `Send the model as ${IFC_CONTENT_TYPE}.`)
  }
  const call = await findCall(ownerOf(device), callId)
  if (!call || call.deviceId !== device.id || call.kind !== 'publish' || call.status !== 'running') {
    throw new NotFoundError('Nobody waits for this file any more.')
  }
  if (call.fileId) throw new ConflictError('This call has its file already.')
  const length = declaredContentLength(request)
  const fileId = crypto.randomUUID()
  const stored = await streamBodyTo(request, { expectedLength: length, maxBytes: MAX_IFC_BYTES }, (body) =>
    stageFile(device.organizationId, fileId, uploadLinkHome(device.userId), { body, length, contentType: IFC_CONTENT_TYPE })
  ).catch(async (error: unknown) => {
    await forgetBlobs(device.organizationId, [fileId])
    throw error
  })
  if (await attachFile(device, callId, { fileId, fileBytes: stored.fileSize })) return
  await forgetBlobs(device.organizationId, [fileId])
  throw new NotFoundError('Nobody waits for this file any more.')
}
