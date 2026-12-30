import 'server-only'
import { and, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import { bestEffort } from '@/lib/best-effort'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { fileServerKeptFiles, fileServerLinks, fileServers } from '@/lib/db/schema/file-servers'
import { projects } from '@/lib/db/schema/projects'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems } from '@/lib/inbox/service'
import { inPool } from '@/lib/utils/in-pool'
import { RECOGNISED } from './kept-repository'
import { lastNameOf } from './mount'
import { newerCopies, type NewerCopy } from './newer-copies'

const NEWER = 'file_server.newer_state' as const
const LOOKS_AT_MOST = 500
const AT_ONCE = 4
const SEEN_WITHIN_MS = 5 * 60_000
const NAMED_AT_MOST = 3

interface Keeper {
  organizationId: string
  projectId: string
  userId: string
}

const keeper = sql<string>`CASE WHEN ${fileServerKeptFiles.keptBy} = ${RECOGNISED} THEN ${documents.createdBy} ELSE ${fileServerKeptFiles.keptBy} END`

const keepersNow = (now: Date): Promise<Keeper[]> =>
  withPlatformAccess('newer states on file servers: lists who copied files into which project of every office whose server answers; each looks and is told inside their own office', async () => {
    const keepers = getDb()
      .selectDistinct({ organizationId: fileServerKeptFiles.organizationId, projectId: fileServerKeptFiles.projectId, userId: keeper.as('user_id') })
      .from(fileServerKeptFiles)
      .innerJoin(documents, and(eq(documents.id, fileServerKeptFiles.documentId), eq(documents.organizationId, fileServerKeptFiles.organizationId)))
      .innerJoin(fileServerLinks, and(eq(fileServerLinks.projectId, fileServerKeptFiles.projectId), eq(fileServerLinks.organizationId, fileServerKeptFiles.organizationId)))
      .innerJoin(fileServers, and(eq(fileServers.id, fileServerLinks.serverId), eq(fileServers.organizationId, fileServerLinks.organizationId)))
      .where(and(isNotNull(fileServers.credentialSelector), gt(fileServers.lastSeenAt, new Date(now.getTime() - SEEN_WITHIN_MS))))
      .as('keepers')
    return getDb().select().from(keepers).orderBy(sql`random()`).limit(LOOKS_AT_MOST)
  })

const isUntold = ({ kept, newer }: NewerCopy): boolean => kept.toldNewer === null || kept.toldNewer < new Date(newer.modified)

async function createdBy({ organizationId }: Keeper, copies: readonly NewerCopy[]): Promise<Map<string, string>> {
  const ids = copies.flatMap(({ kept }) => (kept.keptBy === RECOGNISED ? [kept.documentId] : []))
  if (ids.length === 0) return new Map()
  const rows = await getDb().select({ id: documents.id, createdBy: documents.createdBy }).from(documents).where(and(eq(documents.organizationId, organizationId), inArray(documents.id, ids)))
  return new Map(rows.map((row) => [row.id, row.createdBy]))
}

async function tellKeeper(to: Keeper, now: Date): Promise<void> {
  const { organizationId, projectId, userId } = to
  const session = await resolvePinnedRequesterSessionStrict({ organizationId, userId, email: null })
  if (!session) return
  const untold = (await newerCopies(session, projectId)).filter(isUntold)
  const creators = await createdBy(to, untold)
  const own = untold.filter(({ kept }) => (creators.get(kept.documentId) ?? kept.keptBy) === userId)
  if (own.length === 0) return
  const [project] = await getDb().select({ name: projects.name }).from(projects).where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId)))
  const anchorId = `${projectId}:${now.toISOString()}`
  const names = own.map(({ newer }) => lastNameOf(newer.path))
  await emitInboxItems([
    {
      organizationId,
      recipientUserId: userId,
      type: NEWER,
      resourceType: 'project',
      resourceId: projectId,
      anchorId,
      actorUserId: null,
      groupKey: inboxGroupKey(NEWER, 'project', projectId, anchorId),
      payload: { subject: project?.name ?? null, excerpt: [...names.slice(0, NAMED_AT_MOST), ...(names.length > NAMED_AT_MOST ? ['…'] : [])].join(', ') },
    },
  ])
  for (const { kept, newer } of own) {
    await getDb().update(fileServerKeptFiles).set({ toldNewer: new Date(newer.modified) }).where(and(eq(fileServerKeptFiles.id, kept.id), eq(fileServerKeptFiles.organizationId, organizationId)))
  }
}

/** Whoever copied a file hears once of each later state of it, also when they never open the project's files. */
export async function sweepNewerStates(now: Date): Promise<void> {
  await inPool(await keepersNow(now), AT_ONCE, (to) => bestEffort('telling of newer states on a file server', () => withTenant({ organizationId: to.organizationId, userId: to.userId }, () => tellKeeper(to, now))))
}
