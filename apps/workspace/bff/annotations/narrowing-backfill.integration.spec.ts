/**
 * @vitest-environment node
 *
 * The narrowing backfill of ADR-0218 against a REAL Postgres through the restricted runtime role. `task db:test:rls`
 * (scripts/rls-test-db.sh) runs it with the other suites; it touches only its own organization.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_narrowing_${randomUUID()}`
const USER = `user_narrowing_${randomUUID()}`

describe('the narrowing suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('narrowing Anmerkungen to issues, against live Postgres', () => {
  let fixtures: typeof import('@/lib/bim/query.fixtures')
  let repo: typeof import('./repository')
  let backfill: typeof import('./narrowing-backfill')
  let comparisons: typeof import('@/lib/drawing-reviews/comparisons-repository')
  let comparisonId = ''
  let documentId = ''
  const ids: Record<string, string> = {}

  const change = (foundAt: number, body: string) => ({
    page: 1,
    shape: 'region' as const,
    x: 0.4,
    y: 0.4,
    w: 0.1,
    h: 0.05,
    kind: 'change' as const,
    body,
    basis: null,
    assigneeUserId: null,
    dueOn: null,
    change: { revision: 2, guard: 'dimension' as const, kind: 'value' as const, area: 'Flur', before: '80', after: '90' },
    foundAt,
  })
  const line = { page: 1, shape: 'line' as const, x: 0.1, y: 0.5, w: null, h: null, points: [[0.1, 0.5], [0.4, 0.5]] as [number, number][] }
  const kept = {
    ...line,
    kind: 'hint' as const,
    body: 'Strecke',
    basis: null,
    assigneeUserId: null,
    dueOn: null,
    reading: { value: 3.52, unit: 'm' as const, low: 3.5, high: 3.54, provenance: 'vector_verified' as const, scaleState: 'verified' as const },
  }
  const rows = <T extends Record<string, unknown>>(statement: ReturnType<typeof sql>) =>
    fixtures.platform<T>('read the narrowing fixture', statement).then((found) => Array.from(found))

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    fixtures = await import('@/lib/bim/query.fixtures')
    repo = await import('./repository')
    backfill = await import('./narrowing-backfill')
    comparisons = await import('@/lib/drawing-reviews/comparisons-repository')
    documentId = await fixtures.seedDocument(ORG, 'Grundriss EG Index B.pdf')
    const older = await fixtures.seedDocument(ORG, 'Grundriss EG Index A.pdf')
    const [comparison] = await rows<{ id: string }>(sql`
      INSERT INTO revision_comparisons (organization_id, document_id, older_document_id, page)
      VALUES (${ORG}, ${documentId}, ${older}, 1) RETURNING id`)
    comparisonId = comparison!.id
    await fixtures.platform(
      'the engine’s changes of the page: another change at the first item’s place, the fourth and fifth items’ own at theirs',
      sql`
        INSERT INTO revision_changes (organization_id, comparison_id, found_at, newer_box, kind, figures, words)
        VALUES (${ORG}, ${comparison!.id}, 0, '{"x": 0.7, "y": 0.2, "w": 0.05, "h": 0.05}'::jsonb, 'added', '[]'::jsonb, 'Wand neu'),
               (${ORG}, ${comparison!.id}, 3, '{"x": 0.4, "y": 0.4, "w": 0.1, "h": 0.05}'::jsonb, 'changed',
                '[{"kind": "changed", "before": "1,00", "after": "1,10"}]'::jsonb, 'Fenster 1,00 → 1,10 m'),
               (${ORG}, ${comparison!.id}, 4, '{"x": 0.4, "y": 0.4, "w": 0.1, "h": 0.05}'::jsonb, 'changed',
                '[{"kind": "changed", "before": "0,90", "after": "1,00"}]'::jsonb, 'Geländer 0,90 → 1,00 m')`
    )
    const base = { organizationId: ORG, documentId, versionId: null, createdBy: USER }
    const [untouched, discussed, unplaced, linked, discussedLinked] = await repo.insertDocumentAnnotations({
      ...base,
      authorKind: 'agent',
      marks: [
        { ...change(0, 'Tür 80 → 90 cm'), foundIn: comparison!.id },
        { ...change(1, 'Brüstung 90 → 100 cm'), foundIn: comparison!.id },
        { ...change(2, 'Fenster 1,20 → 1,40 m'), foundIn: null },
        { ...change(3, 'Fenster 1,00 → 1,10 m'), foundIn: comparison!.id },
        { ...change(4, 'Geländer 0,90 → 1,00 m'), foundIn: comparison!.id },
      ],
    })
    const [open, closed, issue] = await repo.insertDocumentAnnotations({
      ...base,
      authorKind: 'person',
      marks: [kept, { ...kept, body: 'Strecke' }, { page: 1, shape: 'point', x: 0.2, y: 0.2, w: null, h: null, kind: 'defect', body: 'Sockelleiste fehlt', basis: null, assigneeUserId: null, dueOn: null }],
    })
    for (const mark of [discussed, unplaced, discussedLinked]) {
      await repo.insertAnnotationReply({ organizationId: ORG, annotationId: mark!.id, authorKind: 'person', body: 'Ist so gewollt.', createdBy: USER })
    }
    await fixtures.platform(
      'close one kept measurement',
      sql`UPDATE document_annotations SET status = 'resolved', closed_by = ${USER}, closed_at = now() WHERE id = ${closed!.id}`
    )
    Object.assign(ids, {
      untouched: untouched!.id,
      discussed: discussed!.id,
      unplaced: unplaced!.id,
      linked: linked!.id,
      discussedLinked: discussedLinked!.id,
      open: open!.id,
      closed: closed!.id,
      issue: issue!.id,
    })
  }, 60_000)

  afterAll(async () => {
    if (!url) return
    await fixtures.platform('remove the narrowing fixture', sql`DELETE FROM documents WHERE organization_id = ${ORG}`)
  })

  it('links an item to the engine’s change of its own, copies the others past the engine’s places, keeps the discussed one as a defect, adds a measurement’s value to its text, and counts each group', async () => {
    const first = await backfill.narrowAnnotations({ organizationId: ORG })

    expect(first.complete).toBe(true)
    expect(first.floors).toBe(1)
    expect(first.counts).toMatchObject({
      changes_copied: 2,
      changes_linked: 2,
      changes_kept_discussed: 2,
      changes_left_discussed: 1,
      changes_unplaced: 0,
      measurements_converted: 1,
      failed: 0,
      waiting_on_wakes: 0,
    })
    const copied = await rows<{ found_at: number; from_annotation_id: string | null; words: string; kind: string; guard: string | null }>(
      sql`SELECT found_at, from_annotation_id, words, kind, guard FROM revision_changes WHERE organization_id = ${ORG} ORDER BY found_at`
    )
    expect(copied).toEqual([
      { found_at: 0, from_annotation_id: null, words: 'Wand neu', kind: 'added', guard: null },
      { found_at: 3, from_annotation_id: ids.linked, words: 'Fenster 1,00 → 1,10 m', kind: 'changed', guard: null },
      { found_at: 4, from_annotation_id: ids.discussedLinked, words: 'Geländer 0,90 → 1,00 m', kind: 'changed', guard: null },
      { found_at: 400, from_annotation_id: ids.untouched, words: 'Tür 80 → 90 cm', kind: 'changed', guard: 'dimension' },
      { found_at: 401, from_annotation_id: ids.discussed, words: 'Brüstung 90 → 100 cm', kind: 'changed', guard: 'dimension' },
    ])
    const marks = await rows<{ id: string; kind: string; shape: string; body: string; change: unknown; accepted_by: string | null; points: unknown; reading: unknown }>(
      sql`SELECT id, kind, shape, body, change, accepted_by, points, reading FROM document_annotations WHERE organization_id = ${ORG}`
    )
    const byId = new Map(marks.map((mark) => [mark.id, mark]))
    expect(byId.get(ids.untouched!)).toMatchObject({ kind: 'change' })
    expect(byId.get(ids.discussed!)).toMatchObject({ kind: 'defect', change: null, accepted_by: USER, body: 'Brüstung 90 → 100 cm' })
    expect(byId.get(ids.unplaced!)).toMatchObject({ kind: 'change', change: expect.objectContaining({ before: '80', after: '90' }) })
    expect(byId.get(ids.linked!)).toMatchObject({ kind: 'change' })
    expect(byId.get(ids.discussedLinked!)).toMatchObject({ kind: 'defect', change: null })
    expect(byId.get(ids.open!)).toMatchObject({ shape: 'line', body: 'Strecke 3,52 m', points: line.points, reading: kept.reading })
    expect(byId.get(ids.closed!)).toMatchObject({ shape: 'line', body: 'Strecke' })
    expect(byId.get(ids.issue!)).toMatchObject({ kind: 'defect', shape: 'point', body: 'Sockelleiste fehlt' })
  }, 60_000)

  it('leaves no place an Anmerkung’s change holds free for the job to write a second item at, a discussed one’s neither', async () => {
    expect(await comparisons.writtenFindings(ORG, comparisonId)).toEqual(new Set([0, 1, 3, 4]))
  })

  it('moves nothing the second time and counts again only the discussed change it left', async () => {
    const again = await backfill.narrowAnnotations({ organizationId: ORG })

    expect(again.complete).toBe(true)
    expect(again.floors).toBe(0)
    const { changes_left_discussed: left, ...moved } = again.counts
    expect(left).toBe(1)
    expect(Object.values(moved).every((count) => count === 0)).toBe(true)
  }, 60_000)

  it('keeps a discussed change as an Anmerkung under the next Anmerkung number, not its change number', async () => {
    const kept = await rows<{ id: string; number: number }>(
      sql`SELECT id, number FROM document_annotations WHERE id IN (${ids.discussed!}, ${ids.discussedLinked!}) ORDER BY number`
    )
    expect(kept.map((row) => row.number)).toEqual([4, 5])
    const [floor] = await rows<{ floor: number }>(sql`SELECT floor FROM annotation_number_floors WHERE document_id = ${documentId}`)
    expect(floor!.floor).toBe(5)
  })

  it('never gives a removed number again', async () => {
    const [highest] = await rows<{ number: number }>(
      sql`SELECT max(number)::int AS number FROM document_annotations WHERE document_id = ${documentId} AND kind <> 'change'`
    )
    await fixtures.platform('remove the highest Anmerkung', sql`DELETE FROM document_annotations WHERE document_id = ${documentId} AND number = ${highest!.number}`)

    const [next] = await repo.insertDocumentAnnotations({
      organizationId: ORG,
      documentId,
      versionId: null,
      authorKind: 'person',
      createdBy: USER,
      marks: [{ page: 1, shape: 'point', x: 0.3, y: 0.3, w: null, h: null, kind: 'defect', body: 'Nr. bleibt frei', basis: null, assigneeUserId: null, dueOn: null }],
    })
    expect(next!.number).toBe(highest!.number + 1)
  }, 60_000)
})
