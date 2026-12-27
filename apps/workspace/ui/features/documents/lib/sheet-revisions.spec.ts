// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { AGENT_KIND } from '@/lib/agent-kind'
import type { AnnotationView } from '@/lib/annotations/types'
import type { SheetRevisionView } from '@/lib/documents/sheet-revisions-wire'
import { asTheyStood, broughtLine, closedInLine, issuedDay, reviewLine } from './sheet-revisions'

const annotation = (overrides: Partial<AnnotationView>): AnnotationView =>
  ({
    id: 'a1',
    number: 1,
    kind: 'defect',
    status: 'open',
    authorKind: 'person',
    acceptedBy: null,
    closedAt: null,
    closedBy: null,
    closedByName: null,
    replies: [],
    canEdit: true,
    canDelete: true,
    ...overrides,
  }) as AnnotationView

const reply = (id: string, createdAt: string) => ({ id, createdAt }) as AnnotationView['replies'][number]

const AS_OF = '2026-12-15T10:00:00.000Z'

describe('asTheyStood: read-only mode lists that time’s items and allows no write', () => {
  const sheet = [
    annotation({ id: 'a1', number: 1, status: 'resolved', closedAt: '2026-11-30T10:00:00Z', closedBy: 'u1', closedByName: 'Miriam Hofer', replies: [reply('r1', '2026-11-20T10:00:00Z')] }),
    annotation({
      id: 'a3',
      number: 3,
      status: 'resolved',
      closedAt: '2026-12-18T10:00:00Z',
      closedBy: 'u1',
      doneAt: '2026-12-16T10:00:00Z',
      doneBy: 'u2',
      doneByName: 'Anna Berger',
      sentAt: '2026-12-16T11:00:00Z',
      replies: [reply('r2', '2026-12-01T10:00:00Z'), reply('r3', '2026-12-17T10:00:00Z')],
      notedBy: [
        { personId: 'u2', name: 'Anna Berger', notedAt: '2026-12-01T10:00:00Z' },
        { personId: 'u3', name: 'Jakob Huber', notedAt: '2026-12-17T10:00:00Z' },
      ],
    }),
    annotation({ id: 'a7', number: 7, status: 'dismissed', authorKind: AGENT_KIND, closedAt: '2026-12-20T10:00:00Z' }),
    annotation({ id: 'b9', number: 9 }),
  ]
  const view: Pick<SheetRevisionView, 'items' | 'asOf'> = {
    asOf: AS_OF,
    items: [
      { annotationId: 'a1', number: 1, state: 'closed', closedHow: 'resolved', closedInRevision: 3 },
      { annotationId: 'a3', number: 3, state: 'open', closedHow: null, closedInRevision: null },
      { annotationId: 'a7', number: 7, state: 'open', closedHow: null, closedInRevision: null },
      { annotationId: 'gone', number: 8, state: 'open', closedHow: null, closedInRevision: null },
    ],
  }
  const stood = asTheyStood(sheet, view)

  it('lists only that revision’s items, in its order, and drops what the sheet no longer has', () => {
    expect(stood.map((item) => item.id)).toEqual(['a1', 'a3', 'a7'])
  })

  it('keeps a closed one closed and opens what was closed later, with its done marks, replies and notes cut there', () => {
    const [first, third, seventh] = stood
    expect(first).toMatchObject({ status: 'resolved', closedByName: 'Miriam Hofer' })
    expect(third).toMatchObject({ status: 'open', closedAt: null, closedBy: null, doneAt: null, doneByName: null, sentAt: null })
    expect(third.replies.map((each) => each.id)).toEqual(['r2'])
    expect(third.notedBy?.map((each) => each.name)).toEqual(['Anna Berger'])
    expect(seventh.status).toBe('proposed')
  })

  it('allows no write on any of them', () => {
    expect(stood.every((item) => !item.canEdit && !item.canDelete)).toBe(true)
  })

  it('cuts nothing for a revision shown as it stands now', () => {
    const now = asTheyStood(sheet, { ...view, asOf: null })
    expect(now[1].replies).toHaveLength(2)
    expect(now[1].doneByName).toBe('Anna Berger')
  })
})

describe('the facts a revision row says', () => {
  it('says issued from the title block, else uploaded', () => {
    expect(issuedDay({ titleBlock: { code: 'B', issuedOn: '2026-11-06' }, uploadedAt: '2026-11-07T09:00:00Z' })).toEqual({ printed: true, day: '2026-11-06' })
    expect(issuedDay({ titleBlock: { code: null, issuedOn: null }, uploadedAt: '2026-11-07T09:00:00Z' })).toEqual({ printed: false, day: '2026-11-07' })
  })

  it('says the review: until a day, open, closed on a day, or none', () => {
    expect(reviewLine({ id: 'r4', dueOn: '2026-12-22', closedAt: null })).toEqual({ kind: 'until', day: '2026-12-22' })
    expect(reviewLine({ id: 'r4', dueOn: null, closedAt: null })).toEqual({ kind: 'open' })
    expect(reviewLine({ id: 'r2', dueOn: '2026-11-20', closedAt: '2026-11-20T15:00:00Z' })).toEqual({ kind: 'closed', day: '2026-11-20' })
    expect(reviewLine(null)).toEqual({ kind: 'none' })
  })

  it('says what it brought, and the first issue for the oldest with nothing else', () => {
    expect(broughtLine({ note: null, brought: { changes: 8, correctionsDone: 4 } }, false)).toEqual({ note: null, changes: 8, correctionsDone: 4, firstIssue: false })
    expect(broughtLine({ note: null, brought: { changes: 0, correctionsDone: 0 } }, true).firstIssue).toBe(true)
    expect(broughtLine({ note: 'Unit layouts after the client meeting', brought: { changes: 0, correctionsDone: 0 } }, true).firstIssue).toBe(false)
  })

  it('says in which revision a closed item ended', () => {
    expect(closedInLine({ annotationId: 'a1', number: 1, state: 'closed', closedHow: 'resolved', closedInRevision: 3 })).toEqual({ how: 'closed', revision: 3 })
    expect(closedInLine({ annotationId: 'a2', number: 2, state: 'closed', closedHow: 'dismissed', closedInRevision: 2 })).toEqual({ how: 'dismissed', revision: 2 })
    expect(closedInLine({ annotationId: 'a3', number: 3, state: 'open', closedHow: null, closedInRevision: null })).toBeNull()
  })
})
