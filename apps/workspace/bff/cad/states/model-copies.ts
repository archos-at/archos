import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { assertNoActiveHold } from '@/lib/compliance/holds'
import { getAccessibleDocument } from '@/lib/documents/access'
import { documentDisplayName } from '@/lib/documents/display-name'
import { deleteDocument } from '@/lib/documents/document-edits'
import { modelSharingOn } from '@/lib/organizations/model-sharing'
import { listProjectsInOrg } from '@/lib/projects/repository'
import { projectsHolding } from '@/lib/projects/service'
import { resolvePeople } from '@/lib/sharing/directory'
import { requireCadConnector, requireCadProject } from '../connection-service'
import type { OfficeModelView } from '../office-wire'
import { documentOf, nameInProject } from './model-document'
import { findModel, forgetStates, listModels, setPaused } from './state-repository'
import { maySee } from './state-views'
import { sharingOf } from './state-wire'

export interface OfficeModels {
  models: OfficeModelView[]
  hidden: number
}

/** Which models of the office leave copies in a project. What lies in a project the reader may not open is only counted. */
export async function listOfficeModels(session: AuthorizedSession): Promise<OfficeModels> {
  requireCadConnector(session)
  const projects = await listProjectsInOrg(session.organizationId)
  const [all, open, on] = await Promise.all([
    listModels(session.organizationId, projects.map(({ id }) => id)),
    projectsHolding(session, projects),
    modelSharingOn(session.organizationId),
  ])
  const writable = new Set((await projectsHolding(session, open, ['project:documents:write'])).map(({ id }) => id))
  const names = new Map(open.map(({ id, name }) => [id, name]))
  const inOpen = all.filter(({ model }) => names.has(model.projectId))
  const seen = await Promise.all(inOpen.map(({ model }) => maySee(session, model)))
  const shown = inOpen.filter((_, at) => seen[at])
  const [people, documents] = await Promise.all([
    resolvePeople(session.organizationId, shown.flatMap(({ newest }) => newest?.createdBy ?? [])),
    Promise.all(shown.map(({ model }) => documentOf(model))),
  ])
  const models = shown.map(({ model, newest, copies }, at) => {
    const document = documents[at]
    return {
      id: model.id,
      name: nameInProject(model, document),
      project: { id: model.projectId, name: names.get(model.projectId) as string },
      firstCopyAt: document?.createdAt.toISOString() ?? null,
      sharing: sharingOf(on, model.pausedAt),
      document: document && { id: document.id, name: documentDisplayName(document) },
      newest: newest && document ? { at: newest.createdAt.toISOString(), by: people.get(newest.createdBy)?.name ?? null } : null,
      copies: document ? copies : 0,
      mayDelete: writable.has(model.projectId),
    }
  })
  return { models, hidden: all.length - shown.length }
}

/** Stops first, so that nothing comes in behind it. The file goes with every version of it, then what the versions were made from. */
export async function deleteModelCopies(session: AuthorizedSession, projectId: string, modelId: string, request?: Request): Promise<void> {
  await requireCadProject(session, projectId, 'project:documents:write')
  const place = { organizationId: session.organizationId, projectId, modelId }
  const model = await findModel(place)
  if (!model || !(await maySee(session, model))) throw new NotFoundError('This project has no such model.')
  const document = await documentOf(model)
  if (document) {
    await getAccessibleDocument(session, document.id, 'write')
    await assertNoActiveHold(session.organizationId, 'document', document.id)
  }
  await setPaused(place, session.userId, new Date())
  if (document) await deleteDocument(session, document.id, request)
  const copies = await forgetStates(place)
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'cad.model.copies_deleted',
    targetType: 'cad_model',
    targetId: modelId,
    metadata: { projectId, ...(document && { documentId: document.id }), copies },
    request,
  })
}
