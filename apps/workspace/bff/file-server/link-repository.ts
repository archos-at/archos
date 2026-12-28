import 'server-only'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { fileServerLinks, fileServers, type FileServer } from '@/lib/db/schema/file-servers'
import { projects, type Project } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import type { LinkRequest } from './wire'

export interface ProjectLink {
  folder: string
  linkedAt: Date
  server: FileServer
}

/** In the order they were linked, so that a folder keeps its name when another of the same name is linked after it. */
export const linksOfProject = (organizationId: string, projectId: string): Promise<ProjectLink[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select({ folder: fileServerLinks.folder, linkedAt: fileServerLinks.linkedAt, server: fileServers })
      .from(fileServerLinks)
      .innerJoin(fileServers, and(eq(fileServers.id, fileServerLinks.serverId), eq(fileServers.organizationId, fileServerLinks.organizationId)))
      .where(and(eq(fileServerLinks.organizationId, organizationId), eq(fileServerLinks.projectId, projectId)))
      .orderBy(asc(fileServerLinks.linkedAt), asc(fileServerLinks.folder), asc(fileServerLinks.serverId))
  )

export interface OfficeLink {
  serverId: string
  folder: string
  project: Pick<Project, 'id' | 'name' | 'status'>
}

/** Every link of the office to a project that is not in the bin. */
export const linksOfOffice = (organizationId: string): Promise<OfficeLink[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select({ serverId: fileServerLinks.serverId, folder: fileServerLinks.folder, project: { id: projects.id, name: projects.name, status: projects.status } })
      .from(fileServerLinks)
      .innerJoin(projects, and(eq(projects.id, fileServerLinks.projectId), eq(projects.organizationId, fileServerLinks.organizationId), isNull(projects.deletedAt)))
      .where(eq(fileServerLinks.organizationId, organizationId))
      .orderBy(asc(fileServerLinks.folder), asc(projects.name))
  )

/** False when it was linked already. */
export async function insertLink(organizationId: string, projectId: string, { serverId, folder }: LinkRequest, linkedBy: string): Promise<boolean> {
  const rows = await withTenant({ organizationId }, () =>
    getDb().insert(fileServerLinks).values({ organizationId, projectId, serverId, folder, linkedBy }).onConflictDoNothing().returning({ folder: fileServerLinks.folder })
  )
  return rows.length > 0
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

export async function projectsOfServer(organizationId: string, serverId: string): Promise<string[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .selectDistinct({ projectId: fileServerLinks.projectId })
      .from(fileServerLinks)
      .where(and(eq(fileServerLinks.organizationId, organizationId), eq(fileServerLinks.serverId, serverId)))
  )
  return rows.map(({ projectId }) => projectId)
}
