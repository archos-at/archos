import { describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'

import type { AwaitingStateResponse, PendingMentionView } from '@/lib/mentions/types'
import { AwaitingBanner } from './AwaitingBanner'
import { PRODUCT_NAME } from '@/lib/brand'

const person = (id: string, name: string) => ({
  userId: id,
  name,
  email: `${id}@example.com`,
  profilePictureUrl: null,
})

const request = (overrides: Partial<PendingMentionView> = {}): PendingMentionView => ({
  id: 'r-1',
  person: person('u-anna', 'Anna Weber'),
  requestedBy: person('u-matthias', 'Matthias Bigl'),
  note: null,
  anchorId: 'm-9',
  createdAt: new Date(Date.now() - 20 * 60_000).toISOString(),
  ...overrides,
})

const state = (
  pending: PendingMentionView[],
  awaitingMe = false,
): AwaitingStateResponse => ({ pending, awaitingMe })

describe('AwaitingBanner — the silence is explained (MN-8)', () => {
  test('renders nothing when nothing is awaited — the agent is free to answer', () => {
    const { container } = render(<AwaitingBanner awaiting={state([])} onRelease={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  test('renders nothing when the state has not loaded yet', () => {
    const { container } = render(<AwaitingBanner awaiting={null} onRelease={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  test('names who is awaited, says why the agent is quiet, and who asked, and since when', () => {
    render(<AwaitingBanner awaiting={state([request()])} onRelease={vi.fn()} />)
    expect(screen.getByText('Waiting for Anna Weber')).toBeInTheDocument()
    expect(screen.getByText(`${PRODUCT_NAME} is holding off until someone answers.`)).toBeInTheDocument()
    expect(screen.getByText('Asked by Matthias Bigl')).toBeInTheDocument()
    expect(screen.getByText(/^since /)).toBeInTheDocument()
  })

  test('gives each row its own since-time, not the oldest request’s', () => {
    render(
      <AwaitingBanner
        awaiting={state([
          request({ id: 'r-1', createdAt: '2026-07-29T07:15:00Z' }),
          request({
            id: 'r-2',
            person: person('u-tobias', 'Tobias Kern'),
            createdAt: '2026-07-29T09:40:00Z',
          }),
        ])}
        onRelease={vi.fn()}
      />,
    )
    const rows = screen.getAllByTestId('awaiting-person')
    const times = rows.map((row) => within(row).getByText(/^since /).textContent)
    expect(times[0]).not.toEqual(times[1])
    expect(rows[0].querySelector('time')).toHaveAttribute('datetime', '2026-07-29T07:15:00Z')
    expect(rows[1].querySelector('time')).toHaveAttribute('datetime', '2026-07-29T09:40:00Z')
  })

  test('tells two waits on the same person apart by name', () => {
    render(
      <AwaitingBanner
        awaiting={state([
          request({ id: 'r-1', createdAt: '2026-07-29T07:15:00Z' }),
          request({
            id: 'r-2',
            requestedBy: person('u-lena', 'Lena Fuchs'),
            createdAt: '2026-07-29T09:40:00Z',
          }),
        ])}
        onRelease={vi.fn()}
      />,
    )
    const buttons = screen.getAllByRole('button', { name: /^Continue without Anna Weber/ })
    expect(buttons).toHaveLength(2)
    const labels = buttons.map((button) => button.getAttribute('aria-label'))
    expect(labels.every((label) => label?.includes('waiting since'))).toBe(true)
    expect(new Set(labels).size).toBe(2)
  })

  test('several outstanding requests name everyone and list them per person (MN-10)', () => {
    render(
      <AwaitingBanner
        awaiting={state([
          request(),
          request({ id: 'r-2', person: person('u-markus', 'Markus Hofer') }),
        ])}
        onRelease={vi.fn()}
      />,
    )
    expect(screen.getByText('Waiting for Anna Weber, Markus Hofer')).toBeInTheDocument()
    expect(screen.getAllByTestId('awaiting-person')).toHaveLength(2)
  })
})

describe('AwaitingBanner — always a way out (MN-9)', () => {
  test('any participant can release the whole wait', async () => {
    const user = userEvent.setup()
    const onRelease = vi.fn(async () => true)
    render(
      <AwaitingBanner
        awaiting={state([
          request(),
          request({ id: 'r-2', person: person('u-markus', 'Markus Hofer') }),
        ])}
        onRelease={onRelease}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Continue without waiting' }))
    await waitFor(() => expect(onRelease).toHaveBeenCalledTimes(2))
    expect(onRelease).toHaveBeenCalledWith('r-1')
    expect(onRelease).toHaveBeenCalledWith('r-2')
  })

  test('a refused release says so instead of looking like a dead button', async () => {
    const user = userEvent.setup()
    render(<AwaitingBanner awaiting={state([request()])} onRelease={async () => false} />)

    await user.click(screen.getByRole('button', { name: 'Continue without Anna Weber' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The wait could not be released.')
  })

  test('a release that throws is reported the same way', async () => {
    const user = userEvent.setup()
    render(
      <AwaitingBanner
        awaiting={state([request()])}
        onRelease={async () => {
          throw new Error('offline')
        }}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Continue without Anna Weber' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The wait could not be released.')
  })
})

describe('AwaitingBanner — asking back', () => {
  test('offers it to the person being asked, naming who to ask', () => {
    render(
      <AwaitingBanner
        awaiting={state([request()], true)}
        onRelease={vi.fn()}
        onAskBack={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: 'Ask Matthias Bigl back' })).toBeInTheDocument()
  })

  test('hands the asker back to the caller, so the composer can address them', async () => {
    const user = userEvent.setup()
    const onAskBack = vi.fn()
    render(
      <AwaitingBanner
        awaiting={state([request()], true)}
        onRelease={vi.fn()}
        onAskBack={onAskBack}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Ask Matthias Bigl back' }))

    expect(onAskBack).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u-matthias', name: 'Matthias Bigl' }),
    )
  })

  test('stays away when several people asked — "ask whom back?" has no honest answer', () => {
    render(
      <AwaitingBanner
        awaiting={state(
          [
            request(),
            request({ id: 'r-2', person: person('u-tobias', 'Tobias Kern') }),
          ],
          true,
        )}
        onRelease={vi.fn()}
        onAskBack={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: /Ask .* back/ })).not.toBeInTheDocument()
  })
})
