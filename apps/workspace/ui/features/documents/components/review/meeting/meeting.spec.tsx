import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { composeMinutes } from '@/lib/review-meetings/minutes'
import { ALL_CONTENTS, type MeetingView, type MinutesContent, type MinutesItem } from '@/lib/review-meetings/wire'
import { recordedLine } from '../../../hooks/use-review-meeting'
import { absentNames, MeetingStatus } from './meeting-header'
import { MeetingRecord } from './meeting-record'
import { MinutesPaper } from './minutes-paper'
import { StartMeetingDialog } from './start-meeting-dialog'

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-05T09:00:00Z') }))
afterEach(() => void vi.useRealTimers())

const MEETING: MeetingView = {
  id: 'meeting-1',
  documentId: 'a-102',
  startedBy: 'user_miriam',
  startedAt: '2026-12-04T09:00:00.000Z',
  day: '2026-12-04',
  endedAt: null,
  people: [
    { personId: 'user_miriam', name: 'Miriam Hofer', label: null, external: false, present: true },
    { personId: 'user_anna', name: 'Anna Berger', label: null, external: false, present: true },
    { personId: 'guest_jakob', name: 'Jakob Huber', label: 'Structural', external: true, present: true },
    { personId: 'guest_lena', name: 'Lena Gruber', label: 'MEP', external: true, present: false },
    { personId: 'guest_andreas', name: 'Andreas Lang', label: 'Client', external: true, present: false },
  ],
  sheets: [],
}

describe('the meeting header', () => {
  it('names who is absent by trade, and the meeting day', () => {
    expect(absentNames(MEETING.people)).toBe('MEP, Client')
    render(<MeetingStatus meeting={{ day: '2026-12-04', sheets: [{ documentId: 'a', name: 'A', items: [] }, { documentId: 'b', name: 'B', items: [] }] }} />)
    expect(screen.getByTestId('meeting-status')).toHaveTextContent(/^Meeting · 4 Dec · sheet set$/)
  })
})

describe('StartMeetingDialog', () => {
  it('starts nothing from a list that failed to load again', async () => {
    const proposal = vi.fn()
    proposal.mockResolvedValueOnce({ sheets: [{ documentId: 'a-102', name: 'A' }], people: [] }).mockRejectedValueOnce(new Error('offline'))
    const meeting = { proposal, start: vi.fn() }
    const dialog = (open: boolean) => <StartMeetingDialog open={open} onOpenChange={vi.fn()} documentId="a-102" me="user_miriam" meeting={meeting} />
    const { rerender } = render(dialog(true))
    await vi.waitFor(() => expect(screen.getByTestId('start-meeting-submit')).toBeEnabled())

    rerender(dialog(false))
    rerender(dialog(true))
    await screen.findByRole('alert')
    expect(screen.getByTestId('start-meeting-submit')).toBeDisabled()
  })
})

describe('MeetingRecord (v6)', () => {
  const annotation = {
    id: 'item-12',
    status: 'open' as const,
    authorKind: 'person' as const,
    createdBy: 'guest_lena',
    createdByName: 'Lena Gruber',
    acceptedBy: null,
    assigneeUserId: null,
    assigneeName: null,
    dueOn: null,
    sharedWith: ['*'],
  }

  it('records the decision, who acts and by when, then goes on', async () => {
    const record = vi.fn(async () => ({}) as never)
    const onNext = vi.fn()
    render(
      <MeetingRecord
        meeting={{ meeting: MEETING, hiding: true, record, recordOf: () => null }}
        annotation={annotation}
        me="user_miriam"
        onNext={onNext}
      />
    )
    await userEvent.type(screen.getByTestId('meeting-record-decision'), '40 × 60 cm applies.')
    await userEvent.click(screen.getByTestId('meeting-record-assignee'))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /Anna Berger/ }))
    const due = screen.getByTestId('meeting-record-due')
    await userEvent.type(due, '2026-12-09')
    expect(screen.getByTestId('meeting-record-absent-raiser')).toHaveTextContent('Lena Gruber raised it and is absent')
    await userEvent.click(screen.getByTestId('meeting-record-submit'))
    expect(record).toHaveBeenCalledWith({ annotationId: 'item-12', decision: '40 × 60 cm applies.', assigneeUserId: 'user_anna', dueOn: '2026-12-09' })
    expect(onNext).toHaveBeenCalled()
  })

  it('closes with no change', async () => {
    const record = vi.fn(async () => ({}) as never)
    render(<MeetingRecord meeting={{ meeting: MEETING, hiding: true, record, recordOf: () => null }} annotation={annotation} me={null} />)
    await userEvent.click(screen.getByTestId('meeting-record-close'))
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ annotationId: 'item-12', close: true }))
  })

  it('records nothing on an office-only item while someone from outside is present', () => {
    render(
      <MeetingRecord
        meeting={{ meeting: MEETING, hiding: true, record: vi.fn(), recordOf: () => null }}
        annotation={{ ...annotation, createdBy: 'user_miriam', sharedWith: [] }}
        me={null}
      />
    )
    expect(screen.queryByTestId('meeting-record')).toBeNull()
  })
})

describe('recordedLine', () => {
  const record = {
    meetingId: 'meeting-1',
    annotationId: 'item-18',
    documentId: 'a-102',
    decision: 'Widen to 0.80 m.',
    assigneeId: 'user_anna',
    assigneeName: 'Anna Berger',
    dueOn: '2026-12-11',
    closed: false,
    recordedBy: 'user_miriam',
    recordedAt: '2026-12-04T09:30:00.000Z',
    day: '2026-12-04',
  }

  it('reads "Decided" until someone moves the item', () => {
    expect(recordedLine({ id: 'item-18', status: 'open', assigneeUserId: 'user_anna' }, record)).toBe(record)
    expect(recordedLine({ id: 'item-18', status: 'open', assigneeUserId: 'user_jakob' }, record)).toBeNull()
    expect(recordedLine({ id: 'item-18', status: 'open', assigneeUserId: 'user_anna', doneAt: '2026-12-05T08:00:00.000Z' }, record)).toBeNull()
    expect(recordedLine({ id: 'item-18', status: 'resolved', assigneeUserId: 'user_anna' }, record)).toBeNull()
  })
})

const row = (number: number, overrides: Partial<MinutesItem> = {}): MinutesItem => ({
  annotationId: `item-${number}`,
  number,
  kind: 'correction',
  title: `Item ${number}`,
  decision: 'not_discussed',
  decisionText: null,
  actionBy: 'Anna Berger',
  dueOn: '2026-12-09',
  status: 'open',
  officeOnly: true,
  byAgent: false,
  pin: { page: 1, x: 0.2, y: 0.3 },
  ...overrides,
})

const MINUTES: MinutesContent = {
  copy: 'office',
  office: 'Architektur Muster ZT GmbH',
  project: 'Nordbahnstrasse Housing',
  sheet: 'A-102 Level 2 floor plan',
  documentId: 'a-102',
  revisionNumber: 3,
  asOf: '2026-12-04T15:00:00.000Z',
  day: '2026-12-04',
  meeting: {
    day: '2026-12-04',
    present: [{ personId: 'user_miriam', name: 'Miriam Hofer', label: null, external: false }],
    absent: [{ personId: 'guest_lena', name: 'Lena Gruber', label: 'MEP', external: true }],
  },
  items: [
    row(11, { title: 'Entrance doors: add EI2 30-C' }),
    row(12, { kind: 'question', decision: 'recorded', decisionText: '40 × 60 cm applies.', officeOnly: false }),
    row(18, { kind: 'suggestion', status: 'not_decided', byAgent: true, actionBy: 'Miriam Hofer', dueOn: null }),
  ],
  changes: {
    sinceRevision: 2,
    rows: [
      { annotationId: 'change-1', title: 'Room areas added to the stamps', answers: 1, notedBy: [], officeOnly: false, pin: null },
      { annotationId: 'change-2', title: 'Unit 11 hall widened by 28 cm', answers: null, notedBy: ['Miriam Hofer'], officeOnly: false, pin: null },
    ],
  },
  readings: [{ text: '54 doors read on 3 Dec.', officeOnly: true }],
  distribution: [{ personId: 'user_anna', name: 'Anna Berger', label: 'Architecture', external: false }],
  responses: [
    { name: 'Jakob Huber', label: 'Structural', follows: false, response: 'comments_proceed', respondedOn: '2026-12-02', dueOn: '2026-12-11' },
    { name: 'Lena Gruber', label: 'MEP', follows: false, response: null, respondedOn: null, dueOn: '2026-12-11' },
    { name: 'Andreas Lang', label: 'Client', follows: true, response: null, respondedOn: null, dueOn: '2026-12-11' },
  ],
  contents: ALL_CONTENTS,
  leftOut: null,
}

describe('MinutesPaper (v12, v12-print)', () => {
  it('prints the office copy with every item, the changes, the reading and the responses', () => {
    render(<MinutesPaper content={composeMinutes(MINUTES, 'office')} sheetImageUrl="https://example.test/thumb.png" />)
    const paper = screen.getByTestId('minutes-paper-office')
    expect(within(paper).getByRole('heading', { level: 2 })).toHaveTextContent('Review minutes')
    expect(paper).toHaveTextContent('As of 4 Dec 2026')
    expect(screen.getByTestId('minutes-meeting')).toHaveTextContent('Meeting 4 Dec · here: Miriam Hofer · absent: Lena Gruber (MEP)')
    expect(screen.getAllByTestId('minutes-item').map((tr) => tr.firstChild?.textContent)).toEqual(['11', '12', '18'])
    expect(screen.getByTestId('minutes-items')).toHaveTextContent('40 × 60 cm applies.')
    expect(screen.getByTestId('minutes-changes')).toHaveTextContent('2 changes since Revision 2')
    expect(within(screen.getByTestId('minutes-changes')).getAllByRole('row').slice(1).map((tr) => tr.firstChild?.textContent)).toEqual(['1', '△'])
    expect(screen.getByTestId('minutes-changes')).toHaveTextContent('answers no. 1 · closed')
    expect(screen.getByTestId('minutes-reading')).toHaveTextContent('54 doors')
    expect(screen.getByTestId('minutes-responses')).toHaveTextContent(
      'Responses · Structural: comments, proceed, 2 Dec · MEP: not yet given, due 11 Dec · Client: follows'
    )
    expect(screen.getAllByTestId('minutes-pin').map((pin) => pin.textContent)).toEqual(['11', '12', '18'])
    expect(screen.queryByTestId('minutes-left-out')).toBeNull()
  })

  it('leaves the sheet out when its thumbnail does not load', () => {
    render(<MinutesPaper content={composeMinutes(MINUTES, 'office')} sheetImageUrl="/api/documents/doc-1/image?v=thumb" />)
    const sheet = screen.getByRole('figure')
    fireEvent.error(within(sheet).getByRole('presentation', { hidden: true }))

    expect(screen.queryByRole('figure')).toBeNull()
  })

  it('prints the external copy with no office-only entry, and says how many it left out', () => {
    render(<MinutesPaper content={composeMinutes(MINUTES, 'external')} sheetImageUrl="https://example.test/thumb.png" />)
    const paper = screen.getByTestId('minutes-paper-external')
    expect(within(paper).getByRole('heading', { level: 2 })).toHaveTextContent('Review minutes · external copy')
    expect(screen.getAllByTestId('minutes-item').map((tr) => tr.firstChild?.textContent)).toEqual(['12'])
    expect(paper).not.toHaveTextContent('Entrance doors')
    expect(paper).not.toHaveTextContent('54 doors')
    expect(screen.getAllByTestId('minutes-pin').map((pin) => pin.textContent)).toEqual(['12'])
    expect(screen.getByTestId('minutes-left-out')).toHaveTextContent('3 office-only entries are not in this copy: 2 items and 1 reading.')
  })
})
