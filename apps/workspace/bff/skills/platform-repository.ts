import 'server-only'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { ConflictError, NotFoundError } from '@/lib/api/errors'
import { getDb } from '@/lib/db'
import { curatedSkillActivations } from '@/lib/db/schema/curated-skill-activations'
import {
  platformSkillAudit,
  platformSkillFiles,
  platformSkills,
  type NewPlatformSkillAuditRow,
  type NewPlatformSkillRow,
  type PlatformSkillFileRow,
  type PlatformSkillRow,
} from '@/lib/db/schema/platform-skills'

export const PLATFORM_SKILLS_LIST_LIMIT = 200

export type PlatformSkillFileManifest = Pick<PlatformSkillFileRow, 'path' | 'size' | 'sha256' | 'isText'>

export type PlatformSkillFileContent = Pick<PlatformSkillFileRow, 'path' | 'content' | 'size' | 'sha256' | 'isText'>

export type PlatformSkillAuditEntry = Omit<NewPlatformSkillAuditRow, 'id' | 'createdAt' | 'skillId' | 'skillName'>

export async function listPlatformSkillRows(
  limit = PLATFORM_SKILLS_LIST_LIMIT,
): Promise<PlatformSkillRow[]> {
  const db = getDb()
  return db.select().from(platformSkills).orderBy(asc(platformSkills.name)).limit(limit)
}

export async function listPublishedRows(
  limit = PLATFORM_SKILLS_LIST_LIMIT,
): Promise<PlatformSkillRow[]> {
  const db = getDb()
  return db
    .select()
    .from(platformSkills)
    .where(eq(platformSkills.published, true))
    .orderBy(desc(sql`${platformSkills.delivery} = 'always'`), asc(platformSkills.name))
    .limit(limit)
}

export async function findPlatformSkillRow(skillId: string): Promise<PlatformSkillRow | null> {
  const db = getDb()
  const [row] = await db.select().from(platformSkills).where(eq(platformSkills.id, skillId)).limit(1)
  return row ?? null
}

export async function findPlatformSkillRowByName(name: string): Promise<PlatformSkillRow | null> {
  const db = getDb()
  const [row] = await db.select().from(platformSkills).where(eq(platformSkills.name, name)).limit(1)
  return row ?? null
}

export async function listPlatformSkillFiles(skillId: string): Promise<PlatformSkillFileContent[]> {
  const db = getDb()
  return db
    .select({
      path: platformSkillFiles.path,
      content: platformSkillFiles.content,
      size: platformSkillFiles.size,
      sha256: platformSkillFiles.sha256,
      isText: platformSkillFiles.isText,
    })
    .from(platformSkillFiles)
    .where(eq(platformSkillFiles.skillId, skillId))
    .orderBy(asc(platformSkillFiles.path))
}

export async function findPlatformSkillFile(skillId: string, path: string): Promise<PlatformSkillFileContent | null> {
  const db = getDb()
  const [row] = await db
    .select({
      path: platformSkillFiles.path,
      content: platformSkillFiles.content,
      size: platformSkillFiles.size,
      sha256: platformSkillFiles.sha256,
      isText: platformSkillFiles.isText,
    })
    .from(platformSkillFiles)
    .where(and(eq(platformSkillFiles.skillId, skillId), eq(platformSkillFiles.path, path)))
    .limit(1)
  return row ?? null
}

export async function listPlatformSkillManifests(
  skillIds: readonly string[],
): Promise<Map<string, PlatformSkillFileManifest[]>> {
  const manifests = new Map<string, PlatformSkillFileManifest[]>()
  if (skillIds.length === 0) return manifests
  const db = getDb()
  const rows = await db
    .select({
      skillId: platformSkillFiles.skillId,
      path: platformSkillFiles.path,
      size: platformSkillFiles.size,
      sha256: platformSkillFiles.sha256,
      isText: platformSkillFiles.isText,
    })
    .from(platformSkillFiles)
    .where(inArray(platformSkillFiles.skillId, [...skillIds]))
    .orderBy(asc(platformSkillFiles.skillId), asc(platformSkillFiles.path))
  for (const { skillId, ...file } of rows) {
    const list = manifests.get(skillId) ?? []
    list.push(file)
    manifests.set(skillId, list)
  }
  return manifests
}

type FolderFile = { path: string; bytes: Uint8Array; size: number; sha256: string; isText: boolean }

export type PlatformSkillFolderWrite = {
  files: readonly FolderFile[] | null
  audit: PlatformSkillAuditEntry
  dropActivationsOf?: string
}

export type PlatformSkillUpdate = Partial<Omit<NewPlatformSkillRow, 'id' | 'createdAt' | 'createdBy' | 'createdByEmail'>>

type Transaction = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0]

async function finishFolderWrite(tx: Transaction, row: PlatformSkillRow, write: PlatformSkillFolderWrite): Promise<PlatformSkillRow> {
  if (write.files) {
    await tx.delete(platformSkillFiles).where(eq(platformSkillFiles.skillId, row.id))
    if (write.files.length > 0) {
      await tx.insert(platformSkillFiles).values(
        write.files.map(({ path, bytes, size, sha256, isText }) => ({ skillId: row.id, path, content: bytes, size, sha256, isText })),
      )
    }
  }
  if (write.dropActivationsOf) {
    await tx.delete(curatedSkillActivations).where(eq(curatedSkillActivations.skillName, write.dropActivationsOf))
  }
  await tx.insert(platformSkillAudit).values({ ...write.audit, skillId: row.id, skillName: row.name })
  return row
}

export async function insertPlatformSkillFolder(
  values: Omit<NewPlatformSkillRow, 'id' | 'createdAt'>,
  write: PlatformSkillFolderWrite,
): Promise<PlatformSkillRow> {
  const db = getDb()
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(platformSkills).values(values).returning()
    return finishFolderWrite(tx, row!, write)
  })
}

export async function updatePlatformSkillFolder(
  skillId: string,
  values: PlatformSkillUpdate,
  write: PlatformSkillFolderWrite & { expectedRevision?: string },
): Promise<PlatformSkillRow> {
  const db = getDb()
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(platformSkills).where(eq(platformSkills.id, skillId)).for('update')
    if (!current) throw new NotFoundError('Platform skill not found.')
    if (write.expectedRevision !== undefined && write.expectedRevision !== current.revision) {
      throw new ConflictError('The skill changed since you read it. Read it again and apply your change to that revision.', {
        revision: current.revision,
      })
    }
    const [row] = await tx.update(platformSkills).set(values).where(eq(platformSkills.id, skillId)).returning()
    return finishFolderWrite(tx, row!, write)
  })
}

export async function deletePlatformSkillRow(
  skillId: string,
  audit: PlatformSkillAuditEntry,
): Promise<boolean> {
  const db = getDb()
  return db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(platformSkills)
      .where(eq(platformSkills.id, skillId))
      .returning({ id: platformSkills.id, name: platformSkills.name })
    if (!deleted) return false
    await tx.insert(platformSkillAudit).values({ ...audit, skillId: deleted.id, skillName: deleted.name })
    return true
  })
}
