import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { saveMinutes } from '@/lib/review-meetings/client'
import { ALL_CONTENTS, type MinutesDraftResponse, type MinutesRead } from '@/lib/review-meetings/wire'
import { MinutesPage } from './minutes-page'

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/lib/review-meetings/client', () => ({ minutesBcfHref: () => '/bcf', saveMinutes: vi.fn() }))

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-05T09:00:00Z') }))
afterEach(() => void vi.useRealTimers())

const ANNA = { personId: 'user_anna', name: 'Anna Berger', label: null, external: false, ticked: true }
const JAKOB = { personId: 'guest_jakob', name: 'Jakob Huber', label: 'Structural', external: true, ticked: true }

const draft = (candidates: MinutesDraftResponse['candidates']): MinutesDraftResponse => ({
  content: {
    copy: 'office',
    office: 'Architektur Muster ZT GmbH',
    project: null,
    sheet: 'A-102',
    documentId: 'a-102',
    revisionNumber: 3,
    asOf: '2026-12-04T15:00:00.000Z',
    day: '2026-12-04',
    meeting: null,
    items: [],
    changes: { sinceRevision: null, rows: [] },
    readings: [],
    distribution: [],
    responses: [],
    contents: ALL_CONTENTS,
    leftOut: null,
  },
  candidates,
})

const saved = (sentAt: string | null): MinutesRead => ({
  minutes: {
    id: 'minutes-1',
    reviewId: null,
    meetingId: null,
    asOf: '2026-12-04T15:00:00.000Z',
    day: '2026-12-04',
    sentAt,
    sentDay: sentAt ? '2026-12-04' : null,
  },
  content: draft([]).content,
})

const show = (props: { draft: MinutesDraftResponse } | { saved: MinutesRead }) =>
  render(<MinutesPage documentId="a-102" sheet="A-102" revisionNumber={3} backHref={null} sheetImageUrl={null} canWrite print={false} {...props} />)

describe('sending minutes', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sends only when a colleague is ticked, and says that a guest gets the PDF by hand', async () => {
    show({ draft: draft([ANNA, JAKOB]) })
    expect(screen.getByTestId('minutes-send')).toBeEnabled()
    expect(screen.getByTestId('minutes-send-hint')).toHaveTextContent('they get the PDF from you')

    await userEvent.click(screen.getByRole('checkbox', { name: /Anna Berger/ }))

    expect(screen.getByTestId('minutes-send')).toBeDisabled()
    expect(screen.getByTestId('minutes-save')).toBeEnabled()
  })

  it('says so when the minutes were kept but reached nobody', async () => {
    vi.mocked(saveMinutes).mockResolvedValue(saved(null))
    show({ draft: draft([ANNA]) })
    await userEvent.click(screen.getByTestId('minutes-send'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('could not be delivered')))
  })

  it('reads as sent only when it was', () => {
    show({ saved: saved(null) })
    expect(screen.getByTestId('minutes-saved-note')).toHaveTextContent(/^Saved 4 Dec\.$/)
  })
})
