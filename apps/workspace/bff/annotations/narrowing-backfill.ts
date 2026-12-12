import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { captureServer } from '@/lib/analytics/posthog-server'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { documentAnnotations, highestAnmerkungNumber, type DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import { MAX_CHANGES_PER_PAGE, revisionChanges } from '@/lib/db/schema/revision-changes'
import { revisionComparisons } from '@/lib/db/schema/revision-comparisons'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { markInboxItemsInertWithin, nudgeInbox } from '@/lib/inbox/service'
import { personLocale } from '@/lib/user-preferences/person-locale'
import { CHANGE_NUMBERS_FROM } from './anmerkung-numbers'
import { raiseNumberFloor } from './repository'
import { MARKS_SET_BY } from './attention'
import type { ChangeFacts } from './item-facts'
import type { KeptReading, PagePoint } from './measure-shapes'
import { foundTheItem, measuredText, movedChange, type ChangeRow, type MovedChange } from './narrowing-rows'

const PAGE = 100
const DEFAULT_DEADLINE_MS = 15 * 60 * 1000

export const NARROWING_GROUPS = [
  'changes_copied',
  'changes_linked',
  'changes_unplaced',
  'changes_kept_discussed',
  'changes_left_discussed',
  'measurements_converted',
  'proposals_converted',
  'inbox_inert',
  'waiting_on_wakes',
  'failed',
] as const
export type NarrowingGroup = (typeof NARROWING_GROUPS)[number]
export type NarrowingCounts = Record<NarrowingGroup, number>

export interface NarrowingResult {
  floors: number
  counts: NarrowingCounts
  complete: boolean
}

type Candidate = {
  id: string
  organization_id: string
  created_by: string
  kind: string
  shape: DocumentAnnotationRow['shape']
  status: string
  page: number
  x: number
  y: number
  w: number | null
  h: number | null
  points: PagePoint[] | null
  reading: KeptReading | null
  body: string
  change: ChangeFacts | null
  found_in: string | null
  found_at: number | null
  discussed: boolean
  copied: boolean
  waking: boolean
}

const noCounts = (): NarrowingCounts => Object.fromEntries(NARROWING_GROUPS.map((group) => [group, 0])) as NarrowingCounts

const inOrganization = (organizationId: string | undefined) => (organizationId ? sql`AND a.organization_id = ${organizationId}` : sql``)

async function writeFloors(organizationId: string | undefined): Promise<number> {
  const rows = await withPlatformAccess('narrow Anmerkungen: keep each document’s highest number before any row goes, across organizations', () =>
    getDb().execute(sql`
      INSERT INTO annotation_number_floors (document_id, organization_id, floor)
      SELECT a.document_id, a.organization_id, max(a.number)
      FROM document_annotations a WHERE a.number < ${CHANGE_NUMBERS_FROM} ${inOrganization(organizationId)}
      GROUP BY a.document_id, a.organization_id
      ON CONFLICT (document_id) DO UPDATE SET floor = EXCLUDED.floor, updated_at = now()
      WHERE annotation_number_floors.floor < EXCLUDED.floor
      RETURNING document_id`)
  )
  return rows.length
}

async function candidatePage(afterId: string | null, organizationId: string | undefined): Promise<Candidate[]> {
  const after = afterId ? sql`AND a.id > ${afterId}` : sql``
  const rows = await withPlatformAccess('narrow Anmerkungen: every change item and kept measurement still to move, across organizations', () =>
    getDb().execute<Candidate>(sql`
      SELECT * FROM (
        SELECT a.id, a.organization_id, a.created_by, a.kind, a.shape, a.status, a.page, a.x, a.y, a.w, a.h, a.points,
          a.reading, a.body, a.change, a.found_in, a.found_at,
          (EXISTS (SELECT 1 FROM document_annotation_replies r WHERE r.annotation_id = a.id)
            OR EXISTS (SELECT 1 FROM annotation_photos p WHERE p.annotation_id = a.id)
            OR EXISTS (SELECT 1 FROM mark_site_photos s WHERE s.annotation_id = a.id)
            OR EXISTS (SELECT 1 FROM review_meeting_records m WHERE m.annotation_id = a.id)
            OR EXISTS (SELECT 1 FROM document_annotations c WHERE c.carried_from_id = a.id)
            OR a.carried_from_id IS NOT NULL OR a.assignee_user_id IS NOT NULL OR a.due_on IS NOT NULL
            OR a.mentions <> '[]'::jsonb OR a.delegated_by IS NOT NULL
            OR a.shared_with NOT IN ('{}'::text[], '{*}'::text[])) AS discussed,
          EXISTS (SELECT 1 FROM revision_changes rc WHERE rc.from_annotation_id = a.id) AS copied,
          EXISTS (SELECT 1 FROM agent_wakes w WHERE w.annotation_id = a.id AND w.status IN ('queued', 'started')) AS waking
        FROM document_annotations a
        WHERE (a.kind = 'change' OR a.shape IN ('line', 'path', 'polygon')) ${after} ${inOrganization(organizationId)}
      ) candidate
      WHERE (kind = 'change' AND (NOT copied OR discussed))
         OR (kind <> 'change' AND (status IN ('open', 'proposed') OR discussed))
      ORDER BY id
      LIMIT ${PAGE}`)
  )
  return [...rows]
}

type Copy = 'changes_copied' | 'changes_linked' | 'changes_unplaced'

async function copyChange(tx: DbTransaction, row: Candidate, item: ChangeRow, moved: MovedChange | null): Promise<Copy> {
  if (!moved) return 'changes_unplaced'
  const [comparison] = await tx
    .select({ id: revisionComparisons.id })
    .from(revisionComparisons)
    .where(and(eq(revisionComparisons.id, moved.comparisonId), eq(revisionComparisons.organizationId, row.organization_id)))
    .for('update')
  if (!comparison) return 'changes_unplaced'
  const [found] = await tx
    .select({
      id: revisionChanges.id,
      from: revisionChanges.fromAnnotationId,
      newerBox: revisionChanges.newerBox,
      move: revisionChanges.move,
      figures: revisionChanges.figures,
    })
    .from(revisionChanges)
    .where(and(eq(revisionChanges.comparisonId, moved.comparisonId), eq(revisionChanges.foundAt, moved.foundAt)))
    .for('update')
  if (found && !found.from && foundTheItem(found, item)) {
    await tx.update(revisionChanges).set({ fromAnnotationId: row.id, updatedAt: new Date() }).where(eq(revisionChanges.id, found.id))
    return 'changes_linked'
  }
  const keptAt = MAX_CHANGES_PER_PAGE + moved.foundAt
  await tx.insert(revisionChanges).values({ ...moved, foundAt: keptAt, organizationId: row.organization_id, fromAnnotationId: row.id })
  return 'changes_copied'
}

async function keepAsDefect(tx: DbTransaction, row: Candidate): Promise<void> {
  const [kept] = await tx
    .update(documentAnnotations)
    .set({
      kind: 'defect',
      change: null,
      foundAt: null,
      acceptedBy: sql`coalesce(${documentAnnotations.acceptedBy}, ${documentAnnotations.createdBy})`,
      acceptedAt: sql`coalesce(${documentAnnotations.acceptedAt}, ${documentAnnotations.createdAt})`,
      updatedAt: new Date(),
    })
    .where(and(eq(documentAnnotations.id, row.id), eq(documentAnnotations.kind, 'change')))
    .returning({ documentId: documentAnnotations.documentId, number: documentAnnotations.number })
  if (kept && kept.number >= CHANGE_NUMBERS_FROM) await numberAsAnmerkung(tx, row, kept.documentId)
}

/** A change numbered apart that stays as an Anmerkung takes the document's next Anmerkung number. */
async function numberAsAnmerkung(tx: DbTransaction, row: Candidate, documentId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`document_annotations:${documentId}`}, 0))`)
  const [numbers] = await tx
    .select({ highest: highestAnmerkungNumber(documentId) })
    .from(documentAnnotations)
    .where(and(eq(documentAnnotations.organizationId, row.organization_id), eq(documentAnnotations.documentId, documentId)))
  const number = Number(numbers?.highest ?? 0) + 1
  await tx.update(documentAnnotations).set({ number }).where(eq(documentAnnotations.id, row.id))
  await raiseNumberFloor(tx, row.organization_id, documentId, number)
}

async function setRowsGoInert(tx: DbTransaction, row: Candidate): Promise<string[][]> {
  const told: string[][] = []
  for (const variant of MARKS_SET_BY) {
    const anchored = { organizationId: row.organization_id, types: ['annotation.activity' as const], anchorId: row.id, payloadHas: { variant } }
    told.push(await markInboxItemsInertWithin(tx, anchored))
  }
  return told
}

async function moveChange(row: Candidate, counts: NarrowingCounts): Promise<void> {
  const item: ChangeRow = { ...row, foundIn: row.found_in, foundAt: row.found_at }
  const moved = row.copied ? null : movedChange(item)
  const { copy, told } = await withTenant({ organizationId: row.organization_id }, () =>
    getDb().transaction(async (tx) => {
      const done = row.copied ? null : await copyChange(tx, row, item, moved)
      if (row.discussed && done !== 'changes_unplaced') await keepAsDefect(tx, row)
      const quiet = !row.discussed && done !== 'changes_unplaced'
      return { copy: done, told: quiet ? await setRowsGoInert(tx, row) : [] }
    })
  )
  if (row.discussed && copy === 'changes_unplaced') {
    counts.changes_left_discussed += 1
    return
  }
  if (copy) counts[copy] += 1
  if (row.discussed) counts.changes_kept_discussed += 1
  for (const recipients of told) counts.inbox_inert += await nudgeInbox(recipients)
}

type Wording = (row: Candidate) => Promise<{ word: string; locale: string }>

function wordingCache(): Wording {
  const seen = new Map<string, Promise<{ word: (shape: string) => string; locale: string }>>()
  return async (row) => {
    const key = `${row.organization_id}\n${row.created_by}`
    const known =
      seen.get(key) ??
      withTenant({ organizationId: row.organization_id }, () => personLocale({ userId: row.created_by, organizationId: row.organization_id })).then((locale) => {
        const t = translatorFor(filesCopy, locale, 'review.measure.shape')
        return { word: (shape: string) => t(shape), locale }
      })
    seen.set(key, known)
    const { word, locale } = await known
    return { word: word(row.shape), locale }
  }
}

async function convertMeasurement(row: Candidate, wording: Wording, counts: NarrowingCounts): Promise<void> {
  const { word, locale } = await wording(row)
  const body = measuredText(row, word, locale)
  if (body === row.body) return
  const changed = await withTenant({ organizationId: row.organization_id }, () =>
    getDb()
      .update(documentAnnotations)
      .set({ body, updatedAt: new Date() })
      .where(and(eq(documentAnnotations.id, row.id), eq(documentAnnotations.body, row.body)))
      .returning({ id: documentAnnotations.id })
  )
  if (changed.length > 0) counts[row.status === 'proposed' ? 'proposals_converted' : 'measurements_converted'] += 1
}

function report(byOrganization: Map<string, NarrowingCounts>, result: NarrowingResult): void {
  for (const [organizationId, counts] of byOrganization) {
    captureServer({ event: 'annotations_migrated', distinctId: null, organizationId, properties: { ...counts, complete: result.complete } })
  }
  // oxlint-disable-next-line no-console -- the run's one result line, for the operator and the Job's log
  console.log(`[narrow_annotations] ${JSON.stringify(result)}`)
}

export async function narrowAnnotations(options: { deadlineMs?: number; organizationId?: string } = {}): Promise<NarrowingResult> {
  const deadline = Date.now() + (options.deadlineMs ?? DEFAULT_DEADLINE_MS)
  const result: NarrowingResult = { floors: await writeFloors(options.organizationId), counts: noCounts(), complete: false }
  const byOrganization = new Map<string, NarrowingCounts>()
  const wording = wordingCache()
  let afterId: string | null = null
  while (Date.now() < deadline) {
    const page = await candidatePage(afterId, options.organizationId)
    for (const row of page) {
      const counts = byOrganization.get(row.organization_id) ?? noCounts()
      byOrganization.set(row.organization_id, counts)
      if (row.waking) counts.waiting_on_wakes += 1
      else await (row.kind === 'change' ? moveChange(row, counts) : convertMeasurement(row, wording, counts)).catch((error: unknown) => {
        counts.failed += 1
        console.error('[narrow_annotations] a row was not moved:', row.id, error)
      })
    }
    if (page.length < PAGE) {
      result.complete = true
      break
    }
    afterId = page[page.length - 1].id
  }
  for (const counts of byOrganization.values()) for (const group of NARROWING_GROUPS) result.counts[group] += counts[group]
  report(byOrganization, result)
  return result
}
