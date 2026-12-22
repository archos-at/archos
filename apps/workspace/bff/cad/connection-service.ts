import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FEATURE_FLAGS, isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess, type ProjectPermission } from '@/lib/authz/projects'
import { ForbiddenError } from '@/lib/api/errors'
import { bestEffort } from '@/lib/best-effort'
import { projectsHolding } from '@/lib/projects/service'
import { mergeUserPreferences } from '@/lib/user-preferences/service'
import { personOf } from './ask'
import { changeFact } from './change-facts'
import { findLatestCheck, latestReverts, listConversationChanges, listRecentChanges } from './change-repository'
import { removeDevice } from './connector-service'
import { CODE_LIFETIME_MS, cadTokens } from './credential'
import { insertCode, linkProject, listDevices, listLiveModels, unlinkProject, type LiveModel } from './device-repository'
import { installerAddress, listInstallers } from './installers'
import { tellPerson } from './live'
import { checkView, deviceView, listedChangeView, modelView, stateOf } from './views'
import { OFFER_ENDED_KEY, type CadCode, type CadConnectionView, type CadProjectView } from './wire'

export function requireCadConnector(session: AuthorizedSession): void {
  if (!isCadConnectorEnabled(session)) {
    throw new ForbiddenError('The CAD connection is not switched on for this organization.', { reason: 'feature-disabled', feature: FEATURE_FLAGS.cadConnector })
  }
}

export async function requireCadProject(session: AuthorizedSession, projectId: string, permission: ProjectPermission): Promise<void> {
  requireCadConnector(session)
  await requireProjectAccess(session, projectId, permission)
}

export async function getConnection(session: AuthorizedSession, now = new Date()): Promise<CadConnectionView> {
  requireCadConnector(session)
  const owner = personOf(session)
  const [devices, live] = await Promise.all([listDevices(owner), listLiveModels(owner, now)])
  const models = await withoutLostProjects(session, live)
  return { installers: listInstallers(), devices: devices.map((device) => deviceView(device, now)), models: models.map(modelView) }
}

export function getInstaller(session: AuthorizedSession, system: string | undefined): Response {
  requireCadConnector(session)
  return Response.redirect(installerAddress(system), 302)
}

/** A model whose project this person may no longer open is one they can link again, not a door that is shut. */
async function withoutLostProjects(session: AuthorizedSession, models: LiveModel[]): Promise<LiveModel[]> {
  const linked = models.flatMap(({ linkedProjectId: id, linkedProjectStatus: status }) => (id && status ? [{ id, status }] : []))
  if (linked.length === 0) return models
  const open = new Set((await projectsHolding(session, linked)).map(({ id }) => id))
  return models.map((model) =>
    model.linkedProjectId === null || open.has(model.linkedProjectId) ? model : { ...model, linkedProjectId: null, linkedProjectName: null, linkedProjectStatus: null }
  )
}

export async function createCode(session: AuthorizedSession, now = new Date()): Promise<CadCode> {
  requireCadConnector(session)
  const minted = cadTokens.mint()
  const expiresAt = new Date(now.getTime() + CODE_LIFETIME_MS)
  await insertCode(personOf(session), minted, expiresAt)
  return { code: minted.token, expiresAt: expiresAt.toISOString() }
}

/** Without the feature check: a person can always cut a machine off. Whoever was connected once knows the way and is not offered it again. */
export async function disconnectDevice(session: AuthorizedSession, deviceId: string): Promise<void> {
  await removeDevice(personOf(session), deviceId)
  await bestEffort('ending the offer to set the CAD program up', () => mergeUserPreferences(session, { [OFFER_ENDED_KEY]: new Date().toISOString() }))
}

async function projectView(session: AuthorizedSession, projectId: string): Promise<CadProjectView> {
  const owner = personOf(session)
  const [models, changes, check] = await Promise.all([
    listLiveModels(owner, new Date()),
    listRecentChanges(owner, projectId),
    findLatestCheck(owner, projectId),
  ])
  const reverts = await latestReverts(owner, changes.map((change) => change.id))
  return {
    models: models.filter((model) => model.linkedProjectId === projectId).map(modelView),
    unlinked: models.filter((model) => model.linkedProjectId === null).map(modelView),
    check: check ? checkView(check, models) : null,
    changes: changes.map((change) => listedChangeView(change, reverts.get(change.id))),
  }
}

export async function openModelsForTurn(session: AuthorizedSession, projectId: string): Promise<{ name: string; linked: boolean; selected: number }[]> {
  if (!isCadConnectorEnabled(session)) return []
  const models = await listLiveModels(personOf(session), new Date())
  return models
    .filter(({ linkedProjectId }) => linkedProjectId === projectId || linkedProjectId === null)
    .map(({ instance, linkedProjectId }) => ({
      name: instance.projectName,
      linked: linkedProjectId !== null,
      selected: instance.selection?.count ?? 0,
    }))
}

const CHANGES_PER_TURN = 8

/** What became of the changes prepared for this person in the conversation. */
export async function changesForTurn(session: AuthorizedSession, conversationId: string): Promise<{ changeId: string; fact: string }[]> {
  if (!isCadConnectorEnabled(session)) return []
  const owner = personOf(session)
  const changes = await listConversationChanges(owner, conversationId, CHANGES_PER_TURN)
  const reverts = await latestReverts(owner, changes.map((change) => change.id))
  return changes.map((change) => ({ changeId: change.id, fact: changeFact({ ...change, status: stateOf(change) }, reverts.get(change.id)) }))
}

export async function getProjectCad(session: AuthorizedSession, projectId: string): Promise<CadProjectView> {
  await requireCadProject(session, projectId, 'project:view')
  return projectView(session, projectId)
}

export async function linkModel(session: AuthorizedSession, projectId: string, projectKey: string): Promise<CadProjectView> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  await linkProject(owner, projectKey, projectId)
  await tellPerson(owner, { kind: 'cad.connection' })
  return projectView(session, projectId)
}

export async function unlinkModel(session: AuthorizedSession, projectId: string, projectKey: string): Promise<CadProjectView> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  await unlinkProject(owner, projectKey, projectId)
  await tellPerson(owner, { kind: 'cad.connection' })
  return projectView(session, projectId)
}
