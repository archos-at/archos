import { act, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { toast } from 'sonner'
import { PlatformAccessProvider } from '@/features/platform/platform-access'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import type { PlatformLessonView } from '@/lib/platform-lessons/types'
import { applyLessonUpdate, PlatformLessons } from './platform-lessons'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

const lesson = (id: string, status: PlatformLessonView['status']): PlatformLessonView => ({
  id,
  content: `Lesson ${id}`,
  category: 'inaccurate',
  status,
  heldReason: null,
  reportCount: 2,
  orgCount: 1,
  firstReportedAt: '2026-08-19T09:00:00Z',
  lastReportedAt: '2026-08-20T09:00:00Z',
  activatedAt: null,
  activatedBy: null,
  retiredAt: null,
  retiredReason: null,
  rootCauseStatus: 'open',
  rootCauseNote: null,
  createdAt: '2026-08-19T09:00:00Z',
  updatedAt: '2026-08-20T09:00:00Z',
})

const OVERVIEW = {
  lessons: [lesson('a', 'candidate'), lesson('b', 'active')],
  counts: { candidate: 1, active: 1, retired: 0 },
}

const fetchMock = vi.fn()

describe('PlatformLessons', () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockReset()
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        const id = url.split('/').pop() ?? ''
        const base = OVERVIEW.lessons.find((row) => row.id === id)
        return json({ lesson: { ...base, ...JSON.parse(String(init.body)) } })
      }
      return json(OVERVIEW)
    })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  test('a failed retire keeps the confirm open', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === 'PATCH' ? json({}, 500) : json(OVERVIEW)
    )
    render(<PlatformLessons />)
    const row = await screen.findByTestId('lesson-b')
    await userEvent.click(within(row).getByRole('button', { name: 'Retire' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retire' }))

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true)
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  test.each<[string, Response]>([
    ['answer', json({ lesson: lesson('a', 'candidate'), events: [], reports: [] })],
    ['failure', json({}, 500)],
  ])('a late %s for the lesson opened before leaves the open history alone', async (_kind, late) => {
    let answerA: (response: Response) => void = () => undefined
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/platform/lessons/a') return new Promise<Response>((resolve) => { answerA = resolve })
      if (url === '/api/platform/lessons/b') return json({ lesson: lesson('b', 'active'), events: [], reports: [] })
      return json(OVERVIEW)
    })
    render(<PlatformLessons />)
    const openTrail = async (id: string): Promise<void> =>
      userEvent.click(within(await screen.findByTestId(`lesson-${id}`)).getByRole('button', { name: /Trail/ }))

    await openTrail('a')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await openTrail('b')
    expect(await within(await screen.findByRole('dialog')).findByText(/Lesson b/)).toBeInTheDocument()

    await act(async () => answerA(late))
    expect(within(screen.getByRole('dialog')).getByText(/Lesson b/)).toBeInTheDocument()
    expect(toast.error).not.toHaveBeenCalled()
  })

  test('read-only staff can open the history but not change a lesson', async () => {
    render(
      <PlatformAccessProvider permissions={[PLATFORM_PERMISSIONS.settingsView]}>
        <PlatformLessons />
      </PlatformAccessProvider>
    )
    const row = await screen.findByTestId('lesson-a')
    expect(within(row).queryByRole('button', { name: 'Activate' })).toBeNull()
    expect(within(row).getByRole('button', { name: /Trail/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Process backlog/ })).toBeNull()
  })
})

describe('applyLessonUpdate', () => {
  test('moves one unit between the status counts', () => {
    const next = applyLessonUpdate(OVERVIEW, { ...lesson('a', 'active') })
    expect(next.counts).toEqual({ candidate: 0, active: 2, retired: 0 })
    expect(next.lessons.find((row) => row.id === 'a')?.status).toBe('active')
  })
})
