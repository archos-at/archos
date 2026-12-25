import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FEATURE_FLAGS, isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess, type ProjectPermission } from '@/lib/authz/projects'
import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { bestEffort, bestEffortInBackground } from '@/lib/best-effort'
import { modelSharingOn } from '@/lib/organizations/model-sharing'
import { projectsHolding } from '@/lib/projects/service'
import { mergeUserPreferences } from '@/lib/user-preferences/service'
import { ask, personOf } from './ask'
import { changeFact } from './change-facts'
import { findLatestCheck, latestReverts, listConversationChanges, listRecentChanges } from './change-repository'
import { titleOf } from './change-title'
import { endDevice } from './device-ending'
import { CODE_LIFETIME_MS, cadTokens } from './credential'
import type { CadCode } from './link-wire'
import { insertCode, listDevices, listLiveModels, unlinkProject, type LiveModel } from './device-repository'
import { installerAddress, listInstallers } from './installers'
import { officeReports } from './office-reports'
import { captureCadStep, noteCadStep } from './journey'
import { tellPerson, type CadOwner } from './live'
import { linkToModel, type LinkChoice } from './states/model-link'
import { checkView, deviceView, listedChangeView, modelView, stateOf, staysOf } from './views'
import { OFFER_ENDED_KEY } from './setup-wire'
import { cadOverviewSchema, type CadConnectionView, type CadModelNames, type CadProjectView } from './wire'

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
  const [devices, live, sharesModels, reports, installers] = await Promise.all([
    listDevices(owner),
    listLiveModels(owner, now),
    modelSharingOn(session.organizationId),
    officeReports(session.organizationId),
    listInstallers(),
  ])
  const models = await withoutLostProjects(session, live)
  return { sharesModels, officeReports: reports, installers, devices: devices.map((device) => deviceView(device, now)), models: models.map(modelView) }
}

export async function getInstaller(session: AuthorizedSession, system: string | undefined): Promise<Response> {
  requireCadConnector(session)
  const address = await installerAddress(system)
  const offered = (await listInstallers()).find((one) => one.address === address)
  if (offered) captureCadStep({ owner: personOf(session), computer: null }, 'cad_installer_downloaded', { system: offered.system, version: offered.version, signed: offered.signed })
  return Response.redirect(address, 302)
}

/** A model whose project this person may no longer open is one they can link again, not a door that is shut. */
async function withoutLostProjects(session: AuthorizedSession, models: LiveModel[]): Promise<LiveModel[]> {
  const linked = models.flatMap(({ linkedProjectId: id, linkedProjectStatus: status }) => (id && status ? [{ id, status }] : []))
  if (linked.length === 0) return models
  const open = new Set((await projectsHolding(session, linked)).map(({ id }) => id))
  return models.map((model) =>
    model.linkedProjectId === null || open.has(model.linkedProjectId) ? model : { ...model, linkedProjectId: null, linkedProjectName: null, linkedProjectStatus: null, linkedModelId: null, shares: null }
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
export async function disconnectDevice(session: AuthorizedSession, deviceId: string, request?: Request): Promise<void> {
  await endDevice(personOf(session), deviceId, { because: 'person', actor: { userId: session.userId, email: session.email }, request })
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

export interface OpenModel {
  name: string
  linked: boolean
  selected: number
  overview: CadModelNames | null
}

const OVERVIEW_MS = 6_000

/** A busy program costs the turn its overview and a short wait, never the turn. */
async function overviewOf(owner: CadOwner, model: LiveModel): Promise<CadModelNames | null> {
  try {
    const found = await ask(owner, model, { kind: 'overview', input: {}, timeoutMs: OVERVIEW_MS }, AbortSignal.timeout(OVERVIEW_MS))
    return cadOverviewSchema.safeParse(found).data ?? null
  } catch (error) {
    console.warn('[CAD] The open model gave no overview for the turn:', error instanceof Error ? error.message : error)
    return null
  }
}

export async function openModelsForTurn(session: AuthorizedSession, projectId: string): Promise<OpenModel[]> {
  if (!isCadConnectorEnabled(session)) return []
  const owner = personOf(session)
  const models = (await listLiveModels(owner, new Date())).filter(({ linkedProjectId }) => linkedProjectId === projectId || linkedProjectId === null)
  const linked = models.filter(({ linkedProjectId }) => linkedProjectId !== null)
  return Promise.all(
    models.map(async (model) => ({
      name: model.instance.projectName,
      linked: model.linkedProjectId !== null,
      selected: model.instance.selection?.count ?? 0,
      overview: linked.length === 1 && linked[0] === model ? await overviewOf(owner, model) : null,
    }))
  )
}

const CHANGES_PER_TURN = 8

export async function changesForTurn(session: AuthorizedSession, conversationId: string): Promise<{ changeId: string; fact: string }[]> {
  if (!isCadConnectorEnabled(session)) return []
  const owner = personOf(session)
  const changes = await listConversationChanges(owner, conversationId, CHANGES_PER_TURN)
  const reverts = await latestReverts(owner, changes.map((change) => change.id))
  return changes.map((change) => {
    const revert = reverts.get(change.id)
    return { changeId: change.id, fact: changeFact({ ...change, title: titleOf(change), status: stateOf(change), stays: staysOf(change, revert) }, revert) }
  })
}

export async function getProjectCad(session: AuthorizedSession, projectId: string): Promise<CadProjectView> {
  await requireCadProject(session, projectId, 'project:view')
  return projectView(session, projectId)
}

export async function linkModel(session: AuthorizedSession, projectId: string, projectKey: string, choice: LinkChoice = {}): Promise<CadProjectView> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  const open = (await listLiveModels(owner, new Date())).find(({ instance }) => instance.projectKey === projectKey)
  if (!open) throw new NotFoundError('This model is not open any more.')
  await linkToModel(owner, open.instance, projectId, choice)
  await tellPerson(owner, { kind: 'cad.connection' })
  const at = { deviceId: open.instance.deviceId, instanceId: open.instance.id }
  bestEffortInBackground('recording a linked model', async () => {
    await noteCadStep(owner, at, 'cad_project_linked', { project_kind: open.instance.projectKind, same_model: choice.sameModelAs !== undefined })
    if (choice.shares !== undefined) await noteCadStep(owner, at, 'cad_copy_answered', { shares: choice.shares })
  })
  return projectView(session, projectId)
}

export async function unlinkModel(session: AuthorizedSession, projectId: string, projectKey: string): Promise<CadProjectView> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  await unlinkProject(owner, projectKey, projectId)
  await tellPerson(owner, { kind: 'cad.connection' })
  return projectView(session, projectId)
}
