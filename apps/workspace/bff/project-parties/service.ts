import 'server-only'
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordAuditEvent } from '@/lib/audit/service'
import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { ProjectPartyAddressRow, ProjectPartyRow } from '@/lib/db/schema/project-parties'
import { roleOf } from './party-book'
import { PARTY_ROLE_KEYS } from './party-vocabulary'
import type {
  PartyAddressCreateBody,
  PartyAddressResultView,
  PartyAddressView,
  PartyRoleInput,
  ProjectPartiesView,
  ProjectPartyCreateBody,
  ProjectPartyUpdateBody,
  ProjectPartyView,
} from './project-parties-wire'
import {
  deleteParty,
  deletePartyAddress,
  findPartyRole,
  insertParty,
  insertPartyAddress,
  insertPartyRole,
  loadPartyRows,
  updateParty,
  type PartyRows,
  type RoleColumns,
} from './repository'
import { normalizedAddress, ruleDomainOf } from './resolve'

export const PARTY_WRITE_PERMISSIONS = DOCUMENT_WRITE_PERMISSIONS

const addressView = (rule: ProjectPartyAddressRow): PartyAddressView => ({ id: rule.id, kind: rule.kind, value: rule.value })

function partyView(party: ProjectPartyRow, rows: PartyRows): ProjectPartyView {
  return {
    id: party.id,
    name: party.name,
    role: roleOf(party, rows.roles),
    addresses: rows.rules.filter((rule) => rule.partyId === party.id).map(addressView),
  }
}

async function mayWrite(session: AuthorizedSession, projectId: string): Promise<boolean> {
  return requireProjectAccess(session, projectId, PARTY_WRITE_PERMISSIONS).then(
    () => true,
    () => false,
  )
}

export async function getProjectParties(session: AuthorizedSession, projectId: string): Promise<ProjectPartiesView> {
  await requireProjectAccess(session, projectId, 'project:view')
  const [rows, canEdit] = await Promise.all([loadPartyRows(session.organizationId, projectId), mayWrite(session, projectId)])
  return {
    parties: rows.parties.map((party) => partyView(party, rows)),
    roles: [...PARTY_ROLE_KEYS.map((key) => ({ key })), ...rows.roles.map((role) => ({ id: role.id, label: role.label }))],
    canEdit,
  }
}

async function roleColumns(session: AuthorizedSession, input: PartyRoleInput): Promise<RoleColumns> {
  if ('key' in input) return { roleKey: input.key, roleId: null }
  if ('id' in input) {
    if (!(await findPartyRole(session.organizationId, input.id))) {
      throw new BadRequestError('Unknown role', { reason: 'unknown-role' })
    }
    return { roleKey: null, roleId: input.id }
  }
  const role = await insertPartyRole(session.organizationId, session.userId, input.label)
  return { roleKey: null, roleId: role.id }
}

type PartyAuditAction =
  | 'project.party.added'
  | 'project.party.changed'
  | 'project.party.deleted'
  | 'project.party.address_added'
  | 'project.party.address_deleted'

async function audit(
  session: AuthorizedSession,
  projectId: string,
  action: PartyAuditAction,
  metadata: Record<string, string>,
  request?: Request,
): Promise<void> {
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action,
    targetType: 'project',
    targetId: projectId,
    metadata,
    request,
  })
}

const addressTaken = () => new ConflictError('This sender already belongs to a party', { reason: 'address-taken' })
const nameTaken = () => new ConflictError('A party of this name exists in the project', { reason: 'party-name-taken' })

async function createParty(session: AuthorizedSession, projectId: string, body: ProjectPartyCreateBody, request?: Request): Promise<ProjectPartyRow> {
  const row = await insertParty(session.organizationId, projectId, session.userId, { name: body.name, ...(await roleColumns(session, body.role)) })
  if (!row) throw nameTaken()
  await audit(session, projectId, 'project.party.added', { partyId: row.id }, request)
  return row
}

async function viewOf(session: AuthorizedSession, projectId: string, partyId: string): Promise<ProjectPartyView> {
  const rows = await loadPartyRows(session.organizationId, projectId)
  const party = rows.parties.find((candidate) => candidate.id === partyId)
  if (!party) throw new NotFoundError('Party not found')
  return partyView(party, rows)
}

export async function addProjectParty(
  session: AuthorizedSession,
  projectId: string,
  body: ProjectPartyCreateBody,
  request?: Request,
): Promise<ProjectPartyView> {
  await requireProjectAccess(session, projectId, PARTY_WRITE_PERMISSIONS)
  const row = await createParty(session, projectId, body, request)
  return viewOf(session, projectId, row.id)
}

export async function changeProjectParty(
  session: AuthorizedSession,
  projectId: string,
  partyId: string,
  body: ProjectPartyUpdateBody,
  request?: Request,
): Promise<ProjectPartyView> {
  await requireProjectAccess(session, projectId, PARTY_WRITE_PERMISSIONS)
  const role = body.role ? await roleColumns(session, body.role) : {}
  const row = await updateParty(session.organizationId, projectId, partyId, { ...(body.name ? { name: body.name } : {}), ...role })
  if (row === 'name-taken') throw nameTaken()
  if (!row) throw new NotFoundError('Party not found')
  await audit(session, projectId, 'project.party.changed', { partyId }, request)
  return viewOf(session, projectId, partyId)
}

export async function removeProjectParty(session: AuthorizedSession, projectId: string, partyId: string, request?: Request): Promise<void> {
  await requireProjectAccess(session, projectId, PARTY_WRITE_PERMISSIONS)
  if (!(await deleteParty(session.organizationId, projectId, partyId))) throw new NotFoundError('Party not found')
  await audit(session, projectId, 'project.party.deleted', { partyId }, request)
}

export async function addPartyAddress(
  session: AuthorizedSession,
  projectId: string,
  body: PartyAddressCreateBody,
  request?: Request,
): Promise<PartyAddressResultView> {
  await requireProjectAccess(session, projectId, PARTY_WRITE_PERMISSIONS)
  const address = normalizedAddress(body.address)
  if (!address) throw new BadRequestError('Not a mail address', { reason: 'not-an-address' })
  const value = body.scope === 'domain' ? ruleDomainOf(address) : address
  if (!value) throw new BadRequestError('A public mail domain names no party', { reason: 'public-mail-domain' })
  const rows = await loadPartyRows(session.organizationId, projectId)
  if (rows.rules.some((rule) => rule.kind === body.scope && rule.value === value)) throw addressTaken()
  const chosen = body.party
  if ('id' in chosen && !rows.parties.some((party) => party.id === chosen.id)) throw new NotFoundError('Party not found')
  const partyId = 'id' in chosen ? chosen.id : (await createParty(session, projectId, chosen, request)).id
  const rule = await insertPartyAddress(session.organizationId, projectId, session.userId, { partyId, kind: body.scope, value })
  if (!rule) throw addressTaken()
  await audit(session, projectId, 'project.party.address_added', { partyId, ruleId: rule.id, kind: rule.kind }, request)
  return { party: await viewOf(session, projectId, partyId), rule: addressView(rule) }
}

export async function removePartyAddress(session: AuthorizedSession, projectId: string, ruleId: string, request?: Request): Promise<void> {
  await requireProjectAccess(session, projectId, PARTY_WRITE_PERMISSIONS)
  const rule = await deletePartyAddress(session.organizationId, projectId, ruleId)
  if (!rule) throw new NotFoundError('Address rule not found')
  await audit(session, projectId, 'project.party.address_deleted', { partyId: rule.partyId, ruleId }, request)
}
