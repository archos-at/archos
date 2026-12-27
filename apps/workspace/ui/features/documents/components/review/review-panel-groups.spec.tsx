// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { beforeEach, describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { render, screen, within } from '@/test-utils'
import { useChatStore } from '@/features/chat/store'
import { Harness, scriptedRoom, serve, view } from './review.fixtures'

beforeEach(() => useChatStore.setState({ currentUserId: 'user_me' }))

const forAnna = { assigneeUserId: 'user_anna', assigneeName: 'Anna Berger' }
const dotted = () =>
  within(screen.getByTestId('sheet'))
    .getAllByTestId('review-pin')
    .filter((pin) => pin.hasAttribute('data-outside'))
    .map((pin) => pin.getAttribute('aria-label')?.match(/^Annotation (\d+)/)?.[1])

describe('the list, grouped by who has the ball', () => {
  it('opens on what waits on you; opening a person’s work closes it and turns every other pin on the sheet into a dot', async () => {
    serve([
      view({ id: 'mine', number: 1, assigneeUserId: 'user_me', assigneeName: 'Miriam Hofer' }),
      view({ id: 'anna_1', number: 2, ...forAnna }),
      view({ id: 'anna_2', number: 3, ...forAnna }),
      view({ id: 'loose', number: 4 }),
    ])
    render(<Harness transport={scriptedRoom().transport} />)

    const you = await screen.findByRole('button', { name: 'Waiting on you · 1' })
    expect(you).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByTestId('review-row')).toHaveLength(1)
    expect(dotted()).toEqual([])

    await userEvent.click(screen.getByRole('button', { name: 'Waiting on Anna Berger · 2' }))
    expect(you).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getAllByTestId('review-row')).toHaveLength(2)
    expect(dotted()).toEqual(['1', '4'])

    await userEvent.click(screen.getByRole('button', { name: 'Not assigned · 1' }))
    expect(dotted()).toEqual([])
  })

  it('says under a folded person’s group since when it is overdue', async () => {
    serve([
      view({ id: 'mine', number: 1, assigneeUserId: 'user_me' }),
      view({ id: 'late', number: 2, ...forAnna, dueOn: '2020-01-06' }),
      view({ id: 'later', number: 3, ...forAnna, dueOn: '2020-01-09' }),
    ])
    render(<Harness transport={scriptedRoom().transport} />)

    const anna = (await screen.findAllByTestId('review-group')).find((group) => group.dataset.group === 'person:user_anna')
    expect(within(anna as HTMLElement).getByTestId('review-group-late')).toHaveTextContent(/^overdue since .*6/)
  })

  it('names who is in the review and holds nothing, the reader left out, and counts them when the names would not fit', async () => {
    serve([
      view({ id: 'mine', number: 1, assigneeUserId: 'user_me' }),
      view({ id: 'jakob', number: 2, createdBy: 'user_jakob', createdByName: 'Jakob Huber', status: 'resolved' }),
    ])
    const { unmount } = render(<Harness transport={scriptedRoom().transport} />)
    expect(await screen.findByTestId('review-also')).toHaveTextContent(/^Also in this review · Jakob Huber$/)
    unmount()

    serve([
      view({ id: 'mine', number: 1, assigneeUserId: 'user_me' }),
      view({ id: 'jakob', number: 2, createdBy: 'user_jakob', createdByName: 'Jakob Huber', status: 'resolved' }),
      view({ id: 'anna', number: 3, createdBy: 'user_anna', createdByName: 'Anna Berger' }),
    ])
    render(<Harness transport={scriptedRoom().transport} />)
    const also = await screen.findByTestId('review-also')
    expect(also).toHaveTextContent(/^Also in this review · 2/)
    expect(within(also).getAllByTestId('person-avatar')).toHaveLength(2)
  })
})

describe('reminding who holds an item', () => {
  const openAnna = async () => {
    serve([view({ id: 'mine', number: 1, assigneeUserId: 'user_me' }), view({ id: 'anna_1', number: 2, ...forAnna })])
    render(<Harness transport={scriptedRoom().transport} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Waiting on Anna Berger · 1' }))
  }

  it('says under the row who was reminded, and keeps the row readable', async () => {
    server.use(http.post('/api/documents/:id/annotations/:annotationId/remind', () => HttpResponse.json({ reminded: 'user_anna' })))
    await openAnna()

    await userEvent.click(screen.getByTestId('review-row-remind'))
    expect(await screen.findByTestId('review-row-reminded')).toHaveTextContent('Reminded Anna Berger')
    expect(screen.queryByTestId('review-row-remind')).toBeNull()
  })

  it('offers no Remind for a guest, who has no inbox to be reminded in', async () => {
    serve([view({ id: 'mine', number: 1, assigneeUserId: 'user_me' }), view({ id: 'max_1', number: 2, assigneeUserId: 'guest_max', assigneeName: 'Max Ortner' })])
    render(<Harness transport={scriptedRoom().transport} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Waiting on Max Ortner · 1' }))

    expect(screen.getAllByTestId('review-row')).toHaveLength(1)
    expect(screen.queryByTestId('review-row-remind')).toBeNull()
  })

  it('offers Remind again when the reminder failed', async () => {
    server.use(http.post('/api/documents/:id/annotations/:annotationId/remind', () => HttpResponse.json({ error: 'down' }, { status: 503 })))
    await openAnna()

    await userEvent.click(screen.getByTestId('review-row-remind'))
    expect(await screen.findByTestId('review-row-reminded')).toHaveTextContent('Could not remind. Try again.')
    expect(screen.getByTestId('review-row-remind')).toBeInTheDocument()
  })
})
