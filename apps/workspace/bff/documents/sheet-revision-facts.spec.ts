/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { asOfRevision, broughtBy, itemsOfRevision, revisionSpans, spanAt, type ItemFacts } from './sheet-revision-facts'

const at = (day: string) => new Date(`${day}T10:00:00Z`)

const REVISIONS = [
  { id: 'v3', versionNumber: 3, createdAt: at('2026-11-27'), publishedAt: at('2026-11-27') },
  { id: 'v1', versionNumber: 1, createdAt: at('2026-10-16'), publishedAt: null },
  { id: 'v4', versionNumber: 4, createdAt: at('2026-12-15'), publishedAt: at('2026-12-15') },
  { id: 'v2', versionNumber: 2, createdAt: at('2026-11-06'), publishedAt: at('2026-11-06') },
]
const spans = revisionSpans(REVISIONS)

const item = (overrides: Partial<ItemFacts> & Pick<ItemFacts, 'id' | 'number'>): ItemFacts => ({
  kind: 'defect',
  status: 'open',
  versionId: null,
  createdAt: at('2026-11-10'),
  closedAt: null,
  doneAt: null,
  ...overrides,
})

describe('revisionSpans', () => {
  it('orders the revisions and gives each the time it was current', () => {
    expect(spans.map((span) => [span.number, span.from.toISOString().slice(0, 10), span.until?.toISOString().slice(0, 10) ?? null])).toEqual([
      [1, '2026-10-16', '2026-11-06'],
      [2, '2026-11-06', '2026-11-27'],
      [3, '2026-11-27', '2026-12-15'],
      [4, '2026-12-15', null],
    ])
    expect(spanAt(spans, at('2026-11-30'))?.number).toBe(3)
  })

  it('leaves the revision before a draft current until the draft is approved, not until it is begun', () => {
    const approvedLater = revisionSpans([
      { id: 'v1', versionNumber: 1, createdAt: at('2026-10-16'), publishedAt: at('2026-10-16') },
      { id: 'v2', versionNumber: 2, createdAt: at('2026-10-20'), publishedAt: at('2026-11-10') },
    ])
    expect(approvedLater[0].until).toEqual(at('2026-11-10'))
    expect(spanAt(approvedLater, at('2026-11-01'))?.number).toBe(1)
    const brought = broughtBy(approvedLater, [item({ id: 'd1', number: 1, doneAt: at('2026-11-01') })], [])
    expect(brought.get('v1')?.correctionsDone).toBe(1)
  })

  it('follows the order revisions were published in when a draft is approved over a newer upload', () => {
    const overNewer = revisionSpans([
      { id: 'v1', versionNumber: 1, createdAt: at('2026-10-16'), publishedAt: at('2026-10-16') },
      { id: 'v2', versionNumber: 2, createdAt: at('2026-10-20'), publishedAt: at('2026-11-10') },
      { id: 'v3', versionNumber: 3, createdAt: at('2026-11-01'), publishedAt: at('2026-11-01') },
    ])
    expect(overNewer.map((span) => span.number)).toEqual([1, 3, 2])
    expect(overNewer.at(-1)?.until).toBeNull()
  })

  it('shows an older revision as of when the revision after it was replaced, the current one as of now', () => {
    expect(asOfRevision(spans, spans[1])?.toISOString().slice(0, 10)).toBe('2026-12-15')
    expect(asOfRevision(spans, spans[2])).toBeNull()
    expect(asOfRevision(spans, spans[3])).toBeNull()
  })
})

describe('broughtBy: what each revision brought', () => {
  it('counts the changes a comparison wrote on a revision and the corrections marked done while it was current', () => {
    const brought = broughtBy(
      spans,
      [
        item({ id: 'd1', number: 11, doneAt: at('2026-12-15') }),
        item({ id: 'd2', number: 12, doneAt: at('2026-12-16') }),
        item({ id: 'd3', number: 3, doneAt: at('2026-11-28') }),
        item({ id: 'o1', number: 21 }),
      ],
      [
        { versionId: 'v4', changes: 2 },
        { versionId: 'v3', changes: 1 },
        { versionId: 'v-discarded', changes: 5 },
      ]
    )
    expect(brought.get('v4')).toEqual({ changes: 2, correctionsDone: 2 })
    expect(brought.get('v3')).toEqual({ changes: 1, correctionsDone: 1 })
    expect(brought.get('v1')).toEqual({ changes: 0, correctionsDone: 0 })
  })
})

describe('itemsOfRevision: an older revision lists that time’s items', () => {
  const items = [
    item({ id: 'a1', number: 1, versionId: 'v2', status: 'resolved', closedAt: at('2026-11-30') }),
    item({ id: 'a2', number: 2, versionId: 'v2', status: 'dismissed', closedAt: at('2026-11-20') }),
    item({ id: 'a3', number: 3, versionId: 'v2', status: 'resolved', closedAt: at('2026-12-18') }),
    item({ id: 'a4', number: 4, versionId: 'v2' }),
    item({ id: 'b9', number: 9, versionId: 'v3', createdAt: at('2026-11-28') }),
    item({ id: 'x0', number: 5, versionId: 'v1', createdAt: at('2026-10-20'), status: 'resolved', closedAt: at('2026-11-01') }),
    item({ id: 'x1', number: 6, versionId: 'v1', createdAt: at('2026-10-20') }),
  ]

  it('lists what was raised on it and what earlier revisions still had open, each as it stood', () => {
    expect(itemsOfRevision(spans, items, 'v2')).toEqual([
      { annotationId: 'a1', number: 1, state: 'closed', closedHow: 'resolved', closedInRevision: 3 },
      { annotationId: 'a2', number: 2, state: 'closed', closedHow: 'dismissed', closedInRevision: 2 },
      { annotationId: 'a3', number: 3, state: 'open', closedHow: null, closedInRevision: null },
      { annotationId: 'a4', number: 4, state: 'open', closedHow: null, closedInRevision: null },
      { annotationId: 'x1', number: 6, state: 'open', closedHow: null, closedInRevision: null },
    ])
  })

  it('lists the current revision’s items as they stand now', () => {
    const current = itemsOfRevision(spans, items, 'v3')
    expect(current.find((entry) => entry.annotationId === 'a3')).toEqual({ annotationId: 'a3', number: 3, state: 'closed', closedHow: 'resolved', closedInRevision: 4 })
    expect(current.map((entry) => entry.annotationId)).toEqual(['a1', 'a3', 'a4', 'x1', 'b9'])
  })

  it('lists nothing for a revision it does not know', () => {
    expect(itemsOfRevision(spans, items, 'v9')).toEqual([])
  })
})
