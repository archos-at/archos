import 'server-only'
import { createHash } from 'node:crypto'
import { and, desc, eq, lt } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { fileServerKeeps, fileServerKeptFiles, type FileServer, type FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { withTenant } from '@/lib/db/tenant-context'
import { folded, spelled } from './mount'

/** Which file of which server this is, by the server’s name: a server that is connected anew is still the same. Only Linux tells names apart by their case. */
export function pathKeyOf(server: Pick<FileServer, 'name' | 'platform'>, path: string): string {
  const place = server.platform === 'linux' ? spelled(path) : folded(path)
  return createHash('sha256').update(JSON.stringify([folded(server.name), place])).digest('hex')
}

interface KeptPlace {
  organizationId: string
  projectId: string
  pathKey: string
}

const EARLIER_AT_MOST = 20

/** The newest first. */
export const keptBefore = ({ organizationId, projectId, pathKey }: KeptPlace): Promise<FileServerKeptFile[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(fileServerKeptFiles)
      .where(and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.projectId, projectId), eq(fileServerKeptFiles.pathKey, pathKey)))
      .orderBy(desc(fileServerKeptFiles.keptAt), desc(fileServerKeptFiles.id))
      .limit(EARLIER_AT_MOST)
  )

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

/** True when nobody else is filing this file into this project now. */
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

export async function releaseHold({ organizationId, projectId, pathKey }: KeptPlace, holder: string): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb()
      .delete(fileServerKeeps)
      .where(and(eq(fileServerKeeps.organizationId, organizationId), eq(fileServerKeeps.projectId, projectId), eq(fileServerKeeps.pathKey, pathKey), eq(fileServerKeeps.holder, holder)))
  )
}
