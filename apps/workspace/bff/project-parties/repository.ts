import 'server-only'
import { and, asc, eq, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { isUniqueViolation } from '@/lib/db/errors'
import { withTenant } from '@/lib/db/tenant-context'
import {
  partyRoles,
  projectParties,
  projectPartyAddresses,
  type PartyRoleRow,
  type ProjectPartyAddressRow,
  type ProjectPartyRow,
} from '@/lib/db/schema/project-parties'
import { PARTY_ROLES_LIMIT, PROJECT_PARTIES_LIMIT, PROJECT_PARTY_ADDRESSES_LIMIT, type PartyAddressKind, type PartyRoleKey } from './party-vocabulary'

export interface PartyRows {
  parties: ProjectPartyRow[]
  rules: ProjectPartyAddressRow[]
  roles: PartyRoleRow[]
}

export type RoleColumns = { roleKey: PartyRoleKey; roleId: null } | { roleKey: null; roleId: string }

export async function loadPartyRows(organizationId: string, projectId: string): Promise<PartyRows> {
  const db = getDb()
  return withTenant({ organizationId }, async () => {
    const [parties, rules, roles] = await Promise.all([
      db
        .select()
        .from(projectParties)
        .where(and(eq(projectParties.organizationId, organizationId), eq(projectParties.projectId, projectId)))
        .orderBy(asc(projectParties.name), asc(projectParties.id))
        .limit(PROJECT_PARTIES_LIMIT),
      db
        .select()
        .from(projectPartyAddresses)
        .where(and(eq(projectPartyAddresses.organizationId, organizationId), eq(projectPartyAddresses.projectId, projectId)))
        .orderBy(asc(projectPartyAddresses.createdAt), asc(projectPartyAddresses.id))
        .limit(PROJECT_PARTY_ADDRESSES_LIMIT),
      db
        .select()
        .from(partyRoles)
        .where(eq(partyRoles.organizationId, organizationId))
        .orderBy(
          sql`EXISTS (SELECT 1 FROM ${projectParties} WHERE ${projectParties.organizationId} = ${organizationId} AND ${projectParties.projectId} = ${projectId} AND ${projectParties.roleId} = ${partyRoles.id}) DESC`,
          asc(partyRoles.label),
        )
        .limit(PARTY_ROLES_LIMIT),
    ])
    return { parties, rules, roles }
  })
}

export async function findPartyRole(organizationId: string, roleId: string): Promise<PartyRoleRow | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .select()
      .from(partyRoles)
      .where(and(eq(partyRoles.organizationId, organizationId), eq(partyRoles.id, roleId)))
      .limit(1),
  )
  return row ?? null
}

export type NewPartyRole = RoleColumns | { roleLabel: string }

type Refusal = 'name-taken' | 'address-taken' | 'missing'

class Refused extends Error {
  constructor(readonly reason: Refusal) {
    super(reason)
  }
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0]

async function allOrNothing<T, R extends Refusal>(organizationId: string, write: (tx: Tx, refuse: (reason: R) => never) => Promise<T>): Promise<T | R> {
  const refuse = (reason: R): never => {
    throw new Refused(reason)
  }
  try {
    return await withTenant({ organizationId }, () => getDb().transaction((tx) => write(tx, refuse)))
  } catch (error) {
    if (error instanceof Refused) return error.reason as R
    throw error
  }
}

async function roleColumnsIn(tx: Tx, organizationId: string, userId: string, role: NewPartyRole): Promise<RoleColumns> {
  if (!('roleLabel' in role)) return role
  const label = role.roleLabel
  await tx.insert(partyRoles).values({ organizationId, label, createdBy: userId }).onConflictDoNothing()
  const [found] = await tx
    .select({ id: partyRoles.id })
    .from(partyRoles)
    .where(and(eq(partyRoles.organizationId, organizationId), sql`lower(${partyRoles.label}) = lower(${label})`))
    .limit(1)
  return { roleKey: null, roleId: (found as { id: string }).id }
}

export interface NewParty {
  name: string
  role: NewPartyRole
}

async function insertPartyIn(tx: Tx, organizationId: string, projectId: string, userId: string, party: NewParty): Promise<ProjectPartyRow | null> {
  const role = await roleColumnsIn(tx, organizationId, userId, party.role)
  const [created] = await tx
    .insert(projectParties)
    .values({ organizationId, projectId, createdBy: userId, name: party.name, ...role })
    .onConflictDoNothing()
    .returning()
  return created ?? null
}

export async function insertParty(organizationId: string, projectId: string, userId: string, party: NewParty): Promise<ProjectPartyRow | 'name-taken'> {
  return allOrNothing(organizationId, async (tx, refuse: (reason: 'name-taken') => never) => {
    return (await insertPartyIn(tx, organizationId, projectId, userId, party)) ?? refuse('name-taken')
  })
}

export type PartyWithAddress = { party: ProjectPartyRow; rule: ProjectPartyAddressRow } | 'name-taken' | 'address-taken'

export async function insertPartyWithAddress(
  organizationId: string,
  projectId: string,
  userId: string,
  party: NewParty,
  rule: { kind: PartyAddressKind; value: string },
): Promise<PartyWithAddress> {
  return allOrNothing(organizationId, async (tx, refuse: (reason: 'name-taken' | 'address-taken') => never) => {
    const created = (await insertPartyIn(tx, organizationId, projectId, userId, party)) ?? refuse('name-taken')
    const [added] = await tx
      .insert(projectPartyAddresses)
      .values({ organizationId, projectId, createdBy: userId, partyId: created.id, ...rule })
      .onConflictDoNothing()
      .returning()
    return { party: created, rule: added ?? refuse('address-taken') }
  })
}

export async function updateParty(
  organizationId: string,
  projectId: string,
  userId: string,
  partyId: string,
  change: Partial<NewParty>,
): Promise<ProjectPartyRow | 'missing' | 'name-taken'> {
  try {
    return await allOrNothing(organizationId, async (tx, refuse: (reason: 'missing') => never) => {
      const role = change.role ? await roleColumnsIn(tx, organizationId, userId, change.role) : {}
      const [row] = await tx
        .update(projectParties)
        .set({ ...(change.name ? { name: change.name } : {}), ...role, updatedAt: new Date() })
        .where(
          and(
            eq(projectParties.organizationId, organizationId),
            eq(projectParties.projectId, projectId),
            eq(projectParties.id, partyId),
          ),
        )
        .returning()
      return row ?? refuse('missing')
    })
  } catch (error) {
    if (isUniqueViolation(error)) return 'name-taken'
    throw error
  }
}

export async function deleteParty(organizationId: string, projectId: string, partyId: string): Promise<boolean> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .delete(projectParties)
      .where(
        and(
          eq(projectParties.organizationId, organizationId),
          eq(projectParties.projectId, projectId),
          eq(projectParties.id, partyId),
        ),
      )
      .returning({ id: projectParties.id }),
  )
  return rows.length > 0
}

export async function insertPartyAddress(
  organizationId: string,
  projectId: string,
  userId: string,
  values: { partyId: string; kind: PartyAddressKind; value: string },
): Promise<ProjectPartyAddressRow | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .insert(projectPartyAddresses)
      .values({ organizationId, projectId, createdBy: userId, ...values })
      .onConflictDoNothing()
      .returning(),
  )
  return row ?? null
}

export async function deletePartyAddress(organizationId: string, projectId: string, ruleId: string): Promise<ProjectPartyAddressRow | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .delete(projectPartyAddresses)
      .where(
        and(
          eq(projectPartyAddresses.organizationId, organizationId),
          eq(projectPartyAddresses.projectId, projectId),
          eq(projectPartyAddresses.id, ruleId),
        ),
      )
      .returning(),
  )
  return row ?? null
}
