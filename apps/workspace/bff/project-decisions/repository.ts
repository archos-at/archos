import 'server-only'
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, max, ne, or, sql, type SQL } from 'drizzle-orm'
import type { OffsetPage } from '@/lib/api/offset-page'
import { getDb } from '@/lib/db'
import { isNotTrue } from '@/lib/db/predicates'
import type { DbTransaction } from '@/lib/db/executor'
import {
  projectDecisionEvents,
  projectDecisionReplacements,
  projectDecisions,
  projectDecisionSources,
  type DecisionBefore,
  type ProjectDecisionEventRow,
  type ProjectDecisionRow,
  type ProjectDecisionSourceRow,
} from '@/lib/db/schema/project-decisions'
import { projects } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { lowerLikeJs } from '@/lib/text/sql-case'
import { arrayLiteral } from '@/lib/projects/memory-scope'
import type { Holding } from './alongside'
import type { DecisionFolder } from './wire'
import { MAX_DECISION_DOCUMENTS, MAX_DECISIONS_PER_PROJECT, type DecisionAct, type DecisionSource, type DecisionStanding, type DecisionStatus } from './vocabulary'

export class TooManyDecisionsError extends Error {}
export class NothingToReplaceError extends Error {}
export class ReplacementCircleError extends Error {}
export class CoversMoreError extends Error {}
export class DecisionIdTakenError extends Error {}
export class FolderTakenError extends Error {
  constructor(readonly folder: string) {
    super(`The folder ${folder} exists.`)
  }
}
export class NothingToTakeOffError extends Error {}
export class TooManyDocumentsError extends Error {}

export interface DecisionScope {
  readonly organizationId: string
  readonly projectId: string
}

export interface DecisionReader {
  /** Null: anybody in the project, so nothing internal. */
  readonly userId: string | null
  readonly leads: boolean
}

export interface DecisionActor {
  readonly userId: string
  readonly source: DecisionSource
}

export type NewDecision = Omit<ProjectDecisionRow, 'id' | 'number' | 'revision' | 'remindedAt' | 'createdAt' | 'updatedAt'> & { id?: string }
export type NewDecisionSource = Pick<ProjectDecisionSourceRow, 'label' | 'quote' | 'documentId' | 'documentName' | 'documentKind' | 'contentHash'>
export interface AttachedChange {
  readonly add: readonly NewDecisionSource[]
  readonly takeOff: readonly string[]
}
export type DecisionChanges = Partial<
  Pick<
    ProjectDecisionRow,
    | 'statement' | 'question' | 'folder' | 'appliesTo' | 'status' | 'decidedByUserId' | 'decidedByName' | 'decidedOn'
    | 'reason' | 'askedUserId' | 'confirmedBy' | 'confirmedAt'
  >
>

const within = ({ organizationId, projectId }: DecisionScope) =>
  and(eq(projectDecisions.organizationId, organizationId), eq(projectDecisions.projectId, projectId))!

const namedIn = (userId: string | null): SQL =>
  userId === null ? sql`false` : sql`${userId} IN (${projectDecisions.createdBy}, coalesce(${projectDecisions.askedUserId}, ''), coalesce(${projectDecisions.decidedByUserId}, ''), coalesce(${projectDecisions.confirmedBy}, ''))`

/** Whoever a decision names reads it: nobody is asked about a sentence they cannot see. */
const readsInternal = (reader: DecisionReader): SQL =>
  or(eq(projectDecisions.internal, false), namedIn(reader.userId))!

const readableBy = (reader: DecisionReader): SQL =>
  and(readsInternal(reader), reader.leads ? undefined : or(ne(projectDecisions.status, 'not_decided'), namedIn(reader.userId)))!

/** True of a confirmed decision whose place a newer confirmed one took. */
export const isReplaced = sql<boolean>`(${projectDecisions.status} = 'confirmed' AND EXISTS (
  SELECT 1 FROM project_decision_replacements r JOIN project_decisions newer ON newer.id = r.decision_id
  WHERE r.replaces_id = ${projectDecisions.id} AND newer.status = 'confirmed'))`

export type StandingDecision = ProjectDecisionRow & { standing: DecisionStanding }

const selected = { row: projectDecisions, replaced: isReplaced }
const standing = ({ row, replaced }: { row: ProjectDecisionRow; replaced: boolean }): StandingDecision => ({
  ...row,
  standing: replaced ? 'replaced' : row.status,
})

export const ofStanding = (wanted: DecisionStanding): SQL =>
  wanted === 'replaced'
    ? isReplaced
    : wanted === 'confirmed'
      ? and(eq(projectDecisions.status, 'confirmed'), isNotTrue(isReplaced))!
      : eq(projectDecisions.status, wanted)

const lockLog = (tx: DbTransaction, projectId: string) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`project_decisions:${projectId}`}, 0))`)

const writeEvent = (tx: DbTransaction, row: ProjectDecisionRow, act: DecisionAct, actor: DecisionActor, before: DecisionBefore = {}) =>
  tx.insert(projectDecisionEvents).values({
    organizationId: row.organizationId,
    decisionId: row.id,
    revision: row.revision,
    act,
    actorUserId: actor.userId,
    decisionSource: actor.source,
    before,
  })

/** A replaced decision this reader may not read stays: they were never shown it, so leaving it out says nothing. */
async function setReplacedIn(
  tx: DbTransaction,
  scope: DecisionScope,
  decisionId: string,
  next: { replaces: readonly string[]; reader: DecisionReader } | null
): Promise<string[]> {
  const links = await tx
    .select({ id: projectDecisionReplacements.replacesId })
    .from(projectDecisionReplacements)
    .where(and(eq(projectDecisionReplacements.organizationId, scope.organizationId), eq(projectDecisionReplacements.decisionId, decisionId)))
  const earlier = links.map((link) => link.id)
  await tx
    .delete(projectDecisionReplacements)
    .where(
      and(
        eq(projectDecisionReplacements.organizationId, scope.organizationId),
        eq(projectDecisionReplacements.decisionId, decisionId),
        next === null
          ? undefined
          : inArray(
              projectDecisionReplacements.replacesId,
              tx.select({ id: projectDecisions.id }).from(projectDecisions).where(and(within(scope), readableBy(next.reader)))
            )
      )
    )
  if (next === null || next.replaces.length === 0) return earlier
  const { replaces: ids, reader } = next
  const found = await tx
    .select({ id: projectDecisions.id })
    .from(projectDecisions)
    .where(and(within(scope), inArray(projectDecisions.id, ids), eq(projectDecisions.status, 'confirmed'), readableBy(reader)))
  if (found.length !== new Set(ids).size || ids.includes(decisionId)) throw new NothingToReplaceError()
  const [circle] = await tx.execute<{ found: boolean }>(sql`
    WITH RECURSIVE earlier AS (
      SELECT replaces_id FROM project_decision_replacements WHERE decision_id = ANY(${arrayLiteral(ids)}::uuid[])
      UNION SELECT r.replaces_id FROM project_decision_replacements r JOIN earlier ON r.decision_id = earlier.replaces_id
    ) SELECT EXISTS (SELECT 1 FROM earlier WHERE replaces_id = ${decisionId}::uuid) AS found`)
  if (circle?.found) throw new ReplacementCircleError()
  await tx
    .insert(projectDecisionReplacements)
    .values(ids.map((replacesId) => ({ ...scope, decisionId, replacesId })))
  return earlier
}

/**
 * One about a part would end what goes on holding for the rest, so it replaces only one about that same part. Asked again when
 * either changes what it applies to and when the newer one is confirmed.
 */
async function requireSameReach(tx: DbTransaction, { organizationId }: DecisionScope, decisionId: string): Promise<void> {
  const [wider] = await tx.execute<{ found: boolean }>(sql`SELECT EXISTS (
    SELECT 1 FROM project_decision_replacements r
    JOIN project_decisions newer ON newer.id = r.decision_id AND newer.applies_to IS NOT NULL
    JOIN project_decisions older ON older.id = r.replaces_id
    WHERE r.organization_id = ${organizationId} AND CASE newer.status
        WHEN 'confirmed' THEN ${decisionId}::uuid IN (r.decision_id, r.replaces_id)
        WHEN 'unconfirmed' THEN r.decision_id = ${decisionId}::uuid ELSE false END
      AND lower(older.applies_to) IS DISTINCT FROM lower(newer.applies_to)) AS found`)
  if (wider?.found) throw new CoversMoreError()
}

/** Taking a document off hides it from now on; the row stays, so the history can still name it. */
async function setAttachedIn(tx: DbTransaction, row: ProjectDecisionRow, by: string, { add, takeOff }: AttachedChange): Promise<void> {
  const own = and(eq(projectDecisionSources.organizationId, row.organizationId), eq(projectDecisionSources.decisionId, row.id), isNull(projectDecisionSources.removedRevision))
  if (takeOff.length > 0) {
    const taken = await tx
      .update(projectDecisionSources)
      .set({ removedRevision: row.revision })
      .where(and(own, inArray(projectDecisionSources.id, [...takeOff]), isNotNull(projectDecisionSources.documentName), isNull(projectDecisionSources.quote)))
      .returning({ id: projectDecisionSources.id })
    if (taken.length !== new Set(takeOff).size) throw new NothingToTakeOffError()
  }
  if (add.length === 0) return
  await tx
    .insert(projectDecisionSources)
    .values(add.map((source) => ({ ...source, organizationId: row.organizationId, decisionId: row.id, addedBy: by, addedRevision: row.revision })))
  const [held] = await tx.select({ total: count() }).from(projectDecisionSources).where(and(own, isNotNull(projectDecisionSources.documentName)))
  if (Number(held?.total ?? 0) > MAX_DECISION_DOCUMENTS) throw new TooManyDocumentsError()
}

/** The first sending already recorded it. An id somebody else used, or used for another sentence, is no repeat. */
function sameRecording(earlier: ProjectDecisionRow, values: NewDecision): ProjectDecisionRow {
  const same = earlier.projectId === values.projectId && earlier.createdBy === values.createdBy && earlier.statement === values.statement
  if (!same) throw new DecisionIdTakenError()
  return earlier
}

const NAMES = { folder: projectDecisions.folder, appliesTo: projectDecisions.appliesTo } as const
type Named = keyof typeof NAMES

/** One spelling for a name the project uses already, as far as this reader reads it. Asked while the log is locked, so two at once agree. */
async function spelledAsKnown(tx: DbTransaction, scope: DecisionScope, reader: DecisionReader, field: Named, name: string, besides: string | null = null): Promise<string | undefined> {
  const [known] = await tx
    .select({ name: NAMES[field] })
    .from(projectDecisions)
    .where(
      and(
        within(scope),
        readableBy(reader),
        eq(lowerLikeJs(sql`${NAMES[field]}`), name.toLowerCase()),
        ne(projectDecisions.status, 'not_decided'),
        besides === null ? undefined : ne(NAMES[field], besides)
      )
    )
    .orderBy(asc(projectDecisions.number))
    .limit(1)
  return known?.name ?? undefined
}

async function inKnownSpelling<T extends Partial<Record<Named, string | null>>>(tx: DbTransaction, scope: DecisionScope, reader: DecisionReader, values: T): Promise<T> {
  const spelled = { ...values }
  for (const field of Object.keys(NAMES) as Named[]) {
    const name = values[field]
    if (name) spelled[field] = ((await spelledAsKnown(tx, scope, reader, field, name)) ?? name) as T[Named]
  }
  return spelled
}

export async function insertDecision(
  values: NewDecision,
  { sources, replaces, reader, actor }: { sources: readonly NewDecisionSource[]; replaces: readonly string[]; reader: DecisionReader; actor: DecisionActor }
): Promise<{ row: ProjectDecisionRow; repeated: boolean }> {
  const scope = { organizationId: values.organizationId, projectId: values.projectId }
  return withTenant({ organizationId: scope.organizationId }, () =>
    getDb().transaction(async (tx) => {
      await lockLog(tx, scope.projectId)
      if (values.id) {
        const [earlier] = await tx.select().from(projectDecisions).where(eq(projectDecisions.id, values.id)).limit(1)
        if (earlier) return { row: sameRecording(earlier, values), repeated: true }
      }
      const [taken] = await tx.select({ highest: max(projectDecisions.number), total: count() }).from(projectDecisions).where(within(scope))
      if (Number(taken?.total ?? 0) >= MAX_DECISIONS_PER_PROJECT) throw new TooManyDecisionsError()
      const [row] = await tx
        .insert(projectDecisions)
        .values({ ...(await inKnownSpelling(tx, scope, reader, values)), number: Number(taken?.highest ?? 0) + 1 })
        .returning()
      if (replaces.length > 0) {
        await setReplacedIn(tx, scope, row.id, { replaces, reader })
        await requireSameReach(tx, scope, row.id)
      }
      await writeEvent(tx, row, 'recorded', actor)
      await setAttachedIn(tx, row, actor.userId, { add: sources, takeOff: [] })
      return { row, repeated: false }
    })
  )
}

const asText = (value: unknown): string | null =>
  value === null || value === undefined ? null : value instanceof Date ? value.toISOString() : String(value)

/** Null when the decision is no longer at the revision it was read at. */
export async function changeDecision(
  existing: ProjectDecisionRow,
  act: DecisionAct,
  actor: DecisionActor,
  asked: DecisionChanges,
  { replaced, attached, reader }: { replaced?: { replaces: readonly string[]; reader: DecisionReader } | 'nothing-any-more'; attached?: AttachedChange; reader?: DecisionReader } = {}
): Promise<boolean> {
  const { organizationId, projectId, id, revision } = existing
  const scope = { organizationId, projectId }
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const reaches = replaced !== undefined || asked.appliesTo !== undefined || asked.status === 'confirmed'
      if (reaches || asked.folder !== undefined) await lockLog(tx, projectId)
      const changes = reader ? await inKnownSpelling(tx, scope, reader, asked) : asked
      const fields = Object.fromEntries(
        (Object.keys(changes) as (keyof DecisionChanges)[]).flatMap((key) => (asText(existing[key]) === asText(changes[key]) ? [] : [[key, asText(existing[key])]]))
      )
      const [row] = await tx
        .update(projectDecisions)
        .set({ ...changes, ...(changes.askedUserId !== undefined && { remindedAt: null }), revision: revision + 1, updatedAt: sql`now()` })
        .where(and(within(scope), eq(projectDecisions.id, id), eq(projectDecisions.revision, revision)))
        .returning()
      if (!row) return false
      const earlier = replaced && (await setReplacedIn(tx, scope, id, replaced === 'nothing-any-more' ? null : replaced))
      if (reaches) await requireSameReach(tx, scope, id)
      await writeEvent(tx, row, act, actor, { ...(Object.keys(fields).length > 0 && { fields }), ...(earlier && { replaces: earlier }) })
      if (attached) await setAttachedIn(tx, row, actor.userId, attached)
      return true
    })
  )
}

export interface DecisionFilter {
  readonly standing?: DecisionStanding
  readonly folder?: string
  /** Every one of these words stands somewhere in the decision, also inside a longer word. */
  readonly words?: string
  readonly askedUserId?: string
}

const MAX_SOUGHT_WORDS = 10
const holdsWords = (words: string): SQL | undefined => {
  const text = lowerLikeJs(sql`concat_ws(' ', ${projectDecisions.statement}, ${projectDecisions.question}, ${projectDecisions.reason}, ${projectDecisions.folder}, ${projectDecisions.appliesTo}, ${projectDecisions.decidedByName})`)
  return and(...words.split(/\s+/).filter(Boolean).slice(0, MAX_SOUGHT_WORDS).map((word) => sql`position(${word.toLowerCase()} in ${text}) > 0`))
}

export async function listDecisionRows(scope: DecisionScope, reader: DecisionReader, filter: DecisionFilter, page: OffsetPage): Promise<StandingDecision[]> {
  const rows = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select(selected)
      .from(projectDecisions)
      .where(
        and(
          within(scope),
          readableBy(reader),
          filter.standing ? ofStanding(filter.standing) : undefined,
          filter.folder === undefined ? undefined : eq(projectDecisions.folder, filter.folder),
          filter.words ? holdsWords(filter.words) : undefined,
          filter.askedUserId ? and(eq(projectDecisions.askedUserId, filter.askedUserId), eq(projectDecisions.status, 'unconfirmed')) : undefined
        )
      )
      .orderBy(sql`coalesce(${projectDecisions.decidedOn}, ${projectDecisions.createdAt}::date) DESC`, desc(projectDecisions.number))
      .limit(page.limit + 1)
      .offset(page.offset)
  )
  return rows.map(standing)
}

export interface SoughtDecisions {
  readonly organizationId: string
  readonly projectIds: readonly string[]
  readonly nearProjectId?: string
  readonly words: string
}

/** Across projects, what holds before what waits or is over. What was never decided is not sought. */
export async function seekDecisions(
  { organizationId, projectIds, nearProjectId, words }: SoughtDecisions,
  reader: DecisionReader,
  page: OffsetPage
): Promise<{ rows: (StandingDecision & { projectName: string })[]; total: number }> {
  const sought = holdsWords(words)
  if (projectIds.length === 0 || !sought) return { rows: [], total: 0 }
  const where = and(
    eq(projectDecisions.organizationId, organizationId),
    inArray(projectDecisions.projectId, [...projectIds]),
    ne(projectDecisions.status, 'not_decided'),
    readableBy(reader),
    sought
  )
  const [rows, [counted]] = await withTenant({ organizationId }, () =>
    Promise.all([
      getDb()
        .select({ ...selected, projectName: projects.name })
        .from(projectDecisions)
        .innerJoin(projects, eq(projects.id, projectDecisions.projectId))
        .where(where)
        .orderBy(
          ...(nearProjectId ? [sql`${projectDecisions.projectId} <> ${nearProjectId}::uuid`] : []),
          sql`(${projectDecisions.status} <> 'confirmed' OR ${isReplaced})`,
          sql`coalesce(${projectDecisions.decidedOn}, ${projectDecisions.createdAt}::date) DESC`,
          asc(projectDecisions.id)
        )
        .limit(page.limit)
        .offset(page.offset),
      getDb().select({ total: count() }).from(projectDecisions).where(where),
    ])
  )
  return { rows: rows.map(({ projectName, ...row }) => ({ ...standing(row), projectName })), total: Number(counted?.total ?? 0) }
}

export async function findDecision(scope: DecisionScope, decisionId: string, reader: DecisionReader): Promise<StandingDecision | null> {
  const [found] = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select(selected)
      .from(projectDecisions)
      .where(and(within(scope), eq(projectDecisions.id, decisionId), readableBy(reader)))
      .limit(1)
  )
  return found ? standing(found) : null
}

export interface ReplacementLink {
  decisionId: string
  replacesId: string
}
export interface LinkedRow {
  id: string
  number: number
  statement: string
  status: DecisionStatus
  confirmed: boolean
  readable: boolean
}

export async function linkedDecisions(scope: DecisionScope, ids: readonly string[], reader: DecisionReader): Promise<Map<string, LinkedRow>> {
  if (ids.length === 0) return new Map()
  const rows = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({
        id: projectDecisions.id,
        number: projectDecisions.number,
        statement: projectDecisions.statement,
        status: projectDecisions.status,
        confirmed: sql<boolean>`${projectDecisions.status} = 'confirmed'`,
        readable: sql<boolean>`${readableBy(reader)}`,
      })
      .from(projectDecisions)
      .where(and(within(scope), inArray(projectDecisions.id, [...ids])))
  )
  return new Map(rows.map((row) => [row.id, row]))
}

export async function replacementsAround(
  scope: DecisionScope,
  decisionIds: readonly string[],
  reader: DecisionReader
): Promise<{ links: ReplacementLink[]; linked: Map<string, LinkedRow> }> {
  if (decisionIds.length === 0) return { links: [], linked: new Map() }
  const table = projectDecisionReplacements
  return withTenant({ organizationId: scope.organizationId }, async () => {
    const links = await getDb()
      .select({ decisionId: table.decisionId, replacesId: table.replacesId })
      .from(table)
      .where(
        and(
          eq(table.organizationId, scope.organizationId),
          eq(table.projectId, scope.projectId),
          or(inArray(table.decisionId, [...decisionIds]), inArray(table.replacesId, [...decisionIds]))
        )
      )
    const ids = [...new Set(links.flatMap((link) => [link.decisionId, link.replacesId]))]
    if (ids.length === 0) return { links, linked: new Map() }
    const linked = await linkedDecisions(scope, ids, reader)
    const told = links.filter(({ decisionId, replacesId }) => {
      const newer = linked.get(decisionId)
      if (!newer || decisionIds.includes(decisionId)) return linked.has(replacesId)
      return newer.status !== 'not_decided' && (newer.confirmed || newer.readable)
    })
    return { links: told, linked }
  })
}

export interface NameCount {
  name: string
  count: number
}
const MAX_NAMES = 200
/** `not_decided` ones count for nothing: nobody sorts what was never decided. */
async function countNames(organizationId: string, column: typeof projectDecisions.folder | typeof projectDecisions.appliesTo, where: SQL): Promise<NameCount[]> {
  const name = sql<string>`${column}`
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ name, count: count() })
      .from(projectDecisions)
      .where(and(eq(projectDecisions.organizationId, organizationId), where, isNotNull(column), ne(projectDecisions.status, 'not_decided')))
      .groupBy(name)
      .orderBy(desc(count()), asc(name))
      .limit(MAX_NAMES)
  )
  return rows.map((row) => ({ name: row.name, count: Number(row.count) }))
}

export const countParts = (scope: DecisionScope, reader: DecisionReader): Promise<NameCount[]> =>
  countNames(scope.organizationId, projectDecisions.appliesTo, and(within(scope), readableBy(reader))!)
/** Never from an internal decision: the name of its folder can already give something away. */
export const countFoldersAcross = async (organizationId: string, projectIds: readonly string[]): Promise<NameCount[]> =>
  projectIds.length === 0 ? [] : countNames(organizationId, projectDecisions.folder, and(inArray(projectDecisions.projectId, [...projectIds]), eq(projectDecisions.internal, false))!)

/**
 * The whole project moves at once, each decision with an entry of its own in its history. An internal one this reader
 * may not read moves along with a named folder, since it would otherwise keep the old one; out of none it stays. Answers how many they see.
 */
export async function moveFolder(
  scope: DecisionScope,
  reader: DecisionReader,
  actor: DecisionActor,
  { from, to: name, join }: { from: string | null; to: string | null; join?: boolean }
): Promise<number> {
  return withTenant({ organizationId: scope.organizationId }, () =>
    getDb().transaction(async (tx) => {
      await lockLog(tx, scope.projectId)
      const taken = name === null ? undefined : await spelledAsKnown(tx, scope, reader, 'folder', name, from)
      if (taken !== undefined && !join) throw new FolderTakenError(taken)
      const to = taken ?? name
      const moved = await tx
        .update(projectDecisions)
        .set({ folder: to, revision: sql`${projectDecisions.revision} + 1`, updatedAt: sql`now()` })
        .where(and(within(scope), from === null ? and(isNull(projectDecisions.folder), readableBy(reader)) : eq(projectDecisions.folder, from)))
        .returning({ id: projectDecisions.id, revision: projectDecisions.revision, seen: sql<boolean>`${readableBy(reader)}` })
      if (moved.length === 0) return 0
      await tx.insert(projectDecisionEvents).values(
        moved.map(({ id, revision }) => ({
          organizationId: scope.organizationId,
          decisionId: id,
          revision,
          act: 'corrected' as const,
          actorUserId: actor.userId,
          decisionSource: actor.source,
          before: { fields: { folder: from } },
        }))
      )
      return moved.filter((row) => row.seen).length
    })
  )
}

const inStanding = (wanted: DecisionStanding) => sql<number>`count(*) FILTER (WHERE ${ofStanding(wanted)})::int`
const inEachStanding = { holds: inStanding('confirmed'), unconfirmed: inStanding('unconfirmed'), open: inStanding('open'), replaced: inStanding('replaced') }

export async function countDecisions(scope: DecisionScope, reader: DecisionReader): Promise<Omit<DecisionFolder, 'name'>> {
  const [counted] = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb().select(inEachStanding).from(projectDecisions).where(and(within(scope), readableBy(reader)))
  )
  return counted
}

/** A folder is there for this reader as long as they read something in it, by name. */
export async function listDecisionFolders(scope: DecisionScope, reader: DecisionReader): Promise<DecisionFolder[]> {
  const rows = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({
        name: sql<string>`${projectDecisions.folder}`,
        ...inEachStanding,
      })
      .from(projectDecisions)
      .where(and(within(scope), isNotNull(projectDecisions.folder), readableBy(reader)))
      .groupBy(projectDecisions.folder)
  )
  return rows.filter((row) => row.holds + row.unconfirmed + row.open + row.replaced > 0).sort((a, b) => a.name.localeCompare(b.name, 'de'))
}

/** What holds in the project, as far as this reader reads it, to lay beside what waits. */
export async function listHolding(scope: DecisionScope, reader: DecisionReader): Promise<Holding[]> {
  return withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({ id: projectDecisions.id, number: projectDecisions.number, statement: projectDecisions.statement, folder: projectDecisions.folder, appliesTo: projectDecisions.appliesTo })
      .from(projectDecisions)
      .where(and(within(scope), readableBy(reader), ofStanding('confirmed')))
  )
}

export type AwaitedDecision = Pick<ProjectDecisionRow, 'id' | 'projectId' | 'number' | 'folder' | 'statement' | 'createdAt' | 'remindedAt'> & { askedUserId: string }

const MOST_AWAITED = 200
/** What this person wrote down and somebody else has yet to confirm, the longest wait first. */
export async function listAwaitedOf(organizationId: string, authorId: string): Promise<AwaitedDecision[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: projectDecisions.id,
        projectId: projectDecisions.projectId,
        number: projectDecisions.number,
        folder: projectDecisions.folder,
        statement: projectDecisions.statement,
        askedUserId: sql<string>`${projectDecisions.askedUserId}`,
        createdAt: projectDecisions.createdAt,
        remindedAt: projectDecisions.remindedAt,
      })
      .from(projectDecisions)
      .innerJoin(projects, eq(projects.id, projectDecisions.projectId))
      .where(
        and(
          eq(projectDecisions.organizationId, organizationId),
          eq(projectDecisions.createdBy, authorId),
          eq(projectDecisions.status, 'unconfirmed'),
          ne(projectDecisions.askedUserId, authorId),
          ne(projects.status, 'closed')
        )
      )
      .orderBy(asc(projectDecisions.createdAt))
      .limit(MOST_AWAITED)
  )
}

export async function projectOfDecision(organizationId: string, decisionId: string): Promise<string | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ projectId: projectDecisions.projectId })
      .from(projectDecisions)
      .where(and(eq(projectDecisions.organizationId, organizationId), eq(projectDecisions.id, decisionId)))
  )
  return row?.projectId ?? null
}

/** False when somebody already did today, or it no longer waits for that person. A reminder is no change to the decision, so its revision stays. */
export async function markReminded({ organizationId, projectId, id, askedUserId }: ProjectDecisionRow, today: string, timeZone: string): Promise<boolean> {
  const marked = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectDecisions)
      .set({ remindedAt: sql`now()` })
      .where(
        and(
          within({ organizationId, projectId }),
          eq(projectDecisions.id, id),
          eq(projectDecisions.status, 'unconfirmed'),
          sql`${projectDecisions.askedUserId} IS NOT DISTINCT FROM ${askedUserId}`,
          sql`(${projectDecisions.remindedAt} AT TIME ZONE ${timeZone})::date IS DISTINCT FROM ${today}::date`
        )
      )
      .returning({ id: projectDecisions.id })
  )
  return marked.length > 0
}

export interface WaitingDecisions {
  readonly waiting: number
  readonly newest: Pick<ProjectDecisionRow, 'statement' | 'internal'> | null
}

export async function waitingDecisionsOf(scope: DecisionScope, userId: string): Promise<WaitingDecisions> {
  const rows = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({ statement: projectDecisions.statement, internal: projectDecisions.internal, waiting: sql<number>`count(*) over ()` })
      .from(projectDecisions)
      .where(and(within(scope), eq(projectDecisions.askedUserId, userId), eq(projectDecisions.status, 'unconfirmed')))
      .orderBy(desc(projectDecisions.number))
      .limit(1)
  )
  return { waiting: Number(rows[0]?.waiting ?? 0), newest: rows[0] ?? null }
}

/** Oldest first; of a very long history the newest 200. */
export async function listDecisionEvents(organizationId: string, decisionId: string): Promise<ProjectDecisionEventRow[]> {
  const newestFirst = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(projectDecisionEvents)
      .where(and(eq(projectDecisionEvents.organizationId, organizationId), eq(projectDecisionEvents.decisionId, decisionId)))
      .orderBy(desc(projectDecisionEvents.revision))
      .limit(200)
  )
  return newestFirst.reverse()
}
