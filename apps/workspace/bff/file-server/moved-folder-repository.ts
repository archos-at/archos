import 'server-only'
import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import { fileServerKeptFiles, fileServerLinks, type FileServer } from '@/lib/db/schema/file-servers'
import { withTenant } from '@/lib/db/tenant-context'
import { pathKeyOf } from './kept-repository'

const KEPT_AT_ONCE = 500

type Server = Pick<FileServer, 'id' | 'organizationId' | 'machineId' | 'platform'>
interface Move {
  from: string
  to: string
  folderId: string | null
  /** Only the link of this project, otherwise of every project the folder is linked to. */
  projectId?: string
}

const linksTo = ({ id, organizationId }: Pick<Server, 'id' | 'organizationId'>, folder: string) =>
  and(eq(fileServerLinks.organizationId, organizationId), eq(fileServerLinks.serverId, id), eq(fileServerLinks.folder, folder))

/** The links keep their names, so that every `/server/…` address written before still leads there, and what was copied from the folder knows its new place. Answers the projects whose link moved. */
export const moveLinks = async (server: Server, { from, to, folderId, projectId }: Move): Promise<string[]> =>
  from === to ? [] :
  withTenant({ organizationId: server.organizationId }, () =>
    getDb().transaction(async (tx) => {
      const { id: serverId, organizationId } = server
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`file_server_links:${organizationId}`}, 0))`)
      const moving = and(linksTo(server, from), projectId ? eq(fileServerLinks.projectId, projectId) : undefined)
      const already = alias(fileServerLinks, 'already')
      const linkedThereToo = tx
        .select({ projectId: already.projectId })
        .from(already)
        .where(and(eq(already.organizationId, organizationId), eq(already.serverId, serverId), eq(already.folder, to)))
      await tx.delete(fileServerLinks).where(and(moving, inArray(fileServerLinks.projectId, linkedThereToo)))
      const moved = await tx.update(fileServerLinks).set({ folder: to, folderId, missingSince: null }).where(moving).returning({ projectId: fileServerLinks.projectId })

      const ofServer = and(eq(fileServerKeptFiles.organizationId, organizationId), eq(fileServerKeptFiles.serverId, serverId), projectId ? eq(fileServerKeptFiles.projectId, projectId) : undefined)
      const kept = await tx.select({ id: fileServerKeptFiles.id, path: fileServerKeptFiles.path }).from(fileServerKeptFiles).where(and(ofServer, sql`starts_with(${fileServerKeptFiles.path}, ${`${from}/`})`))
      for (let at = 0; at < kept.length; at += KEPT_AT_ONCE) {
        const rows = kept.slice(at, at + KEPT_AT_ONCE).map(({ id, path }) => {
          const now = `${to}${path.slice(from.length)}`
          return sql`(${id}::uuid, ${now}::text, ${pathKeyOf(server, now)}::text)`
        })
        await tx.execute(sql`
          UPDATE file_server_kept_files AS kept SET path = now.path, path_key = now.path_key
          FROM (VALUES ${sql.join(rows, sql`, `)}) AS now (id, path, path_key)
          WHERE kept.id = now.id AND kept.organization_id = ${organizationId}`)
      }
      return moved.map((link) => link.projectId)
    })
  )

/** Whether this is news. */
export async function noteMissing(server: Server, folder: string, since: Date): Promise<boolean> {
  const rows = await withTenant({ organizationId: server.organizationId }, () =>
    getDb().update(fileServerLinks).set({ missingSince: since }).where(and(linksTo(server, folder), isNull(fileServerLinks.missingSince))).returning({ folder: fileServerLinks.folder })
  )
  return rows.length > 0
}

export async function noteThere(server: Server, folder: string, folderId: string | null): Promise<void> {
  const isNews = or(sql`${fileServerLinks.missingSince} IS NOT NULL`, folderId === null ? undefined : or(isNull(fileServerLinks.folderId), ne(fileServerLinks.folderId, folderId)))
  await withTenant({ organizationId: server.organizationId }, () =>
    getDb().update(fileServerLinks).set({ missingSince: null, ...(folderId === null ? {} : { folderId }) }).where(and(linksTo(server, folder), isNews))
  )
}
