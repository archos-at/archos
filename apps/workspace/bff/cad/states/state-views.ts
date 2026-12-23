import 'server-only'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { BimComparison } from '@/lib/bim/compare'
import type { CadModel } from '@/lib/db/schema/cad'
import { getAccessibleDocument } from '@/lib/documents/access'
import { internalRead } from '@/lib/documents/document-reader'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { modelSharingOn } from '@/lib/organizations/model-sharing'
import { resolvePeople } from '@/lib/sharing/directory'
import { personOf } from '../ask'
import { requireCadProject } from '../connection-service'
import { listLiveModels } from '../device-repository'
import { documentOf, nameInProject } from './model-document'
import { compareStates } from './state-compare'
import { findModel, findModelOfDocument, findStates, forgetStates, listModels, listStates, newestState, setPaused } from './state-repository'
import { placeOf } from './state-service'
import { sharingOf, type CadSharedModelView, type CadStateView } from './state-wire'

const STATES_LISTED = 100

/** A model is seen by whoever may open its file; one without a file yet, by the project. */
export async function maySee(session: AuthorizedSession, model: CadModel): Promise<boolean> {
  if (!(await documentOf(model))) return true
  return getAccessibleDocument(session, model.documentId as string).then(
    () => true,
    (error: unknown) => {
      if (error instanceof NotFoundError || error instanceof ForbiddenError) return false
      throw error
    }
  )
}

export async function listSharedModels(session: AuthorizedSession, projectId: string): Promise<CadSharedModelView[]> {
  await requireCadProject(session, projectId, 'project:view')
  const [all, on, live] = await Promise.all([
    listModels(session.organizationId, [projectId]),
    modelSharingOn(session.organizationId),
    listLiveModels(personOf(session), new Date()),
  ])
  const seen = await Promise.all(all.map(({ model }) => maySee(session, model)))
  const models = all.filter((_, at) => seen[at])
  const [people, files] = await Promise.all([
    resolvePeople(session.organizationId, models.flatMap(({ model, newest }) => [newest?.createdBy ?? [], model.pausedBy ?? []].flat())),
    Promise.all(models.map(({ model }) => documentOf(model))),
  ])
  return models.map(({ model, newest }, at) => {
    const open = live.find((one) => one.linkedModelId === model.id)?.instance
    return {
      id: model.id,
      name: nameInProject(model, files[at]),
      documentId: model.documentId,
      sharing: sharingOf(on, model.pausedAt),
      newest: newest && { at: newest.createdAt.toISOString(), by: people.get(newest.createdBy)?.name ?? null, message: newest.message },
      switchedOff: model.pausedAt && { at: model.pausedAt.toISOString(), by: people.get(model.pausedBy ?? '')?.name ?? null },
      current: open?.stateHash && newest ? open.stateHash === newest.contentHash : null,
      fileShowsNewest: newest !== null && files[at]?.publishedVersionId === newest.versionId,
    }
  })
}

export async function listModelStates(session: AuthorizedSession, projectId: string, modelId: string): Promise<CadStateView[]> {
  await requireCadProject(session, projectId, 'project:view')
  const model = await findModel({ organizationId: session.organizationId, projectId, modelId })
  if (!model || !(await maySee(session, model))) throw new NotFoundError('This project has no such model.')
  const states = await listStates({ organizationId: session.organizationId, projectId, modelId }, STATES_LISTED)
  const people = await resolvePeople(session.organizationId, states.map((state) => state.createdBy))
  return states.map((state) => ({
    id: state.id,
    versionId: state.versionId,
    at: state.createdAt.toISOString(),
    by: people.get(state.createdBy)?.name ?? null,
    occasion: state.occasion,
    message: state.message,
  }))
}

export async function pauseSharing(session: AuthorizedSession, projectId: string, modelId: string, paused: boolean): Promise<CadSharedModelView[]> {
  await requireCadProject(session, projectId, 'project:documents:write')
  const place = { organizationId: session.organizationId, projectId, modelId }
  const model = await findModel(place)
  if (!model) throw new NotFoundError('This project has no such model.')
  if (!paused && model.documentId && !(await documentOf(model))) await forgetStates(place)
  await setPaused(place, paused ? session.userId : null, new Date())
  return listSharedModels(session, projectId)
}

/** The caller has been let into the document already; the state must belong to that same document's model. */
export async function compareWithState(session: AuthorizedSession, documentId: string, baseStateId: string): Promise<BimComparison> {
  const model = await findModelOfDocument(session.organizationId, documentId)
  if (!model) throw new NotFoundError('This model has no earlier states.')
  await requireProjectAccess(session, model.projectId, 'project:view')
  const place = placeOf(model)
  const [[base], newest] = await Promise.all([findStates(place, [baseStateId]), newestState(place)])
  if (!base || base.modelId !== model.id) throw new NotFoundError('This model has no such state.')
  const document = await findDocumentInOrg(documentId, session.organizationId, internalRead('identity'))
  if (!newest || newest.versionId !== document?.publishedVersionId) {
    throw new ConflictError('The newest version was exported by hand and holds no states to compare.', { reason: 'filed-by-hand' })
  }
  return compareStates(model, base, newest)
}
