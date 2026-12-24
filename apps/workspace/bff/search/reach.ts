import { officeTimeZone } from '@/lib/organizations/time-zone'
import 'server-only'
import { and, eq, isNull, like, or } from 'drizzle-orm'
import { BadRequestError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getProjectFolderAccess, getRestrictedFolderIds } from '@/lib/authz/folder-access'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getDb } from '@/lib/db'
import { projectFolders } from '@/lib/db/schema/project-folders'
import type { Project } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { SCREENED_ONLY, type DocumentReader } from '@/lib/documents/document-reader'
import { OFFICE_SHELF, personalShelf, projectShelf, shelfFolderWhere, type DocumentShelf } from '@/lib/documents/shelf'
import { officeShelfCollectionName } from '@/lib/office-shelf/collection'
import { officeShelfHiddenFolderIds } from '@/lib/office-shelf/folder-service'
import { personalShelfCollectionName } from '@/lib/personal-shelf/collection'
import { requirePersonalShelfDoor } from '@/lib/documents/personal-shelf-door'
import { audienceReach } from '@/lib/cross-project/audience-reach'
import { findProjectInOrg } from '@/lib/projects/repository'
import { listProjects } from '@/lib/projects/service'
import { escapeLikePattern } from '@/lib/text/like-pattern'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { inPool } from '@/lib/utils/in-pool'
import type { SearchScope, SearchScopeQuery } from './search-wire'

export interface ReachedProject {
  project: Project
  hiddenFolderIds: readonly string[]
  collections: readonly string[]
  reviewsQuarantine: boolean
}

export interface SearchReach {
  organizationId: string
  timeZone?: string
  userId: string
  scope: SearchScope
  projects: readonly ReachedProject[]
  officeShelf: { collection: string; reviewsQuarantine: boolean; hiddenFolderIds?: readonly string[] } | null
  personal?: { collection: string; userId: string } | null
  folderIds: readonly string[] | null
  screenedOnly?: boolean
  narrowedToProjects?: boolean
}

const PROJECTS_AT_ONCE = 8

export function resolveScope(query: { scope?: SearchScopeQuery['scope']; projectId?: string; folderId?: string }): SearchScope {
  if (query.projectId && (query.scope === undefined || query.scope === 'project')) {
    return { kind: 'project', projectId: query.projectId, ...(query.folderId ? { folderId: query.folderId } : {}) }
  }
  if (query.scope === 'office_shelf') return { kind: 'office_shelf', ...(query.folderId ? { folderId: query.folderId } : {}) }
  if (query.scope === 'personal') {
    if (query.projectId) throw new BadRequestError('projectId names a project; the personal shelf takes none')
    return { kind: 'personal', ...(query.folderId ? { folderId: query.folderId } : {}) }
  }
  if (query.scope === 'project') throw new BadRequestError('projectId is required for the project scope')
  if (query.folderId) throw new BadRequestError('A folder is searched inside its project or the office shelf: pass projectId or scope=office_shelf')
  if (query.projectId) throw new BadRequestError('projectId names a project; the office shelf takes none')
  return query.scope === 'office_and_own' ? { kind: 'office', withOwn: true } : { kind: 'office' }
}

async function reachProject(session: AuthorizedSession, project: Project): Promise<ReachedProject> {
  const [access, reader] = await Promise.all([
    getProjectFolderAccess(session, project.id, project.collectionName),
    shelfReaderFor(session, { scope: 'project', projectId: project.id }),
  ])
  return {
    project,
    hiddenFolderIds: [...access.hiddenFolderIds],
    collections: [project.collectionName, ...access.clearedRestrictedCollections],
    reviewsQuarantine: reader.kind === 'reviewer',
  }
}

async function reachOfficeShelf(session: AuthorizedSession): Promise<NonNullable<SearchReach['officeShelf']>> {
  const reader = await shelfReaderFor(session, { scope: 'office_shelf', projectId: null })
  return { collection: officeShelfCollectionName(session.organizationId), reviewsQuarantine: reader.kind === 'reviewer' }
}

function reachOwnShelf(session: AuthorizedSession): NonNullable<SearchReach['personal']> {
  requirePersonalShelfDoor(session)
  return { collection: personalShelfCollectionName(session.organizationId, session.userId), userId: session.userId }
}

async function folderSubtree(
  organizationId: string,
  shelf: DocumentShelf,
  folderId: string,
  hidden: readonly string[]
): Promise<string[]> {
  if (hidden.includes(folderId)) throw new NotFoundError('Folder not found')
  const db = getDb()
  const [root] = await withTenant({ organizationId }, () =>
    db
      .select({ path: projectFolders.path })
      .from(projectFolders)
      .where(and(shelfFolderWhere(shelf, organizationId), eq(projectFolders.id, folderId)))
      .limit(1)
  )
  if (!root) throw new NotFoundError('Folder not found')
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({ id: projectFolders.id })
      .from(projectFolders)
      .where(
        and(
          shelfFolderWhere(shelf, organizationId),
          isNull(projectFolders.deletedAt),
          or(eq(projectFolders.id, folderId), like(projectFolders.path, `${escapeLikePattern(root.path)}/%`))
        )
      )
  )
  return rows.map((row) => row.id).filter((id) => !hidden.includes(id))
}

export async function reachFor(session: AuthorizedSession, scope: SearchScope): Promise<SearchReach> {
  const base = { organizationId: session.organizationId, userId: session.userId, scope, timeZone: await officeTimeZone(session.organizationId) }
  if (scope.kind === 'project') {
    await requireProjectAccess(session, scope.projectId, 'project:view')
    const project = await findProjectInOrg(scope.projectId, session.organizationId)
    if (!project) throw new NotFoundError('Project not found')
    const reached = await reachProject(session, project)
    const folderIds = scope.folderId
      ? await folderSubtree(session.organizationId, projectShelf(project.id), scope.folderId, reached.hiddenFolderIds)
      : null
    return { ...base, projects: [reached], officeShelf: null, folderIds }
  }
  if (scope.kind === 'personal') {
    const personal = reachOwnShelf(session)
    const folderIds = scope.folderId ? await folderSubtree(session.organizationId, personalShelf(session.userId), scope.folderId, []) : null
    return { ...base, projects: [], officeShelf: null, personal, folderIds }
  }
  if (scope.kind === 'office_shelf') {
    const [officeShelf, hiddenFolderIds] = await Promise.all([reachOfficeShelf(session), officeShelfHiddenFolderIds(session)])
    const folderIds = scope.folderId
      ? await folderSubtree(session.organizationId, OFFICE_SHELF, scope.folderId, hiddenFolderIds)
      : null
    return { ...base, projects: [], officeShelf: { ...officeShelf, hiddenFolderIds }, folderIds }
  }
  const own = scope.withOwn ? { personal: reachOwnShelf(session) } : {}
  const [projects, officeShelf] = await Promise.all([
    listProjects(session).then((visible) => inPool(visible, PROJECTS_AT_ONCE, (project) => reachProject(session, project))),
    reachOfficeShelf(session),
  ])
  return { ...base, projects, officeShelf, ...own, folderIds: null }
}

export async function reachForAudience(
  session: AuthorizedSession,
  conversationId: string,
  scope: SearchScope,
  options: {
    includeOwnProject?: boolean
    listing?: boolean
  } = {}
): Promise<SearchReach> {
  if (scope.kind === 'personal') throw new NotFoundError('Not found')
  const audience = await withOwnProject(session, await audienceReach(session, conversationId), options)
  const pruneRestricted = !audience.restrictedFolders || options.listing === true
  const base = {
    organizationId: session.organizationId,
    userId: session.userId,
    scope,
    screenedOnly: !audience.restrictedFolders,
    timeZone: await officeTimeZone(session.organizationId),
  }
  const inScope =
    scope.kind === 'project'
      ? audience.projects.filter((project) => project.id === scope.projectId)
      : scope.kind === 'office'
        ? audience.projects
        : []
  if (scope.kind === 'project' && inScope.length === 0) throw new NotFoundError('Project not found')
  const projects = await inPool(inScope, PROJECTS_AT_ONCE, async (project) => {
    const reached = await reachProject(session, project)
    if (!pruneRestricted) return reached
    const restricted = await getRestrictedFolderIds(session.organizationId, project.id)
    return {
      ...reached,
      hiddenFolderIds: [...new Set([...reached.hiddenFolderIds, ...restricted])],
      collections: [project.collectionName],
      reviewsQuarantine: audience.restrictedFolders ? reached.reviewsQuarantine : false,
    }
  })
  const officeShelf = scope.kind === 'project' ? null : await reachOfficeShelf(session)
  const shelfOffice = officeShelf && !audience.restrictedFolders ? { ...officeShelf, reviewsQuarantine: false } : officeShelf
  const folderIds =
    scope.kind !== 'office' && scope.folderId
      ? await folderSubtree(
          session.organizationId,
          scope.kind === 'project' ? projectShelf(scope.projectId) : OFFICE_SHELF,
          scope.folderId,
          projects.flatMap((reached) => reached.hiddenFolderIds)
        )
      : null
  return { ...base, projects, officeShelf: scope.kind === 'project' ? null : shelfOffice, folderIds }
}

export function narrowReach(reach: SearchReach, projectIds: readonly string[]): SearchReach {
  const wanted = new Set(projectIds)
  return {
    ...reach,
    projects: reach.projects.filter((reached) => wanted.has(reached.project.id)),
    officeShelf: null,
    personal: null,
    narrowedToProjects: true,
  }
}

async function withOwnProject(
  session: AuthorizedSession,
  audience: Awaited<ReturnType<typeof audienceReach>>,
  options: { includeOwnProject?: boolean }
): Promise<Awaited<ReturnType<typeof audienceReach>>> {
  if (!options.includeOwnProject) return audience
  const ownId = audience.ownProjectId
  if (!ownId || audience.projects.some((project) => project.id === ownId)) return audience
  await requireProjectAccess(session, ownId, 'project:view')
  const own = await findProjectInOrg(ownId, session.organizationId)
  return own ? { ...audience, projects: [own, ...audience.projects] } : audience
}

export function reachHiddenFolderIds(reach: SearchReach): string[] {
  return [...reach.projects.flatMap((reached) => reached.hiddenFolderIds), ...(reach.officeShelf?.hiddenFolderIds ?? [])]
}

export function reachShelves(reach: SearchReach): DocumentShelf[] {
  return [
    ...reach.projects.map((reached) => projectShelf(reached.project.id)),
    ...(reach.officeShelf ? [OFFICE_SHELF] : []),
    ...(reach.personal ? [personalShelf(reach.personal.userId)] : []),
  ]
}

export function reachCollections(reach: SearchReach): string[] {
  return [
    ...reach.projects.flatMap((reached) => reached.collections),
    ...(reach.officeShelf ? [reach.officeShelf.collection] : []),
    ...(reach.personal ? [reach.personal.collection] : []),
  ]
}

export function reachReader(reach: SearchReach): DocumentReader {
  if (reach.screenedOnly) return SCREENED_ONLY
  return {
    kind: 'projects',
    userId: reach.userId,
    reviewedProjectIds: reach.projects.filter((reached) => reached.reviewsQuarantine).map((reached) => reached.project.id),
    reviewsOfficeShelf: reach.officeShelf?.reviewsQuarantine === true,
  }
}
