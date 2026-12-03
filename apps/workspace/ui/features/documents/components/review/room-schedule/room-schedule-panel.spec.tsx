import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import type { JSX } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import type { RoomScheduleComparison } from '@/lib/documents/room-schedule-compare-wire'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { useRoomScheduleCheck } from '../../../hooks/use-room-schedule-check'
import type { Finding } from '../../../lib/room-schedule-findings'
import { RoomSchedulePanel, panelShown } from './room-schedule-panel'
import { SchedulePicker } from './schedule-picker'

const PLAN = 'plan-1'
const LIST = 'list-1'

const room = (number: string, name: string, area: number | null, box: readonly number[] = [0.1, 0.2, 0.05, 0.03]) => ({
  source: PLAN,
  page: 2,
  box: [...box] as [number, number, number, number],
  number,
  name,
  area,
  area_text: area === null ? null : `${area} m²`,
  finish: null,
  lines: [number, name],
})
const row = (at: number, number: string | null, name: string, area: number | null) => ({
  row: at,
  sheet: null,
  page: null,
  number,
  name,
  area,
  area_text: area === null ? null : String(area),
  finish: null,
})

const COMPARISON: RoomScheduleComparison = {
  tolerance: { share: 0.005, floor_m2: 0.05 },
  columns: { number: 'Raum-Nr.', name: 'Bezeichnung', area: 'NF' },
  ignored_columns: ['Soll-Fläche'],
  schedule_rows: 4,
  counts: { matches: 1, differs: 1, undecided: 1, only_in_plan: 0, only_in_schedule: 1 },
  rooms: [
    {
      status: 'differs',
      matched_by: 'number',
      checks: { number: 'matches', name: 'matches', area: 'differs', finish: 'not_compared' },
      area_difference: -1.8,
      plan: room('1.01', 'Büro', 12.4),
      row: row(12, '1.01', 'Büro', 14.2),
    },
    {
      status: 'matches',
      matched_by: 'number',
      checks: { number: 'matches', name: 'matches', area: 'matches', finish: 'not_compared' },
      area_difference: 0,
      plan: room('1.02', 'Flur', 8, [0.4, 0.2, 0.05, 0.03]),
      row: row(13, '1.02', 'Flur', 8),
    },
    {
      status: 'undecided',
      matched_by: 'number',
      checks: { number: 'matches', name: 'matches', area: 'undecided', finish: 'not_compared' },
      area_difference: null,
      plan: room('1.03', 'WC', null, [0.6, 0.2, 0.05, 0.03]),
      row: row(14, '1.03', 'WC', 3),
    },
  ],
  only_in_plan: [],
  only_in_schedule: [row(15, '1.07', 'Archiv', 11)],
  ambiguous: [],
  unread: [{ source: PLAN, page: 3, reason: 'scan' }],
  documents: { [PLAN]: 'Grundriss_EG.pdf', [LIST]: 'Raumbuch.xlsx' },
}

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function Harness({ review, onShow }: { review: DocumentReview; onShow: (finding: Finding) => void }): JSX.Element {
  const check = useRoomScheduleCheck({ projectId: 'proj-1', documentId: PLAN })
  return (
    <>
      <button type="button" onClick={check.open}>
        open
      </button>
      {panelShown(check) && <RoomSchedulePanel check={check} review={review} onShow={onShow} />}
      <SchedulePicker check={check} />
    </>
  )
}

const fakeReview = (overrides: Partial<DocumentReview> = {}) =>
  ({
    documentId: PLAN,
    canAnnotate: true,
    annotations: [],
    createBatch: vi.fn().mockResolvedValue({ annotations: [{ id: 'mark-1' }], notRaised: [] }),
    select: vi.fn(),
    ...overrides,
  }) as unknown as DocumentReview

describe('the room schedule check in the review', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith('/api/documents')
        ? respond({
            documents: [
              { id: PLAN, filename: 'Grundriss_EG.pdf' },
              { id: LIST, filename: 'Raumbuch.xlsx' },
              { id: 'note', filename: 'Notiz.docx' },
            ],
            nextCursor: null,
          })
        : respond(COMPARISON)
    )
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => vi.unstubAllGlobals())

  async function runCheck(review = fakeReview(), onShow = vi.fn()) {
    render(<Harness review={review} onShow={onShow} />)
    await userEvent.click(screen.getByRole('button', { name: 'open' }))
    const picker = await screen.findByTestId('room-schedule-picker')
    await within(picker).findByText('Raumbuch.xlsx')
    expect(within(picker).queryByText('Notiz.docx')).not.toBeInTheDocument()
    expect(within(picker).queryByText('Grundriss_EG.pdf')).not.toBeInTheDocument()
    await userEvent.click(within(picker).getByRole('button', { name: 'Compare' }))
    await screen.findByTestId('room-schedule-group-differs')
    return { review, onShow }
  }

  it('offers to try again when the project’s files could not be loaded, and lists them then', async () => {
    const listed = fetchMock.getMockImplementation()!
    fetchMock.mockImplementationOnce(async () => respond({}, 500))
    render(<Harness review={fakeReview()} onShow={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'open' }))
    const picker = await screen.findByTestId('room-schedule-picker')
    fetchMock.mockImplementation(listed)
    await userEvent.click(await within(picker).findByTestId('room-schedule-picker-retry'))
    expect(await within(picker).findByText('Raumbuch.xlsx')).toBeInTheDocument()
  })

  it('compares this plan with the chosen list through the one operation', async () => {
    await runCheck()

    const [path, init] = fetchMock.mock.calls.find(([url]) => String(url).includes('room-schedule-compare'))!
    expect(path).toBe('/api/projects/proj-1/room-schedule-compare')
    expect(JSON.parse(init.body)).toEqual({ plans: [{ documentId: PLAN }], scheduleId: LIST })
  })

  it('counts each group, says the deviation in words and names what was not read', async () => {
    await runCheck()

    expect(screen.getByTestId('room-schedule-count-differs')).toHaveTextContent('Deviation1')
    expect(screen.getByTestId('room-schedule-count-only_in_schedule')).toHaveTextContent('Only in schedule1')
    const differs = screen.getByTestId('room-schedule-group-differs')
    expect(within(differs).getByText('Area plan 12.40 m², schedule 14.20 m²')).toBeInTheDocument()
    expect(screen.getByText('No area printed on the plan, so not decided')).toBeInTheDocument()
    expect(screen.getByTestId('room-schedule-unread')).toHaveTextContent('Grundriss_EG.pdf: page 3 is a scan')
    expect(screen.getByTestId('room-schedule-notes')).not.toHaveTextContent('Not compared')
    fireEvent.click(screen.getByTestId('room-schedule-how'))
    expect(screen.getByTestId('room-schedule-notes')).toHaveTextContent('Not compared: "Soll-Fläche"')
  })

  it('filters by a count and shows a room on the plan by click or keyboard', async () => {
    const { onShow } = await runCheck()

    await userEvent.click(screen.getByTestId('room-schedule-count-matches'))
    expect(screen.queryByTestId('room-schedule-group-differs')).not.toBeInTheDocument()
    const row = within(screen.getByTestId('room-schedule-group-matches')).getByRole('button')
    row.focus()
    await userEvent.keyboard('{Enter}')
    expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ number: '1.02', group: 'matches' }))
  })

  it('marks every deviation as a defect at its stamp, in one request, with the schedule row as basis', async () => {
    const { review } = await runCheck()

    await userEvent.click(screen.getByTestId('room-schedule-mark'))

    await waitFor(() => expect(screen.getByText('1 deviation marked')).toBeInTheDocument())
    expect(review.createBatch).toHaveBeenCalledTimes(1)
    expect(review.createBatch).toHaveBeenCalledWith([
      {
        page: 2,
        shape: 'region',
        x: 0.1,
        y: 0.2,
        w: 0.05,
        h: 0.03,
        kind: 'defect',
        body: 'Area plan 12.40 m², schedule 14.20 m²',
        basis: 'Room schedule "Raumbuch.xlsx", row 12',
        finding: 'deviation',
        subject: '1.01',
      },
    ])
    expect(screen.queryByTestId('not-raised-earlier')).not.toBeInTheDocument()
  })

  it('does not raise again a deviation set aside earlier, and says so with its reason', async () => {
    const notRaised = [
      {
        annotationId: 'ann_old',
        documentId: PLAN,
        number: 3,
        page: 2,
        body: 'Area plan 12.40 m², schedule 14.20 m²',
        reason: 'agreed_with_client',
        note: 'Wardrobe built in',
        setAsideBy: 'user_anna',
        setAsideByName: 'Anna Weber',
        setAsideAt: '2026-11-18T14:20:00.000Z',
      },
    ]
    const review = fakeReview({ createBatch: vi.fn().mockResolvedValue({ annotations: [], notRaised }) } as Partial<DocumentReview>)
    await runCheck(review)

    await userEvent.click(screen.getByTestId('room-schedule-mark'))

    const earlier = await screen.findByTestId('not-raised-earlier')
    expect(screen.queryByText('0 deviations marked')).not.toBeInTheDocument()
    expect(earlier).toHaveTextContent('One set aside earlier, not raised again')
    await userEvent.click(within(earlier).getByText('Show'))
    expect(earlier).toHaveTextContent('Agreed with the client · Wardrobe built in · Anna Weber')
  })

  it('does not mark a deviation twice', async () => {
    const marked = {
      kind: 'defect',
      page: 2,
      body: 'Area plan 12.40 m², schedule 14.20 m²',
      status: 'open',
    }
    await runCheck(fakeReview({ annotations: [marked] as unknown as DocumentReview['annotations'] }))

    expect(screen.getByTestId('room-schedule-mark')).toBeDisabled()
    expect(screen.getByText('Every deviation is already marked.')).toBeInTheDocument()
  })

  it('says why a check was refused', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith('/api/documents')
        ? respond({ documents: [{ id: LIST, filename: 'Raumbuch.xlsx' }], nextCursor: null })
        : respond({ error: 'x', code: 'UNPROCESSABLE', details: { reason: 'restricted_folder' } }, 422)
    )
    render(<Harness review={fakeReview()} onShow={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'open' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Compare' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Files in a restricted folder are not read here.')
  })
})
