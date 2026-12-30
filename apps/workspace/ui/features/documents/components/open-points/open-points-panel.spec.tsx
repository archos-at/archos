import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }) }))
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))
const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace, back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/app/projects/proj_1/open-points',
  useSearchParams: () => nav.params,
}))

import { toast } from 'sonner'
import { render, screen, within } from '@/test-utils'
import { captureDownloads } from '@/test-utils/downloads'
import { capturePosthog } from '@/lib/analytics/posthog'
import type { ProjectMarksResponse, ProjectMarkView } from '@/lib/annotations/project-types'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { UndecidedLine } from '@/features/decisions/components/undecided-line'
import { OpenPointsPanel } from './open-points-panel'
import { TOOL_ROW_SEARCH_CLASS } from '../file-search-bar'

const mark = (overrides: Partial<ProjectMarkView> = {}): ProjectMarkView => ({
  id: `${overrides.documentId ?? 'doc_a'}_${overrides.number ?? 1}`,
  documentId: 'doc_a',
  documentName: 'Grundriss EG.pdf',
  projectId: 'proj_1',
  projectName: 'Wohnhaus Lend',
  number: 1,
  page: 2,
  shape: 'point',
  x: 0.5,
  y: 0.5,
  w: null,
  h: null,
  kind: 'defect',
  body: 'Fluchttür zu schmal',
  basis: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: null,
  assigneeName: null,
  dueOn: null,
  revisionNumber: 2,
  onCurrentRevision: true,
  createdBy: 'user_anna',
  createdByName: 'Anna Berger',
  createdAt: '2026-10-07T08:00:00.000Z',
  updatedAt: '2026-10-07T08:00:00.000Z',
  acceptedBy: null,
  acceptedByName: null,
  closedBy: null,
  closedByName: null,
  closedAt: null,
  delegatedBy: null,
  delegatedByName: null,
  delegatedAt: null,
  replies: [],
  canEdit: true,
  canDelete: false,
  ...overrides,
})

const PAGE: ProjectMarksResponse = {
  marks: [
    mark({ number: 1, assigneeName: 'Bernd Huber' }),
    mark({ number: 3, body: 'Brandabschnitt prüfen' }),
    mark({ documentId: 'doc_b', documentName: 'Schnitt A-A.pdf', number: 2, body: 'Höhenkote fehlt' }),
  ],
  issues: [],
  nextCursor: null,
}

const ISSUE = {
  id: 'i1', projectId: 'proj_1', projectName: 'Wohnhaus Lend', number: 1, body: 'Fluchtweg zu lang', status: 'open' as const, assigneeUserId: null, assigneeName: null, dueOn: null,
  createdBy: 'anna', createdByName: 'Anna', createdAt: '2026-12-20T10:00:00.000Z', closedByName: null, closedAt: null,
}

const fetchMock = vi.fn()
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  vi.clearAllMocks()
  nav.params = new URLSearchParams()
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () => answer(PAGE))
  vi.stubGlobal('fetch', fetchMock)
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:protokoll'), revokeObjectURL: vi.fn() })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.stubEnv('TZ', 'UTC')
})

const show = (initial: ProjectMarksResponse | null = PAGE) =>
  render(
    <ProjectSectionFrame projectId="proj_1" projectName="Lend" pathname="/app/projects/proj_1/open-points">
      <OpenPointsPanel projectId="proj_1" currentUserId="user_anna" initial={initial} />
    </ProjectSectionFrame>
  )

const backOf = (href: string | null) => new URL(href ?? '', 'https://example.test').searchParams.get('back')
const HERE = '/app/projects/proj_1/open-points'

describe('OpenPointsPanel', () => {
  it('groups the marks by document, each row a link into that document’s review at the mark', () => {
    show()

    const documents = screen.getAllByTestId('open-points-document')
    expect(documents.map((section) => within(section).getByRole('heading').textContent)).toEqual([
      'Grundriss EG.pdf',
      'Schnitt A-A.pdf',
    ])
    const rows = within(documents[0]).getAllByTestId('open-point-row')
    expect(rows).toHaveLength(2)
    const row = new URL(rows[0].getAttribute('href') ?? '', 'https://example.test')
    expect(`${row.pathname}?${row.searchParams.toString()}`).toBe(
      `/app/projects/proj_1/files?doc=doc_a&review=1&mark=doc_a_1&back=${encodeURIComponent(HERE)}`
    )
    expect(rows[0]).toHaveTextContent('Fluchttür zu schmal')
    expect(rows[0]).toHaveTextContent('Bernd Huber')
    expect(rows[0]).toHaveTextContent('Page 2')
    const whole = within(documents[1]).getByRole('link', { name: 'Open “Schnitt A-A.pdf”' })
    expect(whole.getAttribute('href')).toContain('/app/projects/proj_1/files?doc=doc_b&review=1')
    expect(backOf(whole.getAttribute('href'))).toBe(HERE)
  })

  it('reads the first page again on mount, quietly: Back from a review shows what was closed there', async () => {
    fetchMock.mockImplementation(async () => answer({ marks: [PAGE.marks[2]], nextCursor: null }))
    show()
    expect(screen.getAllByTestId('open-point-row')).toHaveLength(3)
    expect(fetchMock).toHaveBeenCalledWith('/api/issues?projectId=proj_1', { method: 'GET' })
    await vi.waitFor(() => expect(screen.getAllByTestId('open-point-row')).toHaveLength(1))
  })

  it('reads it again when the tab comes back into view', async () => {
    show()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    fetchMock.mockImplementation(async () => answer({ marks: [], nextCursor: null }))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(await screen.findByText('Nothing open')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the filters in the address, so a review closed from a row comes back to them', async () => {
    nav.params = new URLSearchParams('assignee=me')
    const replaceState = vi.spyOn(window.history, 'replaceState')
    fetchMock.mockImplementation(async () => answer(PAGE))
    const user = userEvent.setup()
    show()
    await vi.waitFor(() => expect(screen.getAllByTestId('open-point-row')).toHaveLength(3))
    expect(fetchMock).toHaveBeenCalledWith('/api/issues?projectId=proj_1&assignee=me', { method: 'GET' })

    await user.click(screen.getByTestId('open-points-due-overdue'))
    expect(replaceState).toHaveBeenLastCalledWith(null, '', `${HERE}?assignee=me&due=overdue`)
    expect(nav.replace).not.toHaveBeenCalled()
    await vi.waitFor(() =>
      expect(backOf(screen.getAllByTestId('open-point-row')[0].getAttribute('href'))).toBe(`${HERE}?assignee=me&due=overdue`)
    )
    replaceState.mockRestore()
  })

  it('says which words of a text a mark is about, where a mark on a sheet says its page', () => {
    const onWords = mark({ number: 5, page: 1, passage: { exact: 'Die Tür ist 80 cm breit', prefix: '', suffix: '' } })
    show({ marks: [onWords, mark({ number: 6 })], issues: [], nextCursor: null })

    expect(screen.getAllByTestId('mark-row-words').map((words) => words.textContent)).toEqual(['Die Tür ist 80 cm breit'])
    expect(screen.queryByText('Page 1')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('review-row-meta')[1]).toHaveTextContent('Page 2')
  })

  it('names each row by its number and state for a screen reader, as the review list does', () => {
    show({
      marks: [mark({ number: 1 }), mark({ number: 4, kind: 'question', authorKind: 'piloti', status: 'proposed' })],
      issues: [],
      nextCursor: null,
    })

    const rows = screen.getAllByTestId('open-point-row')
    expect(rows[0].querySelector('[data-slot="comment-pin"]')).toHaveAttribute('aria-hidden')
    expect(rows[0]).toHaveAccessibleName(/^Annotation 1\. Fluchttür zu schmal/)
    expect(rows[1]).toHaveAccessibleName(/^Annotation 4 · proposal\. /)
  })

  it('reads the list again for „For you" and says when nothing is in that selection', async () => {
    const user = userEvent.setup()
    show()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    fetchMock.mockImplementation(async () => answer({ marks: [], nextCursor: null }))

    expect(screen.getByTestId('open-points-assignee-me')).toHaveTextContent('For you')
    await user.click(screen.getByTestId('open-points-assignee-me'))

    expect(fetchMock).toHaveBeenCalledWith('/api/issues?projectId=proj_1&assignee=me', { method: 'GET' })
    expect(await screen.findByText('Nothing in this selection')).toBeInTheDocument()
  })

  it('keeps the rows on screen, marked busy, while a filter is read again', async () => {
    const user = userEvent.setup()
    show()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    let arrive: (response: Response) => void = () => {}
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (arrive = resolve)))

    await user.click(screen.getByTestId('open-points-assignee-me'))

    const rows = screen.getAllByTestId('open-point-row')
    expect(rows).toHaveLength(3)
    expect(rows[0].closest('[aria-busy="true"]')).not.toBeNull()
    expect(screen.queryByRole('status', { name: 'Loading open points' })).not.toBeInTheDocument()
    arrive(answer({ marks: [PAGE.marks[2]], nextCursor: null }))
    await vi.waitFor(() => expect(screen.getAllByTestId('open-point-row')).toHaveLength(1))
    expect(screen.getByTestId('open-point-row').closest('[aria-busy="true"]')).toBeNull()
  })

  it('cannot be asked for another page of the old selection while the new one is read', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async () => answer({ ...PAGE, nextCursor: 'cursor_1' }))
    show({ ...PAGE, nextCursor: 'cursor_1' })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.getByTestId('load-more-button')).toBeInTheDocument()
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}))

    await user.click(screen.getByTestId('open-points-assignee-me'))

    expect(screen.getAllByTestId('open-point-row').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('load-more-button')).not.toBeInTheDocument()
  })

  it('shows the spinner, not an older selection’s rows, when a failed read is tried again', async () => {
    const user = userEvent.setup()
    show()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    fetchMock.mockResolvedValueOnce(answer({ error: 'down', code: 'UNAVAILABLE' }, 503))
    await user.click(screen.getByTestId('open-points-assignee-me'))
    const retry = await screen.findByTestId('open-points-retry')
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}))

    await user.click(retry)

    expect(screen.getByRole('status', { name: 'Loading open points' })).toBeInTheDocument()
    expect(screen.queryByTestId('open-point-row')).not.toBeInTheDocument()
  })

  it('says a failed read failed, and reads again on „Try again"', async () => {
    fetchMock.mockResolvedValueOnce(answer({ error: 'down', code: 'UNAVAILABLE' }, 503))
    const user = userEvent.setup()
    show(null)

    expect(await screen.findByText('The open points could not be loaded.')).toBeInTheDocument()
    await user.click(screen.getByTestId('open-points-retry'))

    expect(await screen.findAllByTestId('open-point-row')).toHaveLength(3)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('says the day a handed over point was made on the reader’s clock, as its dialog does', () => {
    vi.stubEnv('TZ', 'Europe/Vienna')
    show({ marks: [], issues: [{ ...ISSUE, createdAt: '2026-05-04T22:30:00.000Z' }], nextCursor: null })
    expect(screen.getByTestId('issue-row')).toHaveTextContent('May 5, 2026')
  })

  it('lists the points handed over from chats, and opens one with its answer and no way into a closed chat', async () => {
    const issue = ISSUE
    const list = { marks: [], issues: [issue], nextCursor: null }
    let replyFails = false
    const said = (id: string, body: string, createdByName: string) => ({ id, body, createdBy: createdByName.toLowerCase(), createdByName, byAgent: false, createdAt: issue.createdAt })
    const detail = { issue, canChange: true, replies: [said('r1', 'Welche Tür?', 'Bert')], answer: { content: 'Es sind 43 m.', answeredAt: issue.createdAt, metadata: {} }, answerWithheld: false, chat: null }
    fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return answer({ issue: { ...issue, status: 'resolved', closedAt: issue.createdAt, closedByName: 'Bert' } })
      if (path.endsWith('/issues/i1/replies')) return replyFails ? answer({ error: 'x', code: 'INTERNAL' }, 500) : answer({ reply: said('r2', 'Die zum Hof.', 'Anna') }, 201)
      if (path.endsWith('/issues/i1')) return answer(detail)
      return answer(path.includes('/assignees') ? { people: [], nextCursor: null } : list)
    })
    const user = userEvent.setup()
    show(list)
    expect(screen.queryByText('Nothing open')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('issue-row'))
    expect(await screen.findByTestId('issue-answer')).toHaveTextContent('Es sind 43 m.')
    expect(screen.queryByTestId('issue-open-chat')).not.toBeInTheDocument()

    const thread = screen.getByTestId('issue-replies')
    expect(thread).toHaveTextContent('Welche Tür?')
    await user.type(within(thread).getByRole('textbox'), 'Die zum Hof.')
    await user.keyboard('{Escape}')
    await user.click(await screen.findByRole('button', { name: 'Keep editing' }))
    expect(within(thread).getByRole('textbox')).toHaveValue('Die zum Hof.')

    replyFails = true
    await user.click(within(thread).getByRole('button', { name: 'Send' }))
    await vi.waitFor(() => expect(thread).toHaveTextContent('Could not be sent. Your text is still here.'))
    expect(within(thread).getByRole('textbox')).toHaveValue('Die zum Hof.')
    replyFails = false
    await user.click(within(thread).getByRole('button', { name: 'Send' }))
    await vi.waitFor(() => expect(thread).toHaveTextContent(/Welche Tür\?.*Anna.*Die zum Hof\./))
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/proj_1/issues/i1/replies', expect.objectContaining({ body: JSON.stringify({ body: 'Die zum Hof.' }) }))

    await user.click(screen.getByTestId('issue-resolve'))
    await vi.waitFor(() => expect(screen.queryByTestId('issue-dialog')).not.toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/proj_1/issues/i1', expect.objectContaining({ body: JSON.stringify({ status: 'resolved', expectedStatus: 'open' }) }))

    const [announced, options] = vi.mocked(toast).mock.calls.at(-1)!
    expect(announced).toBe('Point resolved.')
    ;(options!.action as unknown as { onClick: () => void }).onClick()
    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/projects/proj_1/issues/i1', expect.objectContaining({ body: JSON.stringify({ status: 'open', expectedStatus: 'resolved' }) }))
    )
  })

  const openIssue = async (issue: Record<string, unknown>, canChange = true) => {
    let body = String(issue.body)
    fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        const sent = JSON.parse(String(init.body)) as { body?: string; status?: string }
        body = sent.body ?? body
        return answer({ issue: { ...issue, body, status: sent.status ?? issue.status } })
      }
      if (path.endsWith('/issues/i1')) return answer({ issue, canChange, replies: [], answer: null, answerWithheld: false, chat: null })
      return answer(path.includes('/assignees') ? { people: [], nextCursor: null } : { marks: [], issues: [issue], nextCursor: null })
    })
    const user = userEvent.setup()
    show({ marks: [], issues: [issue as never], nextCursor: null })
    await user.click(screen.getByTestId('issue-row'))
    await screen.findByTestId('issue-body')
    return user
  }

  it('corrects the wording of a point in its dialog, and asks before unsaved words are lost', async () => {
    const user = await openIssue(ISSUE)
    await user.click(screen.getByRole('button', { name: 'Edit text' }))
    const field = screen.getByTestId('issue-body-field')
    expect(field).toHaveValue('Fluchtweg zu lang')
    await user.clear(field)
    expect(screen.getByTestId('issue-body-save')).toBeDisabled()
    await user.type(field, 'Fluchtweg um 3 m kürzen')
    await user.keyboard('{Escape}')
    await user.click(await screen.findByRole('button', { name: 'Keep editing' }))
    await user.click(screen.getByTestId('issue-body-save'))

    expect(await screen.findByTestId('issue-body')).toHaveTextContent('Fluchtweg um 3 m kürzen')
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/proj_1/issues/i1', expect.objectContaining({ body: JSON.stringify({ body: 'Fluchtweg um 3 m kürzen', expectedStatus: 'open' }) }))
    await user.keyboard('{Escape}')
    await vi.waitFor(() => expect(screen.queryByTestId('issue-dialog')).not.toBeInTheDocument())
  })

  it.each([
    ['a reader who may not change it', ISSUE, false],
    ['a closed one', { ...ISSUE, status: 'resolved', closedAt: ISSUE.createdAt, closedByName: 'Bert' }, true],
  ])('offers no new wording to %s', async (_case, issue, canChange) => {
    await openIssue(issue, canChange)
    expect(screen.queryByTestId('issue-body-edit')).not.toBeInTheDocument()
  })

  it('finds the closed ones again, says who closed them and when, and exports no list of open points from them', async () => {
    const closed = { ...ISSUE, status: 'resolved' as const, dueOn: '2026-01-05', closedAt: '2026-12-22T10:00:00.000Z', closedByName: 'Bert' }
    fetchMock.mockImplementation(async (path: string) => answer(path.includes('status=closed') ? { marks: [], issues: [closed], nextCursor: null } : PAGE))
    const user = userEvent.setup()
    show()
    await user.click(screen.getByTestId('open-points-due-overdue'))
    await user.click(screen.getByTestId('open-points-closed'))

    expect(await screen.findByTestId('issue-row')).toHaveTextContent('Resolved by Bert on Dec 22, 2026')
    expect(screen.getByTestId('issue-row')).not.toHaveTextContent('overdue')
    expect(fetchMock).toHaveBeenLastCalledWith('/api/issues?projectId=proj_1&status=closed', { method: 'GET' })
    expect(screen.queryByTestId('open-points-export')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('open-points-all'))
    expect(await screen.findAllByTestId('open-point-row')).toHaveLength(3)
    expect(screen.getByTestId('open-points-export')).toBeInTheDocument()
  })

  it('keeps showing the chosen filter when a point is brought back after the filter changed', async () => {
    const user = await openIssue(ISSUE)
    await user.click(screen.getByTestId('issue-dismiss'))
    await vi.waitFor(() => expect(screen.queryByTestId('issue-dialog')).not.toBeInTheDocument())
    await user.click(screen.getByTestId('open-points-closed'))
    fetchMock.mockClear()
    const [announced, options] = vi.mocked(toast).mock.calls.at(-1)!
    expect(announced).toBe('Point dismissed.')
    ;(options!.action as unknown as { onClick: () => void }).onClick()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(fetchMock).toHaveBeenLastCalledWith('/api/issues?projectId=proj_1&status=closed', { method: 'GET' })
  })

  it('opens on the closed ones from a kept link', async () => {
    nav.params = new URLSearchParams('status=closed')
    fetchMock.mockImplementation(async () => answer({ marks: [], nextCursor: null }))
    show(null)
    expect(await screen.findByText('Nothing closed yet')).toBeInTheDocument()
  })

  it('says since when a point is overdue, from a chat and on a document', () => {
    show({ marks: [mark({ dueOn: '2025-03-04' })], issues: [{ ...ISSUE, dueOn: '2025-03-05' }], nextCursor: null })
    expect(screen.getByTestId('issue-row')).toHaveTextContent(/overdue since .*5.*2025/)
    expect(screen.getByTestId('open-point-row')).toHaveTextContent(/overdue since .*4.*2025/)
  })

  it('does not call it all clear while decisions wait', () => {
    fetchMock.mockImplementation(async () => answer({ marks: [], nextCursor: null }))
    render(<OpenPointsPanel projectId="proj_1" currentUserId="user_1" initial={{ marks: [], issues: [], nextCursor: null }} alsoOpen={<UndecidedLine projectId="proj_1" questions={2} unconfirmed={1} />} />)
    expect(screen.queryByText('Nothing open')).not.toBeInTheDocument()
    expect(screen.queryByText('No open points')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Under Decisions: 2 open questions, one not confirmed yet' })).toHaveAttribute('href', '/app/projects/proj_1/files/decisions?undecided')
  })

  it('says nothing is open when the project has nothing open', async () => {
    fetchMock.mockImplementation(async () => answer({ marks: [], nextCursor: null }))
    show({ marks: [], issues: [], nextCursor: null })
    expect(screen.getByText('Nothing open')).toBeInTheDocument()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  })

  it('reads the next page from where the last one stopped', async () => {
    fetchMock.mockImplementation(async () => answer({ ...PAGE, nextCursor: 'abc' }))
    const user = userEvent.setup()
    show({ ...PAGE, nextCursor: 'abc' })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    fetchMock.mockImplementation(async () =>
      answer({ marks: [mark({ documentId: 'doc_b', documentName: 'Schnitt A-A.pdf', number: 9 })], nextCursor: null })
    )

    await user.click(screen.getByTestId('load-more-button'))

    expect(fetchMock).toHaveBeenCalledWith('/api/issues?projectId=proj_1&cursor=abc', { method: 'GET' })
    await vi.waitFor(() => expect(screen.getAllByTestId('open-point-row')).toHaveLength(4))
    expect(screen.getAllByTestId('open-points-document')).toHaveLength(2)
  })

  it('exports the Protokoll with the filters on screen, and says why one was refused', async () => {
    fetchMock.mockResolvedValueOnce(answer(PAGE))
    fetchMock.mockResolvedValueOnce(answer(PAGE))
    fetchMock.mockResolvedValueOnce(
      new Response(new Blob(['# x']), {
        status: 200,
        headers: { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('Offene Punkte – Lend.md')}` },
      })
    )
    const downloads = captureDownloads()
    const user = userEvent.setup()
    show()

    await user.click(screen.getByTestId('open-points-due-overdue'))
    await user.click(screen.getByRole('button', { name: 'Export open points' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Markdown' }))

    expect(fetchMock).toHaveBeenLastCalledWith('/api/projects/proj_1/annotations/export?due=overdue&format=md')
    await vi.waitFor(() => expect(downloads).toEqual([{ href: 'blob:protokoll', download: 'Offene Punkte – Lend.md' }]))
    expect(capturePosthog).toHaveBeenCalledTimes(1)
    expect(capturePosthog).toHaveBeenCalledWith('report_exported', { kind: 'open_points', format: 'md' })

    fetchMock.mockResolvedValueOnce(answer({ error: 'x', code: 'UNPROCESSABLE', details: { reason: 'too-many-marks' } }, 422))
    await user.click(screen.getByRole('button', { name: 'Export open points' }))
    await user.click(await screen.findByRole('menuitem', { name: 'PDF' }))
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Too many open points for one export. Narrow them with a filter.')
    )
    expect(capturePosthog).toHaveBeenCalledTimes(1)
  })
})

describe('filing the project’s Protokoll', () => {
  const filed = (restricted: boolean) => {
    const uploads: FormData[] = []
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/projects/proj_1/annotations/export')) {
        return new Response(new Blob(['%PDF']), { status: 200, headers: { 'content-type': 'application/pdf' } })
      }
      if (url === '/api/documents/upload') {
        uploads.push(init?.body as FormData)
        return answer({ documentId: 'doc_filed', unchanged: false })
      }
      return answer({ ...PAGE, restricted })
    })
    return uploads
  }
  const showFiling = () =>
    render(
      <ProjectSectionFrame projectId="proj_1" projectName="Lend" pathname="/app/projects/proj_1/open-points">
        <OpenPointsPanel projectId="proj_1" currentUserId="user_anna" initial={PAGE} filing={{ projectName: 'Lend' }} />
      </ProjectSectionFrame>
    )

  it('files the Protokoll the filters show into the project root, through the upload, named after the project and the day', async () => {
    const uploads = filed(false)
    const user = userEvent.setup()
    showFiling()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    await user.click(screen.getByTestId('open-points-due-overdue'))
    await user.click(screen.getByRole('button', { name: 'Export open points' }))
    await user.click(await screen.findByRole('menuitem', { name: 'File in the project' }))

    await vi.waitFor(() => expect(uploads).toHaveLength(1))
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/proj_1/annotations/export?due=overdue&format=pdf')
    const form = uploads[0]!
    expect(form.get('projectId')).toBe('proj_1')
    expect(form.get('folderId')).toBeNull()
    expect((form.get('file') as File).name).toMatch(/^Open points – Lend – \d{4}-\d{2}-\d{2}\.pdf$/)
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/^Filed as “Open points – Lend – /), expect.anything())
    )
  })

  it('withholds it, and says why, while the selection quotes a document not everyone in the project may open', async () => {
    const uploads = filed(true)
    const user = userEvent.setup()
    showFiling()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    await user.click(screen.getByRole('button', { name: 'Export open points' }))
    const item = await screen.findByTestId('open-points-export-file')
    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(item).toHaveTextContent('some points are on documents not everyone in the project may open')
    expect(item.querySelector('svg')).toBeNull()
    await user.click(item)
    expect(uploads).toHaveLength(0)
  })

  it('is not offered where the reader may not file into the project root', async () => {
    filed(false)
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Export open points' }))
    await screen.findByRole('menuitem', { name: 'PDF' })
    expect(screen.queryByTestId('open-points-export-file')).toBeNull()
  })

  describe('the search in the tool row', () => {
    const rows = () => screen.queryAllByTestId('open-point-row').map((row) => row.textContent ?? '')

    it('filters the listed points by their text, their document’s name and their assignee, and keeps the query in the address', async () => {
      const replaceState = vi.spyOn(window.history, 'replaceState')
      const user = userEvent.setup()
      show()
      const field = within(screen.getByTestId('open-points-tools')).getByRole('textbox', { name: 'Filter open points by text, document or assignee' })
      expect(field).toHaveAttribute('placeholder', 'Search the open points …')
      expect(field.closest('form')).toHaveClass(...TOOL_ROW_SEARCH_CLASS.split(' '))

      await user.type(field, 'brandabschnitt')
      expect(rows()).toEqual([expect.stringContaining('Brandabschnitt prüfen')])
      expect(screen.getByTestId('open-points-search-status')).toHaveTextContent('1 match')
      expect(replaceState).toHaveBeenLastCalledWith(null, '', `${HERE}?q=brandabschnitt`)

      await user.clear(field)
      await user.type(field, 'schnitt a-a')
      expect(rows()).toEqual([expect.stringContaining('Höhenkote fehlt')])

      await user.clear(field)
      await user.type(field, 'huber')
      expect(rows()).toEqual([expect.stringContaining('Fluchttür zu schmal')])
      expect(screen.getAllByTestId('open-points-document')).toHaveLength(1)
    })

    it('says in its own empty state that nothing matches, and its button or Escape clears the search', async () => {
      const user = userEvent.setup()
      show()
      const field = screen.getByRole('textbox', { name: 'Filter open points by text, document or assignee' })
      await user.type(field, 'statik')
      expect(screen.getByTestId('open-points-no-match')).toHaveTextContent('No open point matches “statik”')
      expect(rows()).toEqual([])
      await user.click(within(screen.getByTestId('open-points-no-match')).getByRole('button', { name: 'Clear search' }))
      expect(field).toHaveValue('')
      expect(rows()).toHaveLength(3)

      await user.type(field, 'statik')
      await user.keyboard('{Escape}')
      expect(field).toHaveValue('')
      expect(rows()).toHaveLength(3)
    })

    it('starts with the query the address holds, so a reload or the way back from a review keeps it', () => {
      nav.params = new URLSearchParams('q=h%C3%B6henkote')
      show()
      expect(screen.getByRole('textbox', { name: 'Filter open points by text, document or assignee' })).toHaveValue('höhenkote')
      expect(rows()).toEqual([expect.stringContaining('Höhenkote fehlt')])
      expect(backOf(screen.getAllByTestId('open-point-row')[0].getAttribute('href'))).toBe(`${HERE}?q=h%C3%B6henkote`)
    })
  })
})
