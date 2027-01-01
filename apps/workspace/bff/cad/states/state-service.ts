import 'server-only'
import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '@/lib/api/errors'
import { resolveMemberSession } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { PRODUCT_NAME } from '@/lib/brand'
import type { CadDevice, CadModel, CadState } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import { modelSharingOn } from '@/lib/organizations/model-sharing'
import { requireCadProject } from '../connection-service'
import { IFC_CONTENT_TYPE } from '../connector-service'
import { listLiveModels, stillConnected } from '../device-repository'
import { ifcFileName } from '../file-name'
import { tellPerson } from '../live'
import { documentOf, fileModelVersion } from './model-document'
import { cadPiece, cadStateFrame, type CadPiece, type CadStateFrame, type CadStateList } from './piece'
import { hashOf, stateHash } from './state-hash'
import { stateIfc } from './state-ifc'
import { claimState, dropState, findLinkedModel, findModel, insertPieces, landState, missingPieces, newestState, readPieces, setPaused, type ModelPlace } from './state-repository'
import type { CadStateAnswer, CadStateSent } from './state-wire'

const INFLATED_TOGETHER = 32
const zip = promisify(gzip)
const unzip = promisify(gunzip)

export const placeOf = (model: CadModel): ModelPlace => ({ organizationId: model.organizationId, projectId: model.projectId, modelId: model.id })

interface Sharing {
  session: AuthorizedSession
  model: CadModel
}

/** A machine has no session that would scope what is read and written here, so its person does. */
const forPerson = <Input extends unknown[], Answer>(work: (device: CadDevice, ...input: Input) => Promise<Answer>) =>
  (device: CadDevice, ...input: Input): Promise<Answer> =>
    withTenant({ organizationId: device.organizationId, userId: device.userId }, () => work(device, ...input))

/** Asked again at every request: a machine keeps sending long after the person lost the project or the office said no. */
async function requireSharing(device: CadDevice, projectKey: string): Promise<Sharing> {
  const owner = { organizationId: device.organizationId, userId: device.userId }
  const model = await findLinkedModel(owner, projectKey)
  if (!model) throw new NotFoundError('This model is not linked to a project.')
  if (!(await modelSharingOn(device.organizationId))) throw new ForbiddenError('The office does not share open models.', { reason: 'sharing-off' })
  if (model.pausedAt) throw new ConflictError('Sharing this model is paused.', { reason: 'sharing-paused' })
  const session = await resolveMemberSession({ ...owner, email: null })
  if (!session) throw new ForbiddenError('This person is no longer a member of the office.')
  await requireCadProject(session, model.projectId, 'project:documents:write')
  return { session, model }
}

/** Asked once more as the file is about to land: writing it took a while, and somebody may have ended the machine or the sharing meanwhile. */
async function requireStillWanted(device: CadDevice, place: ModelPlace): Promise<void> {
  if (!(await stillConnected(device))) throw new UnauthorizedError('This machine is not connected any more.')
  if ((await findModel(place))?.pausedAt !== null) throw new ConflictError('Sharing this model is paused.', { reason: 'sharing-paused' })
}

export const piecesWanted = forPerson(async (device: CadDevice, projectKey: string, hashes: readonly string[]): Promise<{ missing: string[] }> => {
  const { model } = await requireSharing(device, projectKey)
  return { missing: await missingPieces(placeOf(model), hashes, new Date()) }
})

function readAs<T>(schema: { parse(value: unknown): T }, text: string, what: string): T {
  try {
    return schema.parse(JSON.parse(text))
  } catch {
    throw new BadRequestError(`This is no ${what}.`)
  }
}

export const acceptPieces = forPerson(async (device: CadDevice, projectKey: string, texts: readonly string[]): Promise<{ kept: number }> => {
  const { model } = await requireSharing(device, projectKey)
  for (const text of texts) readAs(cadPiece, text, 'element')
  const pieces = new Map(await Promise.all(texts.map(async (text) => [hashOf(text), await zip(text)] as const)))
  await insertPieces(placeOf(model), [...pieces].map(([hash, content]) => ({ hash, content })), new Date())
  return { kept: pieces.size }
})

export async function loadPieces(place: ModelPlace, hashes: readonly string[]): Promise<Map<string, CadPiece>> {
  const stored = [...(await readPieces(place, [...new Set(hashes)]))]
  const read = new Map<string, CadPiece>()
  for (let from = 0; from < stored.length; from += INFLATED_TOGETHER) {
    const part = stored.slice(from, from + INFLATED_TOGETHER)
    const texts = await Promise.all(part.map(([, content]) => unzip(content)))
    texts.forEach((text, at) => read.set(part[at][0], JSON.parse(text.toString('utf8')) as CadPiece))
  }
  return read
}

export async function ifcOf(model: CadModel, state: { frame: CadStateFrame; elements: CadStateList }, at: Date, fileName: string): Promise<Uint8Array> {
  const pieces = await loadPieces(placeOf(model), Object.values(state.elements))
  const inOrder = Object.keys(state.elements).sort().map((guid) => {
    const piece = pieces.get(state.elements[guid])
    if (!piece) throw new Error('a piece of this state is gone')
    return piece
  })
  return stateIfc({ key: model.id, frame: state.frame, pieces: inOrder, at }, { name: fileName, by: PRODUCT_NAME })
}

async function wasSavedBeforeStateOpenElsewhere(device: CadDevice, model: CadModel, newest: CadState | null, fileAgeSeconds: number | null, now: Date): Promise<boolean> {
  if (!newest || fileAgeSeconds === null || now.getTime() - fileAgeSeconds * 1000 >= newest.createdAt.getTime()) return false
  const live = await listLiveModels(device, now)
  return live.some(({ linkedModelId, instance }) => linkedModelId === model.id && instance.stateHash === newest.contentHash)
}

export const acceptState = forPerson(async (device: CadDevice, sent: CadStateSent, request: Request): Promise<CadStateAnswer> => {
  const { session, model } = await requireSharing(device, sent.projectKey)
  const place = placeOf(model)
  const now = new Date()
  const frame = readAs(cadStateFrame, sent.frame, 'model')
  const missing = await missingPieces(place, Object.values(sent.elements), now)
  if (missing.length > 0) return { status: 'missing', missing }

  const document = await documentOf(model)
  if (model.documentId && !document) {
    await setPaused(place, session.userId, now)
    throw new ConflictError('The file of this model was deleted from the project.', { reason: 'sharing-paused' })
  }

  const { elements, occasion, message } = sent
  const contentHash = stateHash(sent.frame, elements)
  if (occasion === 'opened') {
    const newest = await newestState(place)
    if (document && newest?.versionId !== document.publishedVersionId) return { status: 'older', contentHash }
    if (newest?.contentHash !== contentHash && (await wasSavedBeforeStateOpenElsewhere(device, model, newest, sent.fileAgeSeconds, now))) return { status: 'older', contentHash }
  }
  const claimed = await claimState(place, session.userId, { contentHash, frame, elements, occasion, message }, now)
  if (typeof claimed === 'string') return { status: claimed, contentHash }
  try {
    const name = ifcFileName(model.name)
    const ifc = await ifcOf(model, claimed, now, name)
    await requireStillWanted(device, place)
    const file = new File([ifc as BlobPart], name, { type: IFC_CONTENT_TYPE })
    const filed = await fileModelVersion(session, model, document, { file, folderId: null, automatic: { changeNote: message } }, request)
    if (!filed.versionId) throw new Error('the state did not become a version')
    await landState(place, claimed.id, filed.versionId)
  } catch (error) {
    await dropState(place, claimed.id)
    throw error
  }
  await tellPerson({ organizationId: device.organizationId, userId: device.userId }, { kind: 'cad.model' })
  return { status: 'kept', contentHash }
})
