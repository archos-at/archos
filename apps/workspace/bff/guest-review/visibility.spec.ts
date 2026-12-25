/**
 * @vitest-environment node
 *
 * What a guest's browser may receive of a sheet's items (ADR-0214). Every
 * negative here is a leak the server must not make: the client never filters.
 */
import { describe, expect, it } from 'vitest'
import type { Document } from '@/lib/db/schema/documents'
import type { AnnotationRecord } from '@/lib/annotations/repository'
import type { ReviewRecord } from '@/lib/drawing-reviews/repository'
import { changeSummary, guestItemView, guestItems, guestRoundView, guestSight, type GuestViewContext } from './visibility'


const LENA = 'guest_00000000-0000-4000-8000-00000000000a'
const JAKOB = 'guest_00000000-0000-4000-8000-00000000000b'
const MIRIAM = 'user_miriam'
const ANNA = 'user_anna'
const SECRET = 'OFFICE ONLY: client pays late'
const AT = new Date('2026-12-01T09:00:00Z')

let next = 0
function record(extra: Partial<AnnotationRecord> = {}): AnnotationRecord {
  next += 1
  return {
    id: `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`,
    organizationId: 'org_1',
    documentId: 'doc_a',
    versionId: 'v4',
    number: next,
    page: 1,
    shape: 'point',
    x: 0.5,
    y: 0.5,
    w: null,
    h: null,
    points: null,
    reading: null,
    kind: 'defect',
    title: 'Shaft opening',
    body: 'Opening 40 x 60 missing',
    mentions: [],
    basis: null,
    sharedWith: [],
    doneBy: null,
    doneAt: null,
    doneHow: null,
    doneIn: null,
    sentAt: null,
    change: null,
    authorKind: 'person',
    status: 'open',
    assigneeUserId: ANNA,
    dueOn: null,
    createdBy: MIRIAM,
    createdAt: AT,
    updatedAt: AT,
    acceptedBy: null,
    acceptedAt: null,
    closedBy: null,
    closedAt: null,
    delegatedBy: null,
    delegatedAt: null,
    finding: null,
    findingGroupId: null,
    findingSubject: null,
    setAsideReason: null,
    setAsideNote: null,
    carriedFromId: null,
    revisionNumber: 4,
    replies: [],
    notes: [],
    carriedFrom: null,
    carriedTo: null,
    ...extra,
  } as AnnotationRecord
}

const reply = (body: string, createdBy = MIRIAM) =>
  ({
    id: `reply-${body}`,
    annotationId: 'x',
    organizationId: 'org_1',
    authorKind: 'person',
    body,
    createdBy,
    createdAt: AT,
    editedAt: null,
    addressesAgent: false,
    mentions: [],
  }) as unknown as AnnotationRecord['replies'][number]

const photo = { id: 'photo-1', replyId: null, addedBy: MIRIAM, addedAt: AT } as NonNullable<AnnotationRecord['photos']>[number]

const context: GuestViewContext = {
  guestId: LENA,
  document: { id: 'doc_a', publishedVersionId: 'v4' } as Document,
  names: new Map([
    [MIRIAM, { name: 'Miriam Koch' }],
    [ANNA, { name: 'Anna Berger' }],
    [LENA, { name: 'Lena Gruber' }],
  ]),
}

describe('what a guest sees of an item', () => {
  it('sees nothing of an office-only item: not its text, its thread, its people, nor that it exists', () => {
    const hidden = record({ title: SECRET, body: SECRET, replies: [reply(SECRET)] })
    expect(guestSight(hidden, LENA)).toBeNull()
    expect(guestItemView(hidden, context)).toBeNull()
    expect(guestItems([hidden], context)).toEqual([])
  })

  it('sees an item shared with them, with every guest, raised by them or waiting on them', () => {
    expect(guestSight(record({ sharedWith: [LENA] }), LENA)).toBe('item')
    expect(guestSight(record({ sharedWith: ['*'] }), LENA)).toBe('item')
    expect(guestSight(record({ createdBy: LENA }), LENA)).toBe('item')
    expect(guestSight(record({ assigneeUserId: LENA }), LENA)).toBe('item')
    expect(guestSight(record({ createdBy: LENA, assigneeUserId: ANNA, doneBy: ANNA, doneAt: AT, sentAt: AT }), LENA)).toBe('item')
  })

  it('does not see what is shared with another guest only', () => {
    expect(guestSight(record({ sharedWith: [JAKOB], body: SECRET }), LENA)).toBeNull()
  })

  it('never sees what the agent proposed and nobody took over, even shared', () => {
    expect(guestSight(record({ status: 'proposed', authorKind: 'agent', sharedWith: ['*'] }), LENA)).toBeNull()
  })

  it('does not see an office measurement', () => {
    expect(guestSight(record({ shape: 'line', kind: 'hint' }), LENA)).toBeNull()
  })

  it('names only themselves or every guest among who an item is shared with', () => {
    expect(guestItemView(record({ sharedWith: [LENA, JAKOB] }), context)?.sharedWith).toEqual([LENA])
    expect(guestItemView(record({ sharedWith: [JAKOB, '*'] }), context)?.sharedWith).toEqual(['*'])
  })

  it('gets none of the office’s own facts with a shared item, and may not edit or delete it', () => {
    const view = guestItemView(
      record({
        sharedWith: [LENA],
        finding: 'open' as AnnotationRecord['finding'],
        findingSubject: SECRET,
        delegatedBy: MIRIAM,
        delegatedAt: AT,
        carriedFrom: { annotationId: 'a', documentId: 'doc_other', number: 3 },
      }),
      context
    )
    expect(view).toMatchObject({
      finding: null,
      subject: null,
      alsoIn: [],
      delegatedBy: null,
      carriedFrom: null,
      carriedTo: null,
      carryTarget: null,
      canEdit: false,
      canDelete: false,
    })
    expect(JSON.stringify(view)).not.toContain(SECRET)
    expect(JSON.stringify(view)).not.toContain('doc_other')
  })

  it('keeps a shared item’s thread, and shows only their own notes', () => {
    const view = guestItemView(
      record({
        sharedWith: ['*'],
        replies: [reply('Please check')],
        notes: [
          { personId: LENA, notedAt: AT },
          { personId: JAKOB, notedAt: AT },
        ],
      }),
      context
    )
    expect(view?.replies.map((entry) => entry.body)).toEqual(['Please check'])
    expect(view?.notedBy?.map((note) => note.personId)).toEqual([LENA])
  })
})

describe('a change on the sheet', () => {
  it('shows the photos of an item they see, and none where they see the change alone', () => {
    const change: Partial<AnnotationRecord> = { kind: 'change', authorKind: 'agent', photos: [photo] }
    expect(guestItemView(record({ ...change, sharedWith: [LENA] }), context)?.photos?.map(({ id }) => id)).toEqual(['photo-1'])
    expect(guestItemView(record(change), context)?.photos ?? []).toEqual([])
  })

  it('found by the agent shows to every guest with its facts, never its thread', () => {
    const found = record({
      kind: 'change',
      authorKind: 'agent',
      createdBy: MIRIAM,
      assigneeUserId: null,
      title: 'Door width changed',
      body: 'Door D12 widened',
      change: { revision: 4, guard: 'dimension', area: 'Entrance', before: '90', after: '101' },
      replies: [reply(SECRET)],
    })
    expect(guestSight(found, LENA)).toBe('change')
    const view = guestItemView(found, context)
    expect(view).toMatchObject({ kind: 'change', title: 'Door width changed', body: 'Door D12 widened', replies: [], createdBy: 'agent' })
    expect(JSON.stringify(view)).not.toContain(SECRET)
    expect(JSON.stringify(view)).not.toContain(MIRIAM)
  })

  it('that answers an office-only item shows only as the change, with its number and place', () => {
    const asked = record({
      title: SECRET,
      body: SECRET,
      replies: [reply(SECRET)],
      assigneeUserId: ANNA,
      dueOn: '2026-12-09',
      change: { revision: 4, guard: 'fire_rating', area: 'Entrance doors', before: 'EI2 30', after: 'EI2 30-C' },
    })
    expect(guestSight(asked, LENA)).toBe('change')
    const view = guestItemView(asked, context)
    expect(view).toMatchObject({
      id: asked.id,
      number: asked.number,
      page: 1,
      kind: 'change',
      title: 'Entrance doors: EI2 30 → EI2 30-C',
      body: 'Entrance doors: EI2 30 → EI2 30-C',
      assigneeUserId: null,
      dueOn: null,
      createdBy: 'agent',
      replies: [],
    })
    const sent = JSON.stringify(view)
    expect(sent).not.toContain(SECRET)
    expect(sent).not.toContain(MIRIAM)
    expect(sent).not.toContain(ANNA)
  })

  it('says what changed from the facts alone', () => {
    expect(changeSummary({ revision: 4, guard: null, area: null, before: null, after: 'EI2 30-C' })).toBe('EI2 30-C')
    expect(changeSummary(null)).toBe('Changed in this revision')
  })
})

describe('the round as a guest sees it', () => {
  const at = new Date('2026-12-02T10:00:00Z')
  const person = (personId: string, role: 'reviews' | 'drafts' | 'responds' | 'follows', external: boolean, extra = {}) => ({
    reviewId: 'r1',
    organizationId: 'org_1',
    personId,
    name: personId,
    role,
    label: external ? 'MEP' : null,
    external,
    response: null,
    responseNote: null,
    respondedAt: null,
    addedBy: MIRIAM,
    addedAt: at,
    ...extra,
  })
  const review = {
    id: 'r1',
    organizationId: 'org_1',
    documentId: 'doc_a',
    versionId: 'v4',
    revisionNumber: 4,
    dueOn: '2026-12-11',
    note: 'Focus on shafts',
    startedBy: MIRIAM,
    startedAt: at,
    closedBy: null,
    closedAt: null,
    people: [
      person(MIRIAM, 'reviews', false),
      person(ANNA, 'drafts', false),
      person(LENA, 'responds', true),
      person(JAKOB, 'responds', true, { response: 'comments_revise', responseNote: SECRET, respondedAt: at }),
      person('user_andreas', 'follows', false),
    ],
  } as unknown as ReviewRecord

  it('holds the guest and whoever raised or holds what they may see, and no one else', () => {
    const view = guestRoundView(review, LENA, [record({ sharedWith: [LENA], createdBy: JAKOB, assigneeUserId: ANNA }), record({ body: SECRET })])
    expect(view.people.map((entry) => entry.personId).sort()).toEqual([ANNA, JAKOB, LENA].sort())
  })

  it('keeps another guest’s response to themselves', () => {
    const view = guestRoundView(review, LENA, [record({ sharedWith: [LENA], createdBy: JAKOB })])
    const jakob = view.people.find((entry) => entry.personId === JAKOB)
    expect(jakob).toMatchObject({ role: 'follows', response: null, responseNote: null, respondedAt: null })
    expect(view.people.find((entry) => entry.personId === LENA)).toMatchObject({ role: 'responds' })
    expect(JSON.stringify(view)).not.toContain(SECRET)
  })
})
