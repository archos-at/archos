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
  x: 0.5,
  y: 0.5,
  w: null,
  h: null,
  title: null,
  body: `Point ${number}`,
  status: 'open',
  assigneeName: null,
  dueOn: null,
  canEdit: true,
  ...fields,
})
const INPUT = { query: { projectId: 'project-1', status: 'open' } }

const PICTURE = { content: [{ type: 'resource' as const, resource: { uri: 'x', mimeType: 'image/jpeg', blob: 'QUJD' } }] }

describe('OpenPointsView', () => {
  it('settles a point with Enter, on the status the person saw, and tells the assistant', async () => {
    const { app, calls, told } = specApp((name, args) => name === 'open-points-page' ? PICTURE : answerOf({ annotation: point(1, { status: args.status }) }))
    render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks: [point(1)], nextCursor: null })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    await userEvent.type(screen.getByLabelText('Note in the thread'), 'Checked on site.{Enter}')
    await waitFor(() => expect(screen.getByTestId('open-point')).toHaveAttribute('data-status', 'resolved'))
    expect(calls.filter(([name]) => name !== 'open-points-page')).toEqual([['open-points-update', { documentId: 'd-1', id: 'p-1', status: 'resolved', expectedStatus: 'open', note: expect.stringContaining('Checked on site.') }]])
    expect(told).toEqual([expect.stringContaining('#1 on "EG.pdf" (p-1) is now resolved')])
  })

  const issue = (number: number, fields: object = {}) => ({ id: `i-${number}`, projectId: 'project-1', number, body: `Issue ${number}`, status: 'open', assigneeName: 'Anna', dueOn: null, url: `https://app.example.test/i/${number}`, ...fields })

  it('lists the points that stand on no document, and opens one where it can be settled', async () => {
    const { app, openLink } = specApp(() => answerOf({}))
    render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks: [], issues: [issue(1), issue(2)], total: 2, nextCursor: null })} />)
    expect(screen.queryByTestId('open-points-none')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('2 points wait for a decision')
    const [first] = screen.getAllByTestId('open-point-loose')
    expect(first).toHaveTextContent('Issue 1')
    await userEvent.click(within(first as HTMLElement).getByRole('button'))
    expect(openLink).toHaveBeenCalledWith({ url: 'https://app.example.test/i/1' })
  })

  it('counts both kinds in the headline, and names no figure while some are not listed', () => {
    const { app } = specApp(() => PICTURE)
    const marks = [point(1, { status: 'resolved' })]
    const { unmount } = render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks, issues: [issue(1)], nextCursor: null })} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('1 point waits for a decision')
    unmount()
    render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks, issues: [issue(1)], issuesNotListed: 7, nextCursor: null })} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Open points')
    expect(screen.getByText('7 more are not listed here.')).toBeInTheDocument()
  })

  it('says that nothing is open only when neither kind is', () => {
    render(<OpenPointsView app={specApp(() => answerOf({})).app} input={INPUT} result={answerOf({ marks: [], issues: [], total: 0, nextCursor: null })} />)
    expect(screen.getByTestId('open-points-none')).toBeInTheDocument()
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
    const names = screen.getAllByTestId('open-point').map((row) => within(row).queryAllByRole('button').slice(1).map((button) => button.textContent))
    expect(names).toEqual([['Accept', 'Dismiss', 'Ask about this'], ['Reopen'], []])
  })

  it('reads on from the cursor with the assistant’s own filter', async () => {
    const { app, calls } = specApp(() => answerOf({ marks: [point(2)], nextCursor: null }))
    render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks: [point(1)], nextCursor: 'c-2' })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(screen.getAllByTestId('open-point')).toHaveLength(2))
    expect(calls.filter(([name]) => name !== 'open-points-page')).toEqual([['project-annotation-list', { query: { projectId: 'project-1', status: 'open', cursor: 'c-2' } }]])
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('pins every point of the sheet on it, and turns to another point’s sheet when that one is picked', async () => {
    const { app, calls } = specApp(() => PICTURE)
    const marks = [point(1), point(2), point(3, { documentId: 'd-2', documentName: 'OG.pdf', page: 4 })]
    render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks, nextCursor: null })} />)
    expect(await screen.findByAltText('EG.pdf, page 1')).toBeInTheDocument()
    expect(screen.getAllByTestId('point-sheet-pin').map((pin) => pin.textContent)).toEqual(['1', '2'])
    await userEvent.click(within(screen.getByTestId('open-points-list')).getByRole('button', { name: 'Show point 3' }))
    expect(await screen.findByAltText('OG.pdf, page 4')).toBeInTheDocument()
    expect(calls.map(([, args]) => [args.id, args.page])).toEqual([['d-1', 1], ['d-2', 4]])
  })

  it('leaves the list alone when the file has no page to draw', async () => {
    const { app } = specApp(() => refusalWith(415))
    render(<OpenPointsView app={app} input={INPUT} result={answerOf({ marks: [point(1)], nextCursor: null })} />)
    await waitFor(() => expect(screen.queryByTestId('point-sheet')).toBeNull())
    expect(screen.getByTestId('open-point')).toBeInTheDocument()
  })
})
