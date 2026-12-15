import 'server-only'
import { createHash } from 'node:crypto'
import { and, asc, eq, inArray, isNull, like, or } from 'drizzle-orm'
import { ConflictError } from '@/lib/api/errors'
import { getDb } from '@/lib/db'
import { isUniqueViolation } from '@/lib/db/errors'
import {
  designSystemFiles,
  designSystems,
  type DesignSystemRow,
  type NewDesignSystemRow,
} from '@/lib/db/schema/design-systems'
import { withTenant } from '@/lib/db/tenant-context'

export type StoredFiles = ReadonlyMap<string, Uint8Array>

export type DesignSystemValues = Pick<
  NewDesignSystemRow,
  'name' | 'revision' | 'design' | 'readme' | 'updatedBy'
>

export interface NewDesignSystem extends DesignSystemValues {
  readonly scope: DesignSystemRow['scope']
  readonly projectId: string | null
  readonly createdBy: string
}

export interface DesignSystemWrite {
  readonly source: StoredFiles
  readonly removedSource?: readonly string[]
  readonly compiled: StoredFiles
}

type Transaction = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0]

const ALREADY_HELD =
  'This office or project already has a design system; change that one with design-system-update.'

function fileRows(organizationId: string, designSystemId: string, files: StoredFiles) {
  return [...files].map(([path, content]) => ({
    designSystemId,
    organizationId,
    path,
    content,
    size: content.byteLength,
    sha256: createHash('sha256').update(content).digest('hex'),
  }))
}

const compiledWhere = (id: string) =>
  and(
    eq(designSystemFiles.designSystemId, id),
    or(eq(designSystemFiles.path, 'manifest.json'), like(designSystemFiles.path, 'build/%'))
  )

async function writeFiles(
  tx: Transaction,
  organizationId: string,
  id: string,
  write: DesignSystemWrite
): Promise<void> {
  const replaced = [...(write.removedSource ?? []), ...write.source.keys()]
  if (replaced.length > 0) {
    await tx
      .delete(designSystemFiles)
      .where(
        and(eq(designSystemFiles.designSystemId, id), inArray(designSystemFiles.path, replaced))
      )
  }
  await tx.delete(designSystemFiles).where(compiledWhere(id))
  const rows = fileRows(organizationId, id, new Map([...write.source, ...write.compiled]))
  if (rows.length > 0) await tx.insert(designSystemFiles).values(rows)
}

export async function listDesignSystemRows(organizationId: string): Promise<DesignSystemRow[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(designSystems)
      .where(eq(designSystems.organizationId, organizationId))
      .orderBy(asc(designSystems.scope), asc(designSystems.name))
  )
}

export async function findDesignSystemRow(
  organizationId: string,
  id: string
): Promise<DesignSystemRow | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(designSystems)
      .where(and(eq(designSystems.organizationId, organizationId), eq(designSystems.id, id)))
      .limit(1)
  )
  return row ?? null
}

export async function findScopedDesignSystemRow(
  organizationId: string,
  projectId: string | null
): Promise<DesignSystemRow | null> {
  const holder = projectId
    ? and(eq(designSystems.scope, 'project'), eq(designSystems.projectId, projectId))
    : and(eq(designSystems.scope, 'organization'), isNull(designSystems.projectId))
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(designSystems)
      .where(and(eq(designSystems.organizationId, organizationId), holder))
      .limit(1)
  )
  return row ?? null
}

export async function listDesignSystemFiles(
  organizationId: string,
  id: string
): Promise<Map<string, Uint8Array>> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ path: designSystemFiles.path, content: designSystemFiles.content })
      .from(designSystemFiles)
      .where(
        and(
          eq(designSystemFiles.organizationId, organizationId),
          eq(designSystemFiles.designSystemId, id)
        )
      )
      .orderBy(asc(designSystemFiles.path))
  )
  return new Map(rows.map((row) => [row.path, row.content]))
}

export async function insertDesignSystem(
  organizationId: string,
  values: NewDesignSystem,
  write: DesignSystemWrite,
  replacing: string | null = null
): Promise<DesignSystemRow> {
  try {
    return await withTenant({ organizationId }, () =>
      getDb().transaction(async (tx) => {
        if (replacing) {
          await tx
            .delete(designSystems)
            .where(
              and(eq(designSystems.organizationId, organizationId), eq(designSystems.id, replacing))
            )
        }
        const [row] = await tx
          .insert(designSystems)
          .values({ ...values, organizationId })
          .returning()
        if (!row) throw new Error('insert into design_systems returned no row')
        await writeFiles(tx, organizationId, row.id, write)
        return row
      })
    )
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(ALREADY_HELD)
    throw error
  }
}

export async function updateDesignSystem(
  organizationId: string,
  id: string,
  expectedRevision: string,
  values: DesignSystemValues,
  write: DesignSystemWrite
): Promise<DesignSystemRow> {
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(designSystems)
        .set({ ...values, updatedAt: new Date() })
        .where(
          and(
            eq(designSystems.organizationId, organizationId),
            eq(designSystems.id, id),
            eq(designSystems.revision, expectedRevision)
          )
        )
        .returning()
      if (!row) {
        throw new ConflictError(
          'The design system changed while this change was checked; read it again and repeat the change.'
        )
      }
      await writeFiles(tx, organizationId, id, write)
      return row
    })
  )
}

export async function deleteDesignSystemRow(organizationId: string, id: string): Promise<boolean> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .delete(designSystems)
      .where(and(eq(designSystems.organizationId, organizationId), eq(designSystems.id, id)))
      .returning({ id: designSystems.id })
  )
  return rows.length > 0
}
