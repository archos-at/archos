import 'server-only'
import { and, asc, desc, eq, inArray, isNull, notInArray, or, sql, type SQL } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import { conversations } from '@/lib/db/schema/conversations'
import { anmerkungRows, documentAnnotationReplies, documentAnnotations } from '@/lib/db/schema/document-annotations'
import { documentSearchFacets } from '@/lib/db/schema/document-search'
import { documents, type DocumentScope } from '@/lib/db/schema/documents'
import { messages } from '@/lib/db/schema/messages'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { projects } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { visibleConversationsWhere } from '@/lib/conversations/repository'
import { likeContains } from '@/lib/text/like-pattern'
import type { AnnotationKind, AnnotationStatus } from '@/lib/annotations/types'
import { documentSearchWhere, outsideProject, supersededOnly, type DocumentQuery } from './document-repository'
import { reachHiddenFolderIds, type SearchReach } from './reach'
import { SEARCH_LIMIT_MAX, searchShelfOf, type SearchShelf } from './search-wire'

export const SEARCH_TOTAL_CAP = 1000

export interface ProviderPage {
  limit: number
  offset: number
  nearProjectId?: string
}

const nearFirst = (column: AnyPgColumn, page: ProviderPage): SQL[] => (page.nearProjectId ? [outsideProject(column, page.nearProjectId)] : [])

const bounded = (page: ProviderPage) => ({
  limit: Math.min(Math.max(1, Math.trunc(page.limit)), SEARCH_LIMIT_MAX),
  offset: Math.max(0, Math.trunc(page.offset)),
})

const countCeiling = ({ limit, offset }: { limit: number; offset: number }): number => Math.max(SEARCH_TOTAL_CAP, offset + limit + 1)

export interface CountedTotal {
  total: number
  totalIsLowerBound?: boolean
}

const countedTotal = (counted: number, ceiling: number): CountedTotal => (counted < ceiling ? { total: counted } : { total: ceiling, totalIsLowerBound: true })

export interface AnnotationQuery {
  text: string | null
  statuses: readonly AnnotationStatus[]
  kinds: readonly AnnotationKind[] | null
  assigneeUserId: string | null
  createdBy: string | null
  documents: Omit<DocumentQuery, 'text'>
}

export interface AnnotationSearchRow {
  id: string
  documentId: string
  filename: string
  displayName: string | null
  scope: DocumentScope
  projectId: string | null
  projectName: string | null
  kind: string
  status: string
  body: string
  matchedReply: string | null
  assigneeUserId: string | null
  createdAt: Date
}

function replyMatch(organizationId: string, text: string) {
  const db = getDb()
  const matching = and(
    eq(documentAnnotationReplies.organizationId, organizationId),
    eq(documentAnnotationReplies.annotationId, documentAnnotations.id),
    sql`${documentAnnotationReplies.body} ILIKE ${likeContains(text)}`
  )
  return {
    any: sql`EXISTS (${db
      .select({ one: sql`1` })
      .from(documentAnnotationReplies)
      .where(matching)})`,
    first: sql<string | null>`(${db
      .select({ body: documentAnnotationReplies.body })
      .from(documentAnnotationReplies)
      .where(matching)
      .orderBy(asc(documentAnnotationReplies.createdAt))
      .limit(1)})`,
  }
}

function annotationWhere(reach: SearchReach, query: AnnotationQuery): SQL | undefined {
  return and(
    eq(documentAnnotations.organizationId, reach.organizationId),
    documentSearchWhere(reach, { ...query.documents, text: null }),
    inArray(documentAnnotations.status, [...query.statuses]),
    anmerkungRows(),
    query.kinds?.length ? inArray(documentAnnotations.kind, [...query.kinds]) : undefined,
    query.assigneeUserId ? eq(documentAnnotations.assigneeUserId, query.assigneeUserId) : undefined,
    query.createdBy ? eq(documentAnnotations.createdBy, query.createdBy) : undefined,
    query.text
      ? or(
          sql`${documentAnnotations.body} ILIKE ${likeContains(query.text)}`,
          replyMatch(reach.organizationId, query.text).any
        )
      : undefined
  )
}

export async function searchAnnotationRows(
  reach: SearchReach,
  query: AnnotationQuery,
  page: ProviderPage
): Promise<{ rows: AnnotationSearchRow[] } & CountedTotal> {
  const { limit, offset } = bounded(page)
  const ceiling = countCeiling({ limit, offset })
  if (query.statuses.length === 0) return { rows: [], total: 0 }
  const db = getDb()
  const where = annotationWhere(reach, query)
  const capped = db
    .select({ one: sql`1` })
    .from(documentAnnotations)
    .innerJoin(documents, eq(documents.id, documentAnnotations.documentId))
    .leftJoin(documentSearchFacets, eq(documentSearchFacets.documentId, documents.id))
    .where(where)
    .limit(ceiling)
    .as('capped')
  const [rows, [{ total }]] = await withTenant({ organizationId: reach.organizationId }, () =>
    Promise.all([
      db
        .select({
          id: documentAnnotations.id,
          documentId: documentAnnotations.documentId,
          filename: documents.filename,
          displayName: documents.displayName,
          scope: documents.scope,
          projectId: documents.projectId,
          projectName: projects.name,
          kind: documentAnnotations.kind,
          status: documentAnnotations.status,
          body: documentAnnotations.body,
          matchedReply: query.text
            ? replyMatch(reach.organizationId, query.text).first
            : sql<string | null>`null`,
          assigneeUserId: documentAnnotations.assigneeUserId,
          createdAt: documentAnnotations.createdAt,
        })
        .from(documentAnnotations)
        .innerJoin(documents, eq(documents.id, documentAnnotations.documentId))
        .leftJoin(documentSearchFacets, eq(documentSearchFacets.documentId, documents.id))
        .leftJoin(projects, eq(projects.id, documents.projectId))
        .where(where)
        .orderBy(...nearFirst(documents.projectId, page), desc(documentAnnotations.createdAt), asc(documentAnnotations.id))
        .limit(limit)
        .offset(offset),
      db.select({ total: sql<number>`count(*)` }).from(capped),
    ])
  )
  return {
    rows: rows.map((row) => ({
      ...row,
      matchedReply: row.matchedReply === null ? null : String(row.matchedReply),
      createdAt: new Date(row.createdAt),
    })),
    ...countedTotal(Number(total), ceiling),
  }
}

export async function findsAnnotationOnSuperseded(reach: SearchReach, query: AnnotationQuery): Promise<boolean> {
  if (query.statuses.length === 0) return false
  const older = { ...query, documents: supersededOnly({ ...query.documents, text: null }) }
  const rows = await withTenant({ organizationId: reach.organizationId }, () =>
    getDb()
      .select({ id: documentAnnotations.id })
      .from(documentAnnotations)
      .innerJoin(documents, eq(documents.id, documentAnnotations.documentId))
      .leftJoin(documentSearchFacets, eq(documentSearchFacets.documentId, documents.id))
      .where(annotationWhere(reach, older))
      .limit(1)
  )
  return rows.length > 0
}

export interface FolderSearchRow {
  id: string
  name: string
  description: string | null
  scope: SearchShelf
  projectId: string | null
  projectName: string | null
}

export function folderReachWhere(reach: SearchReach): SQL {
  const projectIds = reach.projects.map((reached) => reached.project.id)
  const hidden = reachHiddenFolderIds(reach)
  const shelves = or(
    projectIds.length > 0
      ? and(eq(projectFolders.scope, 'project'), inArray(projectFolders.projectId, projectIds))
      : undefined,
    reach.officeShelf ? eq(projectFolders.scope, 'office_shelf') : undefined,
    reach.personal
      ? and(eq(projectFolders.scope, 'personal'), eq(projectFolders.ownerUserId, reach.personal.userId))
      : undefined
  )
  return and(
    eq(projectFolders.organizationId, reach.organizationId),
    isNull(projectFolders.deletedAt),
    shelves ?? sql`false`,
    hidden.length > 0 ? notInArray(projectFolders.id, hidden) : undefined,
    reach.folderIds
      ? reach.folderIds.length > 0
        ? inArray(projectFolders.id, [...reach.folderIds])
        : sql`false`
      : undefined
  ) as SQL
}

export async function searchFolderRows(
  reach: SearchReach,
  text: string,
  page: ProviderPage
): Promise<{ rows: FolderSearchRow[] } & CountedTotal> {
  const { limit, offset } = bounded(page)
  const ceiling = countCeiling({ limit, offset })
  const db = getDb()
  const pattern = likeContains(text)
  const where = and(
    folderReachWhere(reach),
    or(
      sql`${projectFolders.name} ILIKE ${pattern}`,
      sql`${projectFolders.description} ILIKE ${pattern}`
    )
  )
  const capped = db
    .select({ one: sql`1` })
    .from(projectFolders)
    .where(where)
    .limit(ceiling)
    .as('capped')
  const [rows, [{ total }]] = await withTenant({ organizationId: reach.organizationId }, () =>
    Promise.all([
      db
        .select({
          id: projectFolders.id,
          name: projectFolders.name,
          description: projectFolders.description,
          scope: projectFolders.scope,
          projectId: projectFolders.projectId,
          projectName: projects.name,
        })
        .from(projectFolders)
        .leftJoin(projects, eq(projects.id, projectFolders.projectId))
        .where(where)
        .orderBy(...nearFirst(projectFolders.projectId, page), asc(sql`lower(${projectFolders.name})`), asc(projectFolders.id))
        .limit(limit)
        .offset(offset),
      db.select({ total: sql<number>`count(*)` }).from(capped),
    ])
  )
  return {
    rows: rows.map((row) => ({
      ...row,
      scope: searchShelfOf(row.scope),
    })),
    ...countedTotal(Number(total), ceiling),
  }
}

export interface ConversationReach {
  projectIds: readonly string[]
  withoutContainer: boolean
}

export interface ConversationSearchRow {
  id: string
  projectId: string | null
  title: string | null
  updatedAt: Date
  createdBy: string
  personalShelfUsedAt: Date | null
  connectorsUsedAt: Date | null
  matchedMessage: string | null
}

const MESSAGE_TERM_MIN = 3

function matchingMessage(text: string): SQL<string | null> {
  if (text.length < MESSAGE_TERM_MIN) return sql<string | null>`null::text`
  return sql<string | null>`(
    select ${messages.content} from ${messages}
    where ${messages.conversationId} = ${conversations.id}
      and ${messages.organizationId} = ${conversations.organizationId}
      and ${messages.role} in ('user', 'assistant')
      and ${messages.content} ILIKE ${likeContains(text)}
    order by ${messages.receivedSeq} desc
    limit 1
  )`
}

export async function searchConversationRows(
  organizationId: string,
  userId: string,
  where: ConversationReach,
  text: string,
  tagKeys: readonly string[]
): Promise<ConversationSearchRow[]> {
  if (where.projectIds.length === 0 && !where.withoutContainer) return []
  const byTitle = sql<boolean>`coalesce(${conversations.title} ILIKE ${likeContains(text)}, false)`
  const message = matchingMessage(text)
  const rows = await withTenant({ organizationId, userId }, () =>
    getDb()
      .select({
        matchedMessage: sql<string | null>`case when ${byTitle} then null else ${message} end`,
        id: conversations.id,
        projectId: conversations.projectId,
        title: conversations.title,
        updatedAt: conversations.updatedAt,
        createdBy: conversations.createdBy,
        personalShelfUsedAt: conversations.personalShelfUsedAt,
        connectorsUsedAt: conversations.connectorsUsedAt,
      })
      .from(conversations)
      .where(
        and(
          visibleConversationsWhere(organizationId, userId, where),
          isNull(conversations.deletedAt),
          or(
            byTitle,
            sql`${message} is not null`,
            tagKeys.length > 0
              ? sql`${conversations.tags} && ARRAY[${sql.join(
                  tagKeys.map((key) => sql`${key}`),
                  sql`, `
                )}]::text[]`
              : undefined
          )
        )
      )
      .orderBy(desc(byTitle), desc(conversations.updatedAt), desc(conversations.id))
      .limit(SEARCH_TOTAL_CAP)
  )
  return rows.map((row) => ({ ...row, updatedAt: new Date(row.updatedAt) }))
}
