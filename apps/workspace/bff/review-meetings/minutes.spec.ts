// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ReviewPersonView } from '@/lib/drawing-reviews/wire'
import { closedSince, composeMinutes, minutesOf, type MinutesInput, type MinutesSource } from './minutes'
import { ALL_CONTENTS, type MeetingPersonView } from './wire'

const ROUND_START = '2026-11-28T08:00:00.000Z'
const MEETING_START = '2026-12-04T09:00:00.000Z'

const source = (number: number, overrides: Partial<MinutesSource> = {}): MinutesSource => ({
  id: `item-${number}`,
  number,
  page: 1,
  x: 0.5,
  y: 0.5,
  shape: 'point',
  kind: 'defect',
  body: `Item ${number}`,
  status: 'open',
  authorKind: 'person',
  acceptedBy: null,
  acceptedByName: null,
  createdBy: 'user_miriam',
  createdByName: 'Miriam Hofer',
  createdAt: '2026-11-29T10:00:00.000Z',
  closedAt: null,
  assigneeUserId: 'user_anna',
  assigneeName: 'Anna Berger',
  dueOn: '2026-12-09',
  revisionNumber: 3,
  title: null,
  sharedWith: [],
  ...overrides,
})

const person = (personId: string, name: string, role: ReviewPersonView['role'], extra: Partial<ReviewPersonView> = {}): ReviewPersonView => ({
  personId,
  name,
  role,
  label: null,
  external: false,
  response: null,
  responseNote: null,
  respondedAt: null,
  ...extra,
})

const present = (personId: string, name: string, extra: Partial<MeetingPersonView> = {}): MeetingPersonView => ({
  personId,
  name,
  label: null,
  external: false,
  present: true,
  ...extra,
})

/** The story's sheet as of 4 Dec (data.py minutes()): item 12 decided in the meeting, 16 talked over, 22 raised there, the rest office only. */
const input = (overrides: Partial<MinutesInput> = {}): MinutesInput => ({
  documentId: 'a-102',
  sheet: 'A-102 Level 2 floor plan',
  office: 'Architektur Muster ZT GmbH',
  project: 'Nordbahnstrasse Housing',
  revisionNumber: 3,
  asOf: new Date('2026-12-04T15:00:00.000Z'),
  day: '2026-12-04',
  annotations: [
    source(11, { title: 'Entrance doors: add EI2 30-C' }),
    source(12, { kind: 'question', title: 'Unit 2 bath shaft: 40 × 60 cm needed?', sharedWith: ['*'] }),
    source(16, { kind: 'question', title: 'Confirm stair wall opening', sharedWith: ['*'], assigneeUserId: 'guest_jakob', assigneeName: 'Jakob Huber' }),
    source(18, { authorKind: 'agent', status: 'proposed', createdBy: 'agent', createdByName: null, assigneeUserId: null, assigneeName: null, dueOn: null }),
    source(22, { title: 'Update Unit 2 soil stack', sharedWith: ['*'], createdAt: '2026-12-04T09:40:00.000Z', assigneeUserId: 'guest_lena', assigneeName: 'Lena Gruber', dueOn: '2026-12-11' }),
    source(30, { kind: 'hint', status: 'resolved', closedAt: '2026-12-01T09:00:00.000Z' }),
    source(1, { title: 'Room areas added to the stamps', status: 'resolved', revisionNumber: 2, doneHow: 'changed', closedAt: '2026-11-28T07:59:00.000Z', sharedWith: ['*'] }),
    source(1_000_001, {
      kind: 'change',
      title: 'Unit 11 hall widened by 28 cm',
      authorKind: 'agent',
      createdBy: 'agent',
      sharedWith: ['*'],
      change: { revision: 3, guard: null, area: null, before: null, after: null } as MinutesSource['change'],
      notedBy: [{ personId: 'user_miriam', name: 'Miriam Hofer', notedAt: '2026-12-02T09:00:00.000Z' }],
    }),
    source(40, { shape: 'line', kind: 'hint', title: 'Corridor width' }),
  ],
  review: {
    startedAt: ROUND_START,
    dueOn: '2026-12-11',
    people: [
      person('user_miriam', 'Miriam Hofer', 'reviews'),
      person('user_anna', 'Anna Berger', 'drafts', { label: 'Architecture' }),
      person('guest_jakob', 'Jakob Huber', 'responds', { label: 'Structural', external: true, response: 'comments_proceed', respondedAt: '2026-12-02T10:00:00.000Z' }),
      person('guest_lena', 'Lena Gruber', 'responds', { label: 'MEP', external: true }),
      person('guest_andreas', 'Andreas Lang', 'follows', { label: 'Client', external: true }),
    ],
  },
  meeting: {
    startedAt: MEETING_START,
    endedAt: '2026-12-04T11:00:00.000Z',
    day: '2026-12-04',
    people: [
      present('user_miriam', 'Miriam Hofer'),
      present('user_anna', 'Anna Berger'),
      present('guest_jakob', 'Jakob Huber', { label: 'Structural', external: true }),
      present('guest_lena', 'Lena Gruber', { label: 'MEP', external: true, present: false }),
      present('guest_andreas', 'Andreas Lang', { label: 'Client', external: true, present: false }),
    ],
  },
  records: [
    { annotationId: 'item-12', decision: '40 × 60 cm applies. Anna adjusts shaft and lining.', closed: false },
    { annotationId: 'item-16', decision: null, closed: false },
  ],
  decider: 'Miriam Hofer',
  readings: [{ text: '54 doors read on 3 Dec.', officeOnly: true }],
  contents: ALL_CONTENTS,
  ...overrides,
})

describe('minutesOf', () => {
  const minutes = minutesOf(input())
  const row = (number: number) => minutes.items.find((item) => item.number === number)

  it('lists every live item of the round with what the meeting did about it (v12)', () => {
    expect(minutes.items.map((item) => item.number)).toEqual([11, 12, 16, 18, 22, 30])
    expect(row(12)).toMatchObject({ kind: 'question', decision: 'recorded', decisionText: '40 × 60 cm applies. Anna adjusts shaft and lining.', actionBy: 'Anna Berger', status: 'open' })
    expect(row(16)).toMatchObject({ decision: 'discussed', actionBy: 'Jakob Huber', officeOnly: false })
    expect(row(22)).toMatchObject({ kind: 'correction', decision: 'raised', actionBy: 'Lena Gruber', dueOn: '2026-12-11' })
    expect(row(11)).toMatchObject({ decision: 'not_discussed', officeOnly: true })
    expect(row(18)).toMatchObject({ kind: 'suggestion', status: 'not_decided', actionBy: 'Miriam Hofer', byAgent: true })
    expect(row(30)).toMatchObject({ kind: 'note', status: 'closed' })
  })

  it('puts an item that looks fixed on a site photo back with who raised it', () => {
    const photo = { documentId: 'photo_1', name: 'IMG.jpg', verdict: 'fixed', checkedAt: ROUND_START, takenAt: ROUND_START, dismissed: false } as const
    const fixed = minutesOf(input({ annotations: [source(5, { sitePhotos: [photo] })] }))
    expect(fixed.items[0]?.actionBy).toBe('Miriam Hofer')
  })

  it('dates a response by the office day, not the UTC day', () => {
    const base = input()
    const late = person('guest_jakob', 'Jakob Huber', 'responds', { response: 'comments_proceed', respondedAt: '2026-12-01T23:30:00.000Z' })
    const night = minutesOf({ ...base, review: { ...base.review!, people: [late] } })
    expect(night.responses[0].respondedOn).toBe('2026-12-02')
  })

  it('reads the meeting line and the responses as the frame does', () => {
    expect(minutes.meeting?.present.map((who) => who.name)).toEqual(['Miriam Hofer', 'Anna Berger', 'Jakob Huber'])
    expect(minutes.meeting?.absent.map((who) => `${who.name} (${who.label})`)).toEqual(['Lena Gruber (MEP)', 'Andreas Lang (Client)'])
    expect(minutes.responses).toEqual([
      { name: 'Jakob Huber', label: 'Structural', follows: false, response: 'comments_proceed', respondedOn: '2026-12-02', dueOn: '2026-12-11' },
      { name: 'Lena Gruber', label: 'MEP', follows: false, response: null, respondedOn: null, dueOn: '2026-12-11' },
      { name: 'Andreas Lang', label: 'Client', follows: true, response: null, respondedOn: null, dueOn: '2026-12-11' },
    ])
  })

  it('lists the revision’s changes: those asked for answer their item, the others say who noted them', () => {
    expect(minutes.changes.sinceRevision).toBe(2)
    expect(minutes.changes.rows.every((change) => !('number' in change))).toBe(true)
    expect(minutes.changes.rows).toEqual([
      expect.objectContaining({ title: 'Room areas added to the stamps', answers: 1, notedBy: [] }),
      expect.objectContaining({ title: 'Unit 11 hall widened by 28 cm', answers: null, notedBy: ['Miriam Hofer'] }),
    ])
  })

  it('lists a correction carried onto the revision and closed on it with that revision, not with the next', () => {
    const done = { status: 'resolved', doneHow: 'changed', closedAt: '2026-12-02T09:00:00.000Z', revisionNumber: 3 } as const
    const annotations = [source(2, { ...done, title: 'Raised on 2, checked on 3', carryPlace: 'placed' }), source(5, { ...done, title: 'Raised and closed on 3' })]
    const answersIn = (revisionNumber: number) => minutesOf(input({ annotations, revisionNumber })).changes.rows.map((change) => change.answers)
    expect(answersIn(3)).toEqual([2])
    expect(answersIn(4)).toEqual([5])
  })

  it('says no meeting decided anything when none was held', () => {
    const without = minutesOf(input({ meeting: null, records: [] }))
    expect(without.meeting).toBeNull()
    expect(without.items.every((item) => item.decision === 'none')).toBe(true)
  })
})

describe('composeMinutes', () => {
  const office = minutesOf(input())

  it('gives the office every item, and keeps out what the contents leave out', () => {
    expect(composeMinutes(office, 'office').items.map((item) => item.number)).toEqual([11, 12, 16, 18, 22])
    const withClosed = composeMinutes(office, 'office', { ...ALL_CONTENTS, closed: true, suggestions: false, changes: false })
    expect(withClosed.items.map((item) => item.number)).toEqual([11, 12, 16, 22, 30])
    expect(withClosed.changes.rows).toEqual([])
    expect(withClosed.leftOut).toBeNull()
  })

  it('gives an external reader no office-only item or reading, and says how many it left out (v12-print)', () => {
    const external = composeMinutes(office, 'external')
    expect(external.copy).toBe('external')
    expect(external.items.map((item) => item.number)).toEqual([12, 16, 22])
    expect(external.items.some((item) => item.officeOnly)).toBe(false)
    expect(external.readings).toEqual([])
    expect(external.leftOut).toEqual({ items: 2, readings: 1 })
    expect(JSON.stringify(external)).not.toContain('Entrance doors')
    expect(JSON.stringify(external)).not.toContain('54 doors')
  })
})

describe('closedSince', () => {
  it('counts what closed since the day of the last minutes', () => {
    const items = [
      { status: 'resolved', closedAt: '2026-12-05T10:00:00.000Z', shape: 'point' },
      { status: 'dismissed', closedAt: '2026-12-06T10:00:00.000Z', shape: 'region' },
      { status: 'resolved', closedAt: '2026-12-01T10:00:00.000Z', shape: 'point' },
      { status: 'resolved', closedAt: '2026-12-05T10:00:00.000Z', shape: 'line' },
      { status: 'open', closedAt: null, shape: 'point' },
    ] as const
    expect(closedSince(items, '2026-12-04')).toHaveLength(2)
    expect(closedSince(items, null)).toHaveLength(3)
  })
})
