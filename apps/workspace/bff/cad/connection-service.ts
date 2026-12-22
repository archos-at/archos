import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FEATURE_FLAGS, isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess, type ProjectPermission } from '@/lib/authz/projects'
import { ForbiddenError } from '@/lib/api/errors'
import { personOf } from './ask'
import { findLatestCheck, listRecentChanges } from './change-repository'
import { removeDevice } from './connector-service'
import { CODE_LIFETIME_MS, cadTokens } from './credential'
import { insertCode, linkProject, listDevices, listLiveModels, unlinkProject } from './device-repository'
import { installerAddress, listInstallers } from './installers'
import { tellPerson } from './live'
import { changeView, checkView, deviceView, modelView } from './views'
import type { CadCode, CadConnectionView, CadProjectView } from './wire'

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
  const [devices, models] = await Promise.all([listDevices(owner), listLiveModels(owner, now)])
  return { installers: listInstallers(), devices: devices.map((device) => deviceView(device, now)), models: models.map(modelView) }
}

export function getInstaller(session: AuthorizedSession, system: string | undefined): Response {
  requireCadConnector(session)
  return Response.redirect(installerAddress(system), 302)
}

export async function createCode(session: AuthorizedSession, now = new Date()): Promise<CadCode> {
  requireCadConnector(session)
  const minted = cadTokens.mint()
  const expiresAt = new Date(now.getTime() + CODE_LIFETIME_MS)
  await insertCode(personOf(session), minted, expiresAt)
  return { code: minted.token, expiresAt: expiresAt.toISOString() }
}

/** Without the feature check: a person can always cut a machine off. */
export const disconnectDevice = (session: AuthorizedSession, deviceId: string): Promise<void> => removeDevice(personOf(session), deviceId)

async function projectView(session: AuthorizedSession, projectId: string): Promise<CadProjectView> {
  const owner = personOf(session)
  const [models, changes, check] = await Promise.all([
    listLiveModels(owner, new Date()),
    listRecentChanges(owner, projectId),
    findLatestCheck(owner, projectId),
  ])
  return {
    models: models.filter((model) => model.linkedProjectId === projectId).map(modelView),
    unlinked: models.filter((model) => model.linkedProjectId === null).map(modelView),
    check: check ? checkView(check, models) : null,
    changes: changes.map(changeView),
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
