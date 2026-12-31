import 'server-only'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { fileServerLinks, fileServers, type FileServer } from '@/lib/db/schema/file-servers'
import { projects, type Project } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import type { FolderLink } from './folder-links'
import { folded, freeName, lastNameOf } from './mount'
import type { LinkRequest } from './wire'

export interface ProjectLink {
  projectId: string
  name: string
  folder: string
  folderId: string | null
  missingSince: Date | null
  linkedAt: Date
  server: FileServer
}

export const linksOfProject = (organizationId: string, projectId: string): Promise<ProjectLink[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select({ projectId: fileServerLinks.projectId, name: fileServerLinks.name, folder: fileServerLinks.folder, folderId: fileServerLinks.folderId, missingSince: fileServerLinks.missingSince, linkedAt: fileServerLinks.linkedAt, server: fileServers })
      .from(fileServerLinks)
      .innerJoin(fileServers, and(eq(fileServers.id, fileServerLinks.serverId), eq(fileServers.organizationId, fileServerLinks.organizationId)))
      .where(and(eq(fileServerLinks.organizationId, organizationId), eq(fileServerLinks.projectId, projectId)))
      .orderBy(asc(fileServerLinks.linkedAt), asc(fileServerLinks.folder), asc(fileServerLinks.serverId))
  )

export interface OfficeLink {
  serverId: string
  folder: string
  missing: boolean
  project: Pick<Project, 'id' | 'name' | 'status'>
}

/** Every link of the office to a project that is not in the bin. */
export const linksOfOffice = (organizationId: string): Promise<OfficeLink[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select({ serverId: fileServerLinks.serverId, folder: fileServerLinks.folder, missing: sql<boolean>`${fileServerLinks.missingSince} IS NOT NULL`, project: { id: projects.id, name: projects.name, status: projects.status } })
      .from(fileServerLinks)
      .innerJoin(projects, and(eq(projects.id, fileServerLinks.projectId), eq(projects.organizationId, fileServerLinks.organizationId), isNull(projects.deletedAt)))
      .where(eq(fileServerLinks.organizationId, organizationId))
      .orderBy(asc(fileServerLinks.folder), asc(projects.name))
  )

export interface NewLink extends FolderLink {
  folderId: string | null
}

/** The links that were not there before. Each keeps the name it gets here, whatever is linked or unlinked beside it later. */
export async function insertLinks(organizationId: string, serverId: string, links: readonly NewLink[], linkedBy: string): Promise<FolderLink[]> {
  if (links.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`file_server_links:${organizationId}`}, 0))`)
      const taken = new Map(links.map(({ projectId }) => [projectId, new Set<string>()]))
      const named = await tx
        .select({ projectId: fileServerLinks.projectId, name: fileServerLinks.name })
        .from(fileServerLinks)
        .where(and(eq(fileServerLinks.organizationId, organizationId), inArray(fileServerLinks.projectId, [...taken.keys()])))
      for (const { projectId, name } of named) taken.get(projectId)?.add(folded(name))
      const values = links.map(({ projectId, folder, folderId }) => {
        const name = freeName(lastNameOf(folder), taken.get(projectId) ?? new Set())
        taken.get(projectId)?.add(folded(name))
        return { organizationId, projectId, serverId, folder, folderId, name, linkedBy }
      })
      return tx
        .insert(fileServerLinks)
        .values(values)
        .onConflictDoNothing({ target: [fileServerLinks.projectId, fileServerLinks.serverId, fileServerLinks.folder] })
        .returning({ projectId: fileServerLinks.projectId, folder: fileServerLinks.folder })
    })
  )
}

export async function deleteLink(organizationId: string, projectId: string, { serverId, folder }: LinkRequest): Promise<boolean> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .delete(fileServerLinks)
      .where(
        and(
          eq(fileServerLinks.organizationId, organizationId),
          eq(fileServerLinks.projectId, projectId),
          eq(fileServerLinks.serverId, serverId),
          eq(fileServerLinks.folder, folder)
        )
      )
      .returning({ folder: fileServerLinks.folder })
  )
  return rows.length > 0
}
