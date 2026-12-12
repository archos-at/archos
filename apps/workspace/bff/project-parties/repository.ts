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
import { PROJECT_PARTIES_LIMIT, PROJECT_PARTY_ADDRESSES_LIMIT, type PartyAddressKind, type PartyRoleKey } from './party-vocabulary'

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
        .orderBy(asc(partyRoles.label))
        .limit(PROJECT_PARTIES_LIMIT),
    ])
    return { parties, rules, roles }
  })
}

export async function findPartyRoleByLabel(organizationId: string, label: string): Promise<PartyRoleRow | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .select()
      .from(partyRoles)
      .where(and(eq(partyRoles.organizationId, organizationId), sql`lower(${partyRoles.label}) = lower(${label})`))
      .limit(1),
  )
  return row ?? null
}

export async function insertPartyRole(organizationId: string, userId: string, label: string): Promise<PartyRoleRow> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .insert(partyRoles)
      .values({ organizationId, label, createdBy: userId })
      .onConflictDoNothing()
      .returning(),
  )
  return row ?? ((await findPartyRoleByLabel(organizationId, label)) as PartyRoleRow)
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

export async function insertParty(
  organizationId: string,
  projectId: string,
  userId: string,
  values: { name: string } & RoleColumns,
): Promise<ProjectPartyRow | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .insert(projectParties)
      .values({ organizationId, projectId, createdBy: userId, ...values })
      .onConflictDoNothing()
      .returning(),
  )
  return row ?? null
}

export async function updateParty(
  organizationId: string,
  projectId: string,
  partyId: string,
  values: Partial<{ name: string } & RoleColumns>,
): Promise<ProjectPartyRow | null | 'name-taken'> {
  const db = getDb()
  try {
    const [row] = await withTenant({ organizationId }, () =>
      db
        .update(projectParties)
        .set({ ...values, updatedAt: new Date() })
        .where(
          and(
            eq(projectParties.organizationId, organizationId),
            eq(projectParties.projectId, projectId),
            eq(projectParties.id, partyId),
          ),
        )
        .returning(),
    )
    return row ?? null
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
