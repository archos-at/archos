import 'server-only'
import { createHash } from 'node:crypto'
import { and, desc, eq, inArray, lt } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { fileServerKeeps, fileServerKeptFiles, type FileServer, type FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { withTenant } from '@/lib/db/tenant-context'
import { folded, spelled } from './mount'

/** Which file of which machine this is. Only Linux tells names apart by their case. */
export function pathKeyOf(server: Pick<FileServer, 'machineId' | 'platform'>, path: string): string {
  const place = server.platform === 'linux' ? spelled(path) : folded(path)
  return createHash('sha256').update(JSON.stringify([server.machineId, place])).digest('hex')
}

interface KeptPlace {
  organizationId: string
  projectId: string
  pathKey: string
}

const EARLIER_AT_MOST = 20

export const keptBefore = ({ organizationId, projectId, pathKey }: KeptPlace): Promise<FileServerKeptFile[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(fileServerKeptFiles)
      .where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.projectId, projectId), eq(fileServerKeptFiles.pathKey, pathKey)))
      .orderBy(desc(fileServerKeptFiles.keptAt), desc(fileServerKeptFiles.id))
      .limit(EARLIER_AT_MOST)
  )

export type KeptNow = Pick<FileServerKeptFile, 'documentId' | 'pathKey' | 'size' | 'modifiedAt'>

export const keptAmong = (organizationId: string, projectId: string, pathKeys: readonly string[]): Promise<KeptNow[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select({ documentId: fileServerKeptFiles.documentId, pathKey: fileServerKeptFiles.pathKey, size: fileServerKeptFiles.size, modifiedAt: fileServerKeptFiles.modifiedAt })
      .from(fileServerKeptFiles)
      .where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.projectId, projectId), inArray(fileServerKeptFiles.pathKey, [...pathKeys])))
      .orderBy(desc(fileServerKeptFiles.keptAt), desc(fileServerKeptFiles.id))
  )

/** As far as a listing tells: the bytes may differ behind the same size and date, and be the same behind another date. */
export const isAsKept = ({ size, modifiedAt }: KeptNow, now: { size?: number; modified?: string }): boolean =>
  now.size === size && now.modified !== undefined && Date.parse(now.modified) === modifiedAt.getTime()

export async function recordKept(values: typeof fileServerKeptFiles.$inferInsert): Promise<void> {
  await withTenant({ organizationId: values.organizationId }, () => getDb().insert(fileServerKeptFiles).values(values))
}

/** The bytes are the same, only their date moved: next time the listing alone tells. */
export async function noteSeen({ organizationId, id }: FileServerKeptFile, modifiedAt: Date): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb().update(fileServerKeptFiles).set({ modifiedAt }).where(and(eq(fileServerKeptFiles.id, id), eq(fileServerKeptFiles.organizationId, organizationId)))
  )
}

export async function originOf(organizationId: string, documentId: string): Promise<FileServerKeptFile | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(fileServerKeptFiles)
      .where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.documentId, documentId)))
      .orderBy(desc(fileServerKeptFiles.keptAt), desc(fileServerKeptFiles.id))
      .limit(1)
  )
  return row ?? null
}

export async function takeHold({ organizationId, projectId, pathKey }: KeptPlace, holder: string, heldUntil: Date, now: Date): Promise<boolean> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .insert(fileServerKeeps)
      .values({ organizationId, projectId, pathKey, holder, heldUntil })
      .onConflictDoUpdate({
        target: [fileServerKeeps.projectId, fileServerKeeps.pathKey],
        set: { holder, heldUntil },
        setWhere: lt(fileServerKeeps.heldUntil, now),
      })
      .returning({ holder: fileServerKeeps.holder })
  )
  return rows.length > 0
}

const heldBy = ({ organizationId, projectId, pathKey }: KeptPlace, holder: string) =>
  and(eq(fileServerKeeps.organizationId, organizationId), eq(fileServerKeeps.projectId, projectId), eq(fileServerKeeps.pathKey, pathKey), eq(fileServerKeeps.holder, holder))

export async function renewHold(place: KeptPlace, holder: string, heldUntil: Date): Promise<void> {
  await withTenant({ organizationId: place.organizationId }, () => getDb().update(fileServerKeeps).set({ heldUntil }).where(heldBy(place, holder)))
}

export async function releaseHold(place: KeptPlace, holder: string): Promise<void> {
  await withTenant({ organizationId: place.organizationId }, () => getDb().delete(fileServerKeeps).where(heldBy(place, holder)))
}
