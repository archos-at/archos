import 'server-only'
import { and, eq, type SQL } from 'drizzle-orm'
import { BadRequestError } from '@/lib/api/errors'
import { resolveSubjectMembership } from '@/lib/authz/project-membership'
import { getDb } from '@/lib/db'
import { conversations } from '@/lib/db/schema/conversations'
import type { DeletionEntityType } from '@/lib/db/schema/deletion-queue'
import { documents } from '@/lib/db/schema/documents'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { projects } from '@/lib/db/schema/projects'
import { withSystemReaderInsteadOfPerson } from '@/lib/db/tenant-context'
import { isUuid } from '@/lib/ids'

const CONTAINERS = { project: projects, document: documents, folder: projectFolders } as const

async function storedId(
  table: (typeof CONTAINERS)[keyof typeof CONTAINERS] | typeof conversations,
  where: SQL | undefined,
): Promise<string | null> {
  const [row] = await getDb().select({ id: table.id }).from(table).where(where).limit(1)
  return row?.id ?? null
}

async function madeSomething(organizationId: string, userId: string): Promise<boolean> {
  const made = await Promise.all(
    [documents, conversations].map((table) =>
      storedId(table, and(eq(table.organizationId, organizationId), eq(table.createdBy, userId))),
    ),
  )
  return made.some((id) => id !== null)
}

async function findHeldEntity(organizationId: string, entityType: DeletionEntityType, entityId: string): Promise<string | null> {
  if (entityType === 'organization') return entityId === organizationId ? entityId : null
  if (entityType === 'user') {
    const known = (await resolveSubjectMembership(organizationId, entityId)) ?? (await madeSomething(organizationId, entityId))
    return known ? entityId : null
  }
  if (entityType === 'conversation') {
    return storedId(conversations, and(eq(conversations.organizationId, organizationId), eq(conversations.id, entityId)))
  }
  const table = CONTAINERS[entityType]
  return isUuid(entityId) ? storedId(table, and(eq(table.organizationId, organizationId), eq(table.id, entityId))) : null
}

export async function requireHeldEntity(organizationId: string, entityType: DeletionEntityType, entityId: string): Promise<string> {
  const held = await withSystemReaderInsteadOfPerson(organizationId, 'legal-hold', () =>
    findHeldEntity(organizationId, entityType, entityId),
  )
  if (held === null) throw new BadRequestError(`Unknown ${entityType}: the organization has none with this id, so nothing would be held`)
  return held
}
