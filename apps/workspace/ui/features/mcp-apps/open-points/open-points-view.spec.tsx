import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { answerOf, refusalWith, specApp } from '../host/spec-app'
import { OpenPointsView } from './open-points-view'

const point = (number: number, fields: object = {}) => ({
  id: `p-${number}`,
  documentId: 'd-1',
  documentName: 'EG.pdf',
  number,
  page: 1,
  title: null,
  body: `Point ${number}`,
  status: 'open',
  assigneeName: null,
  dueOn: null,
  canEdit: true,
  ...fields,
})
const INPUT = { params: { id: 'project-1' }, query: { status: 'open' } }

describe('OpenPointsView', () => {
  it('settles a point with Enter, on the status the person saw, and tells the assistant', async () => {
    const { app, calls, told } = specApp((_name, args) => answerOf({ annotation: point(1, { status: args.status }) }))
    render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks: [point(1)], nextCursor: null })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    await userEvent.type(screen.getByLabelText('Note in the thread'), 'Checked on site.{Enter}')
    await waitFor(() => expect(screen.getByTestId('open-point')).toHaveAttribute('data-status', 'resolved'))
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual(['open-points-update', { documentId: 'd-1', id: 'p-1', status: 'resolved', expectedStatus: 'open', note: expect.stringContaining('Checked on site.') }])
    expect(told).toEqual([expect.stringContaining('#1 on "EG.pdf" (p-1) is now resolved')])
  })

  it('submits no form: a host’s sandbox blocks them', async () => {
    const { app } = specApp(() => answerOf({}))
    const { container } = render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks: [point(1)], nextCursor: null })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(container.querySelector('form')).toBeNull()
  })

  it('keeps the point as it was when someone else changed it first', async () => {
    const { app, told } = specApp(() => refusalWith(409))
    render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks: [point(1)], nextCursor: null })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await userEvent.click(within(screen.getByTestId('open-point-note')).getByRole('button', { name: 'Dismiss' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone changed this point')
    expect(screen.getByTestId('open-point')).toHaveAttribute('data-status', 'open')
    expect(told).toEqual([])
  })

  it('offers what fits the status, and nothing to a reader', () => {
    const marks = [point(1, { status: 'proposed' }), point(2, { status: 'resolved' }), point(3, { canEdit: false })]
    render(<OpenPointsView app={specApp(() => answerOf({})).app} input={INPUT} result={answerOf({ marks, nextCursor: null })} />)
    const names = screen.getAllByTestId('open-point').map((row) => within(row).queryAllByRole('button').map((button) => button.textContent))
    expect(names).toEqual([['Accept', 'Dismiss'], ['Reopen'], []])
  })

  it('reads on from the cursor with the assistant’s own filter', async () => {
    const { app, calls } = specApp(() => answerOf({ marks: [point(2)], nextCursor: null }))
    render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks: [point(1)], nextCursor: 'c-2' })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(screen.getAllByTestId('open-point')).toHaveLength(2))
    expect(calls).toEqual([['project-annotation-list', { params: { id: 'project-1' }, query: { status: 'open', cursor: 'c-2' } }]])
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })
})
