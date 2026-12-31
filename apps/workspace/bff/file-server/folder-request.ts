import 'server-only'
import { and, eq } from 'drizzle-orm'
import { ConflictError, NotFoundError } from '@/lib/api/errors'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { requireProjectAccess } from '@/lib/authz/projects'
import { bestEffort } from '@/lib/best-effort'
import { getDb } from '@/lib/db'
import type { InboxItemType } from '@/lib/db/schema/inbox'
import { projects } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, openAskersOf, openRecipientsOf, resolveInboxItemsAnchoredOn, type InboxEmission } from '@/lib/inbox/service'
import { activeMembersHolding } from '@/lib/organizations/members-holding'
import { resolvePeople } from '@/lib/sharing/directory'
import { linksOfProject } from './link-repository'
import { requireFileServer } from './reach'
import { listServers } from './server-repository'
import type { FolderRequest, MissingFolder } from './wire'

const REQUESTED = 'file_server.folder_requested' as const
const LINKED = 'file_server.project_folder_linked' as const

type Office = Pick<AuthorizedSession, 'organizationId'>

const requestKey = (projectId: string): string => inboxGroupKey(REQUESTED, 'project', projectId, projectId)

async function nameOf({ organizationId }: Office, projectId: string): Promise<string> {
  const [row] = await withTenant({ organizationId }, () => getDb().select({ name: projects.name }).from(projects).where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId))))
  if (!row) throw new NotFoundError()
  return row.name
}

const news = ({ organizationId }: Office, type: InboxItemType, projectId: string, subject: string, actorUserId: string, recipientUserId: string): InboxEmission => ({
  organizationId,
  recipientUserId,
  type,
  resourceType: 'project',
  resourceId: projectId,
  anchorId: projectId,
  actorUserId,
  groupKey: inboxGroupKey(type, 'project', projectId, projectId),
  payload: { subject, excerpt: null },
})

/** What this person can do about a project without a folder on the office’s server, null where nothing is missing. That the office has a server is all it tells them. */
export async function missingFolderOf(session: AuthorizedSession, projectId: string): Promise<MissingFolder | null> {
  requireFileServer(session)
  const { closed } = await requireProjectAccess(session, projectId, 'project:view')
  if (closed) return null
  const { organizationId } = session
  const [servers, links] = await Promise.all([listServers(organizationId), linksOfProject(organizationId, projectId)])
  if (links.length > 0 || !servers.some(({ credentialSelector }) => credentialSelector !== null)) return null
  if (isOrgAdmin(session)) return 'may_link'
  return (await openRecipientsOf(organizationId, requestKey(projectId))).length > 0 ? 'asked' : 'may_ask'
}

export async function folderRequestOf(session: AuthorizedSession, projectId: string): Promise<FolderRequest | null> {
  const missing = await missingFolderOf(session, projectId)
  if (missing === null || missing === 'may_link') return null
  const asked = missing === 'asked'
  const askedOf = await bestEffort('who is asked for a folder', async () => namesOf(session, asked ? await openRecipientsOf(session.organizationId, requestKey(projectId)) : await whoAnswers(session, projectId)))
  return { asked, askedOf: askedOf ?? [] }
}

async function namesOf({ organizationId }: Office, userIds: readonly string[]): Promise<string[]> {
  if (userIds.length === 0) return []
  return [...(await resolvePeople(organizationId, userIds)).values()].flatMap(({ name }) => name || []).toSorted((one, other) => one.localeCompare(other))
}

async function whoAnswers(office: Office, projectId: string): Promise<string[]> {
  const administrators = await activeMembersHolding(office.organizationId, ORG_PERMISSIONS.settingsManage)
  const answering = await Promise.all(administrators.map((administrator) => mayAnswer(office, projectId, administrator)))
  return administrators.filter((_, index) => answering[index])
}

/** Who waits for this project's folder, for whoever can link it. */
export async function folderAskers(session: AuthorizedSession, projectId: string): Promise<string[]> {
  requireFileServer(session)
  await requireProjectAccess(session, projectId, 'project:view')
  if (!isOrgAdmin(session)) return []
  const { organizationId } = session
  const askers = await openAskersOf(organizationId, requestKey(projectId))
  return namesOf(session, askers)
}

async function mayAnswer({ organizationId }: Office, projectId: string, userId: string): Promise<boolean> {
  const administrator = await resolvePinnedRequesterSessionStrict({ organizationId, userId, email: null })
  if (!administrator || !isOrgAdmin(administrator)) return false
  return requireProjectAccess(administrator, projectId, 'project:view').then(
    ({ readsBecauseClosed }) => !readsBecauseClosed,
    (error: unknown) => {
      if (error instanceof NotFoundError) return false
      throw error
    }
  )
}

export async function askForFolder(session: AuthorizedSession, projectId: string): Promise<FolderRequest> {
  const request = await folderRequestOf(session, projectId)
  if (!request) throw new ConflictError('There is nothing to ask for: the project has a folder, is closed, the office has no server, or you may link one yourself.', { reason: 'nothing_to_ask' })
  if (request.asked) return request
  const { userId } = session
  const recipients = await whoAnswers(session, projectId)
  if (recipients.length === 0) throw new ConflictError('No administrator of the office may open this project. One has to be added to it first.', { reason: 'nobody_to_ask' })
  const name = await nameOf(session, projectId)
  await emitInboxItems(recipients.map((recipient) => news(session, REQUESTED, projectId, name, userId, recipient)))
  return { ...request, asked: true }
}

/** Whoever was asked is done, and whoever asked is told. */
export const requestAnswered = (session: AuthorizedSession, projectId: string): Promise<void> =>
  bestEffortInbox('that a project has its folder', session.organizationId, async () => {
    const { organizationId, userId } = session
    const askers = await openAskersOf(organizationId, requestKey(projectId))
    if (askers.length === 0) return 0
    await resolveInboxItemsAnchoredOn({ organizationId, types: [REQUESTED], anchorId: projectId })
    const name = await nameOf(session, projectId)
    return emitInboxItems(askers.map((asker) => news(session, LINKED, projectId, name, userId, asker)))
  })
