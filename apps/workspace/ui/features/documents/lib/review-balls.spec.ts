import { describe, expect, it } from 'vitest'
import type { AnnotationView } from '@/lib/annotations/types'
import { AGENT_KIND } from '@/lib/agent-kind'
import { holderOf as serverHolderOf } from '@/lib/drawing-reviews/holder'
import { ballCount, ballGroups, ballOf, focusDots, holderOf, nextStepOf, roleOf, restingFocus, waitsOn } from './review-balls'

const mark = (number: number, overrides: Partial<AnnotationView> = {}): AnnotationView =>
  ({
    id: `ann_${number}`,
    number,
    page: 1,
    shape: 'point',
    status: 'open',
    authorKind: 'person',
    createdBy: 'u_miriam',
    createdByName: 'Miriam Hofer',
    assigneeUserId: null,
    assigneeName: null,
    ...overrides,
  }) as AnnotationView

const ME = { me: 'u_miriam', canDecide: true }

describe('ballOf', () => {
  it('puts each item with whoever has to move it next', () => {
    expect(ballOf(mark(1, { assigneeUserId: 'u_miriam' }), ME)).toBe('you')
    expect(ballOf(mark(2, { assigneeUserId: 'u_anna' }), ME)).toBe('person:u_anna')
    expect(ballOf(mark(3), ME)).toBe('unassigned')
    expect(ballOf(mark(4, { status: 'resolved', assigneeUserId: 'u_miriam' }), ME)).toBe('closed')
    expect(ballOf(mark(5, { shape: 'line' }), ME)).toBeNull()
  })

  it('gives the agent proposals to a reader who may decide them, and to the office otherwise', () => {
    const proposal = mark(6, { status: 'proposed', authorKind: 'agent' })
    expect(ballOf(proposal, ME)).toBe('you')
    expect(ballOf(proposal, { me: 'u_lena', canDecide: false })).toBe('office')
  })

  it('shows a guest what the office holds as one group, and another guest by name', () => {
    const guest = { me: 'guest_lena', canDecide: false }
    expect(ballOf(mark(7, { assigneeUserId: 'u_anna' }), guest)).toBe('office')
    expect(ballOf(mark(8, { assigneeUserId: 'guest_jakob' }), guest)).toBe('person:guest_jakob')
    expect(ballOf(mark(9, { assigneeUserId: 'guest_lena' }), guest)).toBe('you')
  })
})

describe('ballGroups', () => {
  const annotations = [
    mark(1, { assigneeUserId: 'u_anna', assigneeName: 'Anna Berger' }),
    mark(2, { createdBy: 'u_lena', createdByName: 'Lena Gruber', assigneeUserId: 'u_miriam', assigneeName: 'Miriam Hofer' }),
    mark(3),
    mark(4, { status: 'proposed', authorKind: 'agent', createdBy: 'agent', createdByName: null }),
    mark(5, { assigneeUserId: 'u_jakob', assigneeName: 'Jakob Huber' }),
    mark(6, { assigneeUserId: 'u_anna', assigneeName: 'Anna Berger' }),
    mark(7, { createdBy: 'u_andreas', createdByName: 'Andreas Lang', status: 'resolved' }),
  ]

  it('lists the reader first, then each person in the order they first hold one, then what nobody holds', () => {
    const { groups } = ballGroups(annotations, ME)
    expect(groups.map((group) => [group.key, group.marks.map((annotation) => annotation.number)])).toEqual([
      ['you', [2, 4]],
      ['person:u_anna', [1, 6]],
      ['person:u_jakob', [5]],
      ['unassigned', [3]],
    ])
    expect(groups[1].person).toMatchObject({ userId: 'u_anna', name: 'Anna Berger' })
  })

  it('collects what is closed at the end, and names who is in the review but holds nothing', () => {
    const { closed, also } = ballGroups(annotations, ME)
    expect(closed?.marks.map((annotation) => annotation.number)).toEqual([7])
    expect(also.map(({ userId, name }) => ({ userId, name }))).toEqual([
      { userId: 'u_lena', name: 'Lena Gruber' },
      { userId: 'u_andreas', name: 'Andreas Lang' },
    ])
  })

  it('rests on the reader’s own work, else on the first group that holds something', () => {
    expect(restingFocus(ballGroups(annotations, ME))).toBe('you')
    expect(restingFocus(ballGroups(annotations.slice(0, 1), ME))).toBe('person:u_anna')
    expect(restingFocus(ballGroups([], ME))).toBeNull()
  })
})

describe('the fix goes back to who raised it (ADR-0210)', () => {
  const done = { doneBy: 'u_anna', doneAt: '2026-12-10T10:00:00Z' }

  it('stays with the drafter once done, until she sends it; then who raised it confirms', () => {
    expect(ballOf(mark(1, { assigneeUserId: 'u_anna', ...done }), ME)).toBe('person:u_anna')
    const sent = mark(2, { assigneeUserId: 'u_anna', ...done, sentAt: '2026-12-10T11:00:00Z' })
    expect(ballOf(sent, ME)).toBe('you')
    expect(ballOf(sent, { me: 'u_anna', canDecide: true })).toBe('person:u_miriam')
  })

  it('sends a suggestion someone took back to who took it, not to the agent', () => {
    const taken = mark(3, { authorKind: 'agent', createdBy: 'agent', acceptedBy: 'u_jakob', assigneeUserId: 'u_anna', ...done, sentAt: '2026-12-10T11:00:00Z' })
    expect(ballOf(taken, ME)).toBe('person:u_jakob')
  })

  it('goes back to who raised it once a site photo shows it fixed, and stays with the drafter after "Not yet"', () => {
    const photo = { documentId: 'photo_1', name: 'Site.jpg', verdict: 'fixed', checkedAt: '2026-12-10T10:00:00Z', takenAt: '2026-12-10T09:00:00Z', dismissed: false } as const
    expect(ballOf(mark(4, { assigneeUserId: 'u_anna', sitePhotos: [photo] }), ME)).toBe('you')
    expect(ballOf(mark(5, { assigneeUserId: 'u_anna', sitePhotos: [{ ...photo, dismissed: true }] }), ME)).toBe('person:u_anna')
    expect(ballOf(mark(6, { assigneeUserId: 'u_anna', sitePhotos: [{ ...photo, verdict: 'still' }] }), ME)).toBe('person:u_anna')
  })
})

describe('changes and responses', () => {
  const change = (number: number, notedBy: string[] = []) =>
    mark(number, {
      kind: 'change',
      authorKind: 'agent',
      createdBy: 'agent',
      notedBy: notedBy.map((personId) => ({ personId, name: personId, notedAt: '2026-12-16T09:00:00Z' })),
    })
  const review = {
    people: [
      { personId: 'u_miriam', name: 'Miriam Hofer', role: 'reviews' as const, label: null, external: false, response: null },
      { personId: 'u_anna', name: 'Anna Berger', role: 'drafts' as const, label: null, external: false, response: null },
      { personId: 'guest_lena', name: 'Lena Gruber', role: 'responds' as const, label: 'MEP', external: true, response: null },
      { personId: 'guest_jakob', name: 'Jakob Huber', role: 'responds' as const, label: 'Structural', external: true, response: 'comments_proceed' as const },
    ],
  }

  it('lists a change the reader has not noted under "To note", and nowhere once noted', () => {
    expect(ballOf(change(23), ME)).toBe('note')
    expect(waitsOn(change(23), ME)).toBe(true)
    expect(ballOf(change(24, ['u_miriam']), ME)).toBeNull()
  })

  it('counts a response still owed as a ball of who owes it, and what each still has to note', () => {
    const annotations = [mark(1, { assigneeUserId: 'guest_lena' }), change(23), change(24, ['guest_lena']), mark(2, { assigneeUserId: 'u_anna' })]
    const { groups, also } = ballGroups(annotations, ME, review)
    const lena = groups.find((group) => group.key === 'person:guest_lena')
    expect(lena).toMatchObject({ response: true, toNote: 1, person: { label: 'MEP', does: 'responds', external: true } })
    expect(ballCount(lena!)).toBe(2)
    const anna = groups.find((group) => group.key === 'person:u_anna')
    expect(anna).toMatchObject({ response: false, toNote: 0 })
    expect(groups.map((group) => group.key)).toEqual(['note', 'person:guest_lena', 'person:u_anna'])
    expect(also.map((person) => person.userId)).toEqual(['guest_jakob'])
  })

  it('names a trade when there is one, else what the person does when it is drafting or following', () => {
    expect(roleOf({ label: 'Structural', does: 'responds' })).toEqual({ label: 'Structural' })
    expect(roleOf({ label: null, does: 'drafts' })).toEqual({ does: 'drafts' })
    expect(roleOf({ label: null, does: 'reviews' })).toBeNull()
  })
})

describe('focusDots', () => {
  it('turns the rest of the sheet into dots only while another person’s work or the closed items are open', () => {
    expect(focusDots('person:u_anna')).toBe(true)
    expect(focusDots('closed')).toBe(true)
    expect(focusDots('you')).toBe(false)
    expect(focusDots('unassigned')).toBe(false)
    expect(focusDots(null)).toBe(false)
  })
})

describe('nextStepOf', () => {
  const ANNA = { me: 'u_anna', canDecide: true }
  const editable = { canEdit: true }

  it('asks the drafter to mark her fix done, who raised it to confirm once sent, and whoever finished it to send it', () => {
    const forAnna = mark(1, { ...editable, assigneeUserId: 'u_anna' })
    expect(nextStepOf(forAnna, ANNA)).toBe('done')
    const done = { ...forAnna, doneAt: '2026-12-14T16:00:00Z', doneBy: 'u_anna' }
    expect(nextStepOf(done, ANNA)).toBe('send')
    expect(nextStepOf({ ...done, sentAt: '2026-12-15T09:00:00Z' }, ME)).toBe('confirm')
    expect(nextStepOf({ ...done, sentAt: '2026-12-15T09:00:00Z' }, ANNA)).toBeNull()
  })

  it('decides a proposal, notes a change, and resolves what the reader raised herself', () => {
    expect(nextStepOf(mark(2, { ...editable, status: 'proposed', authorKind: 'agent' }), ME)).toBe('accept')
    expect(nextStepOf(mark(3, { ...editable, kind: 'change', authorKind: 'agent', notedBy: [] }), ME)).toBe('note')
    expect(nextStepOf(mark(4, { ...editable, assigneeUserId: 'u_anna' }), ME)).toBe('resolve')
    expect(nextStepOf(mark(5, { status: 'resolved', canEdit: true }), ME)).toBeNull()
    expect(nextStepOf(mark(6, { canEdit: false, assigneeUserId: 'u_jakob' }), ME)).toBeNull()
  })
})

describe('who holds an item, on the server and in the panel', () => {
  const photo = (verdict: 'fixed' | 'still', takenAt: string, dismissed = false) => ({
    documentId: `photo_${takenAt}`,
    name: 'IMG.jpg',
    verdict,
    checkedAt: takenAt,
    takenAt,
    dismissed,
  })
  const cases: Array<[string, Partial<AnnotationView>]> = [
    ['assigned', { assigneeUserId: 'u_anna' }],
    ['sent back once done', { assigneeUserId: 'u_anna', sentAt: '2026-12-01T09:00:00Z' }],
    ['fixed on the newest site photo', { assigneeUserId: 'u_anna', sitePhotos: [photo('still', '2026-11-01'), photo('fixed', '2026-11-20')] }],
    ['fixed on an older photo only', { assigneeUserId: 'u_anna', sitePhotos: [photo('fixed', '2026-11-01'), photo('still', '2026-11-20')] }],
    ['fixed, but the proposal was set aside', { assigneeUserId: 'u_anna', sitePhotos: [photo('fixed', '2026-11-20', true)] }],
    ['raised by the agent and accepted', { authorKind: AGENT_KIND, acceptedBy: 'u_jakob', assigneeUserId: 'u_anna', sitePhotos: [photo('fixed', '2026-11-20')] }],
    ['a change', { kind: 'change', assigneeUserId: 'u_anna' }],
    ['resolved', { status: 'resolved', assigneeUserId: 'u_anna' }],
  ]

  it.each(cases)('agree when the item is %s', (_, overrides) => {
    const view = mark(1, { kind: 'defect', acceptedBy: null, sentAt: null, ...overrides })
    const record = {
      status: view.status,
      kind: view.kind ?? 'defect',
      assigneeUserId: view.assigneeUserId,
      sentAt: view.sentAt ? new Date(view.sentAt) : null,
      createdBy: view.createdBy,
      acceptedBy: view.acceptedBy ?? null,
      authorKind: view.authorKind,
      sitePhotos: view.sitePhotos,
    }
    expect(serverHolderOf(record)).toBe(holderOf(view))
  })

  it('hands an item that looks fixed on the newest photo back to who raised it', () => {
    expect(holderOf(mark(1, { assigneeUserId: 'u_anna', sitePhotos: [photo('fixed', '2026-11-20')] }))).toBe('u_miriam')
  })
})
