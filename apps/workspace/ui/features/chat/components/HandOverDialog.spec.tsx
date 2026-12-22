import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { notePointHandedOver } from '../stores/handed-points-store'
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
    await user.type(screen.getByTestId('issue-due'), '01/15/2027')
    await user.tab()
    await user.click(screen.getByTestId('hand-over-submit'))
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
    const [path, init] = fetchMock.mock.calls.find(([, sent]) => sent?.method === 'POST') ?? []
    expect(path).toBe('/api/projects/p1/issues')
    expect(JSON.parse(String(init.body))).toMatchObject({ conversationId: 'c1', messageId: 'm1', body: 'Fluchtweg 3 m zu lang. Bitte prüfen.', assigneeUserId: null, dueOn: '2027-01-15' })
  })

  it.each(['02/31/2027', '13/32/2026'])('stays open and says so at the field when %s does not exist', async (typed) => {
    fetchMock.mockImplementation(async () => reply(PEOPLE))
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<HandOverDialog from={FROM} onClose={onClose} />)
    await user.type(screen.getByTestId('issue-due'), typed)
    await user.click(screen.getByTestId('hand-over-submit'))
    expect(await screen.findByTestId('issue-due-error')).toHaveTextContent(`There is no ${typed}.`)
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
    expect(onClose).not.toHaveBeenCalled()
  })

  it.each([
    ['2026-12-24', '2026-12-24', '2026-12-24', '12/24/2026'],
    ['24.12.2026', '24.12.2026', '2026-12-24', '12/24/2026'],
    ['24.12.', '24.12.', '2026-12-24', '12/24/2026'],
    ['12/24', '12/24/', '2026-12-24', '12/24/2026'],
  ])('takes %s as it was typed and sends it', async (typed, kept, dueOn, shown) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T09:00:00') })
    try {
      fetchMock.mockImplementation(async (_path: string, init?: RequestInit) => (init?.method === 'POST' ? reply({ issue: ISSUE }, 201) : reply(PEOPLE)))
      const onClose = vi.fn()
      const user = userEvent.setup()
      render(<HandOverDialog from={FROM} onClose={onClose} />)
      const field = screen.getByTestId('issue-due')
      await user.type(field, typed)
      expect(field).toHaveValue(kept)
      await user.tab()
      expect(field).toHaveValue(shown)
      await user.click(screen.getByTestId('hand-over-submit'))
      await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
      const [, init] = fetchMock.mock.calls.find(([, sent]) => sent?.method === 'POST') ?? []
      expect(JSON.parse(String(init.body))).toMatchObject({ dueOn })
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a dot date that does not exist as typed, says so and stays open', async () => {
    fetchMock.mockImplementation(async () => reply(PEOPLE))
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<HandOverDialog from={FROM} onClose={onClose} />)
    const field = screen.getByTestId('issue-due')
    await user.type(field, '31.02.2027')
    expect(field).toHaveValue('31.02.2027')
    await user.click(screen.getByTestId('hand-over-submit'))
    expect(await screen.findByTestId('issue-due-error')).toHaveTextContent('There is no 31.02.2027.')
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('gives the keyboard back to the press that opened it', async () => {
    fetchMock.mockImplementation(async () => reply(PEOPLE))
    function Answer() {
      const [handing, setHanding] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setHanding(true)}>As an open point</button>
          {handing && <HandOverDialog from={FROM} onClose={() => setHanding(false)} />}
        </>
      )
    }
    const user = userEvent.setup()
    render(<Answer />)
    const opener = screen.getByRole('button', { name: 'As an open point' })
    await user.click(opener)
    await user.keyboard('{Escape}')
    await vi.waitFor(() => expect(opener).toHaveFocus())
  })

  it('asks first when somebody handed this answer over meanwhile, and sends again only once that is meant', async () => {
    const taken = { ...ISSUE, number: 2, body: 'Fluchtweg 3 m zu lang.  Dringend.', assigneeUserId: 'bert', assigneeName: 'Bert', messageId: 'm-taken' }
    const sent: unknown[] = []
    fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { again?: boolean }
        sent.push(body.again)
        return body.again ? reply({ issue: ISSUE }, 201) : reply({ error: 'no', code: 'CONFLICT', details: { reason: 'answer-already-handed-over' } }, 409)
      }
      return path.includes('conversationId=') ? reply({ issues: [taken], nextCursor: null }) : reply(PEOPLE)
    })
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<HandOverDialog from={{ ...FROM, messageId: 'm-taken' }} onClose={onClose} />)
    await user.type(screen.getByTestId('hand-over-body'), ' Dringend.')
    await user.click(screen.getByTestId('hand-over-submit'))
    expect(await screen.findByTestId('handed-points')).toHaveTextContent('Open point 2 · Bert · Open')
    await user.click(screen.getByTestId('hand-over-again'))
    expect(screen.getByTestId('hand-over-body')).toHaveValue('Fluchtweg 3 m zu lang. Dringend.')
    await user.click(screen.getByTestId('hand-over-submit'))
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(sent).toEqual([undefined, true])
  })

  it('takes another passage of an answer straight to the form, and asks only about exactly the same one', async () => {
    fetchMock.mockImplementation(async () => reply(PEOPLE))
    notePointHandedOver({ ...ISSUE, status: 'open', number: 3, body: 'Podest  zu\nschmal.', assigneeUserId: 'bert', assigneeName: 'Bert', messageId: 'm-two' })
    const passage = (text: string) => <HandOverDialog key={text} from={{ ...FROM, messageId: 'm-two', text, passage: true }} onClose={vi.fn()} />
    const { rerender } = render(passage('Tür zu niedrig.'))
    expect(screen.getByTestId('hand-over-submit')).toBeVisible()
    expect(screen.getByTestId('points-of-this-answer')).toHaveTextContent('From this answer: Point 3 · Bert')
    expect(screen.queryByTestId('handed-points')).not.toBeInTheDocument()

    rerender(passage('Podest zu schmal.'))
    expect(await screen.findByTestId('handed-points')).toHaveTextContent('Open point 3')
    expect(screen.getByRole('dialog')).toHaveTextContent('Exactly this text is already an open point')

    rerender(<HandOverDialog key="whole" from={{ ...FROM, messageId: 'm-two' }} onClose={vi.fn()} />)
    expect(await screen.findByTestId('handed-points')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveTextContent('Something from this answer was already handed over')
  })

  it('closes on cancel when nothing was written', async () => {
    fetchMock.mockImplementation(async () => reply(PEOPLE))
    const onClose = vi.fn()
    render(<HandOverDialog from={{ ...FROM, messageId: 'm-unsent' }} onClose={onClose} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('asks before it drops what was written, and keeps it when the person goes on', async () => {
    fetchMock.mockImplementation(async () => reply(PEOPLE))
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<HandOverDialog from={{ ...FROM, messageId: 'm-unsent' }} onClose={onClose} />)
    await user.type(screen.getByTestId('hand-over-body'), ' Bitte prüfen.')
    await user.keyboard('{Escape}')
    expect(await screen.findByTestId('unsaved-edit-confirm')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await vi.waitFor(() => expect(screen.queryByTestId('unsaved-edit-confirm')).not.toBeInTheDocument())
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('hand-over-body')).toHaveValue('Fluchtweg 3 m zu lang. Bitte prüfen.')

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(await screen.findByTestId('unsaved-edit-confirm'))
    expect(onClose).toHaveBeenCalledOnce()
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
