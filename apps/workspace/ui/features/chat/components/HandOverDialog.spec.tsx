import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { HandOverDialog } from './HandOverDialog'

const FROM = { projectId: 'p1', conversationId: 'c1', messageId: 'm1', text: 'Fluchtweg 3 m zu lang.' }
const PEOPLE = { people: [{ userId: 'bert', name: 'Bert', email: null, you: false }], nextCursor: null }
const ISSUE = {
  id: 'i1', projectId: 'p1', number: 4, body: 'x', status: 'open', assigneeUserId: null, assigneeName: null, dueOn: '2027-01-15',
  createdBy: 'anna', createdByName: 'Anna', createdAt: '2026-12-20T10:00:00.000Z', closedByName: null, closedAt: null,
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

describe('handing an answer over', () => {
  it('sends the edited finding with its date and closes', async () => {
    fetchMock.mockImplementation(async (_path: string, init?: RequestInit) => (init?.method === 'POST' ? reply({ issue: ISSUE }, 201) : reply(PEOPLE)))
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<HandOverDialog from={FROM} onClose={onClose} />)
    await user.type(screen.getByTestId('hand-over-body'), ' Bitte prüfen.')
    await user.type(screen.getByTestId('issue-due'), '2027-01-15')
    await user.tab()
    await user.click(screen.getByTestId('hand-over-submit'))
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
    const [path, init] = fetchMock.mock.calls.find(([, sent]) => sent?.method === 'POST') ?? []
    expect(path).toBe('/api/projects/p1/issues')
    expect(JSON.parse(String(init.body))).toMatchObject({ conversationId: 'c1', messageId: 'm1', body: 'Fluchtweg 3 m zu lang. Bitte prüfen.', assigneeUserId: null })
  })

  it('says why an answer from restricted material stays, and keeps what was written', async () => {
    fetchMock.mockImplementation(async (_path: string, init?: RequestInit) =>
      init?.method === 'POST' ? reply({ error: 'no', code: 'CONFLICT', details: { reason: 'answer-not-for-the-project' } }, 409) : reply(PEOPLE)
    )
    const user = userEvent.setup()
    render(<HandOverDialog from={FROM} onClose={vi.fn()} />)
    await user.click(screen.getByTestId('hand-over-submit'))
    expect(await screen.findByTestId('hand-over-error')).toHaveTextContent('draws on material not everyone in the project may open')
    expect(screen.getByTestId('hand-over-body')).toHaveValue(FROM.text)
  })

  it('tells a person who may not write in the project before they send', async () => {
    fetchMock.mockImplementation(async () => reply({ error: 'Not found', code: 'NOT_FOUND' }, 404))
    render(<HandOverDialog from={FROM} onClose={vi.fn()} />)
    expect(await screen.findByTestId('hand-over-error')).toHaveTextContent('You may not add points in this project.')
    expect(screen.getByTestId('hand-over-submit')).toBeDisabled()
  })
})
