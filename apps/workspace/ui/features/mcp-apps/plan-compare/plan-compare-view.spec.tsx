import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { answerOf, refusalWith, specApp } from '../host/spec-app'
import { WHOLE_SHEET, zoomAround, zoomBetween, zoomMoved, zoomOnto } from '../host/zoom'
import { comparedPageOf, olderTransform, pairOfInput } from './compare-result'
import { PlanCompareView } from './plan-compare-view'
import { lookAt, restingPlace } from './plan-stage'

const INPUT = { params: { id: 'newer-1' }, body: { older: 'older-1', page: 2 } }
const region = (label: string, triage?: string) => ({ page: 2, x: 0.4, y: 0.4, w: 0.1, h: 0.1, label, ...(triage ? { triage } : {}) })
const compared = (labels: string[]) =>
  answerOf({ older_name: 'B.pdf', newer_name: 'C.pdf', method: 'geometry', alignment: [1, 0, 0, 1, 0.1, 0], summary: ['Changes.'], regions: labels.map((label) => region(label)) })
const picture = { content: [{ type: 'resource' as const, resource: { uri: 'x', mimeType: 'image/jpeg', blob: 'QUJD' } }] }

describe('the compared pair', () => {
  it('is read from the call the assistant made', () => {
    expect(pairOfInput(INPUT)).toEqual({ newer: 'newer-1', older: 'older-1', page: 2 })
    expect(pairOfInput({ params: { id: 'newer-1' } })).toBeNull()
  })

  it('keeps the alignment the route answers', () => {
    expect(comparedPageOf(compared(['New wall']))?.alignment).toEqual([1, 0, 0, 1, 0.1, 0])
  })

  it('is unreadable without its two names, or refused', () => {
    expect(comparedPageOf(answerOf({ regions: [] }))).toBeNull()
    expect(comparedPageOf(refusalWith(404))).toBeNull()
  })
})

describe('where things stand on the sheet', () => {
  it('turns shares of the page into the box’s pixels, for a page that is not square', () => {
    expect(olderTransform([1, 0.2, 0.3, 1, 0.1, 0.5], 1000, 500)).toBe('matrix(1, 0.1, 0.6, 1, 100, 250)')
    expect(olderTransform(null, 1000, 500)).toBe('none')
  })

  it('zooms a change into view and never past the sheet’s edge', () => {
    const corner = zoomOnto({ x: 0, y: 0.95, w: 0.05, h: 0.05 })
    expect(corner.scale).toBe(6)
    expect(corner.x).toBe(0)
    expect(corner.y).toBe(5)
    expect(zoomOnto({ x: 0, y: 0, w: 1, h: 1 })).toEqual(WHOLE_SHEET)
  })

  it('keeps the room around a small change in view when asked to come no closer', () => {
    expect(zoomOnto({ x: 0.4, y: 0.4, w: 0.05, h: 0.05 }, 2.4).scale).toBe(2.4)
  })

  it('rests the divider beside the change that is open, and in the middle without one', () => {
    const change = { page: 1, x: 0.4, y: 0.4, w: 0.1, h: 0.1, label: 'New wall' }
    const { scale, x } = lookAt(change)
    expect(restingPlace(change)).toBeLessThan(change.x * scale - x)
    expect(restingPlace(null)).toBe(0.5)
  })

  it('travels from one zoom to the next in a straight line', () => {
    expect(zoomBetween(WHOLE_SHEET, { scale: 3, x: 1, y: 2 }, 0.5)).toEqual({ scale: 2, x: 0.5, y: 1 })
  })

  it('zooms around the pointer, and stops at the sheet’s edge when moved', () => {
    expect(zoomAround(WHOLE_SHEET, 2, 0.25, 0.5)).toEqual({ scale: 2, x: 0.25, y: 0.5 })
    expect(zoomAround({ scale: 2, x: 0.25, y: 0.5 }, 0.5)).toEqual(WHOLE_SHEET)
    expect(zoomMoved({ scale: 2, x: 0.25, y: 0.5 }, 5, -5)).toEqual({ scale: 2, x: 1, y: 0 })
  })
})

describe('PlanCompareView', () => {
  it('draws both sheets, and fetches them sharper once a change is opened', async () => {
    const { app, calls } = specApp(() => picture)
    render(<PlanCompareView app={app} input={INPUT} result={compared(['New wall'])} hostContext={undefined} />)
    expect(await screen.findByAltText('Newer version: C.pdf')).toHaveAttribute('src', 'data:image/jpeg;base64,QUJD')
    expect(calls).toEqual([
      ['plan-compare-page', { id: 'older-1', page: 2, longSide: 2000 }],
      ['plan-compare-page', { id: 'newer-1', page: 2, longSide: 2000 }],
    ])
    await userEvent.click(screen.getByRole('button', { name: /New wall/ }))
    expect(screen.getByRole('button', { name: /New wall/ })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(calls.filter(([, args]) => args.longSide === 4000)).toHaveLength(2))
  })

  it('says which file is named with another index than its title block prints', () => {
    const named = answerOf({ ...(compared(['New wall']).structuredContent as object), index_disagreements: [{ name: 'B.pdf', name_says_index: 'B', title_block_says_index: 'C' }] })
    render(<PlanCompareView app={specApp(() => picture).app} input={INPUT} result={named} hostContext={undefined} />)
    expect(screen.getByRole('note')).toHaveTextContent('B.pdf: File name says index B, title block index C')
  })

  it('opens on what changed, and slides the older sheet over the newer one when asked', async () => {
    render(<PlanCompareView app={specApp(() => picture).app} input={INPUT} result={compared(['New wall'])} hostContext={undefined} />)
    expect(await screen.findByTestId('plan-compare-legend')).toHaveTextContent('NewRemoved')
    expect(screen.queryByTestId('plan-stage-divider')).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: 'Swipe' }))
    expect(screen.getByAltText('Older version: B.pdf')).toBeInTheDocument()
    expect(screen.getByTestId('plan-stage-divider')).toHaveAttribute('aria-label', 'Divider between the older and the newer version')
    expect(screen.getByTestId('plan-compare-legend')).toHaveTextContent('BeforeAfter')
    expect(screen.getByTestId('plan-stage')).not.toContainElement(screen.getByTestId('plan-stage-divider'))
  })

  it('closes a note with Escape first, and lets go of the change with the next', async () => {
    render(<PlanCompareView app={specApp(() => picture).app} input={INPUT} result={compared(['New wall'])} hostContext={undefined} />)
    const change = screen.getByTestId('plan-compare-change')
    await userEvent.click(change)
    await userEvent.click(screen.getByTestId('plan-compare-point'))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByTestId('plan-compare-point-body')).toBeNull()
    expect(change).toHaveAttribute('aria-pressed', 'true')
    expect(change).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(change).toHaveAttribute('aria-pressed', 'false')
  })

  it('remembers what was kept, asked and half written while another change is open', async () => {
    const { app } = specApp((name) => (name === 'plan-compare-point' ? answerOf({ annotation: { id: 'a-1' } }) : picture))
    render(<PlanCompareView app={app} input={INPUT} result={compared(['New wall', 'New door'])} hostContext={undefined} />)
    const [wall, door] = screen.getAllByTestId('plan-compare-change')
    await userEvent.click(wall)
    await userEvent.click(screen.getByTestId('ask-about'))
    await userEvent.click(screen.getByTestId('plan-compare-point'))
    await userEvent.click(screen.getByTestId('plan-compare-point-save'))
    await userEvent.click(door)
    await waitFor(() => expect(screen.getAllByTestId('plan-compare-point')).toHaveLength(1))
    await userEvent.click(screen.getByTestId('plan-compare-point'))
    await userEvent.type(screen.getByTestId('plan-compare-point-body'), ' is too narrow')
    await userEvent.click(wall)
    await waitFor(() => expect(screen.queryByTestId('plan-compare-point-body')).toBeNull())
    expect(screen.getByTestId('plan-compare-point')).toBeDisabled()
    expect(screen.getByTestId('ask-about')).toBeDisabled()
    expect(screen.queryByTestId('plan-compare-kept')).toBeNull()
    await userEvent.click(door)
    expect(screen.getAllByTestId('plan-compare-kept')).toHaveLength(1)
    expect(screen.getByTestId('plan-compare-point-body')).toHaveValue('New door is too narrow')
  })

  it('counts the places the comparison does not mark, and says that they are not listed', () => {
    const facts = { places: 40, unmarked: 28, shifted: false, anchors: 9, markups: 0 }
    const many = answerOf({ ...(compared(Array.from({ length: 12 }, (_, at) => `Wall ${at}`)).structuredContent as object), facts })
    render(<PlanCompareView app={specApp(() => picture).app} input={INPUT} result={many} hostContext={undefined} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('40 changes')
    expect(screen.getByTestId('plan-compare-unmarked')).toHaveTextContent('28 smaller places are not marked')
  })

  it('keeps a change as an open point on the newer sheet, in the person’s words, and asks about it', async () => {
    const { app, calls, told, asked } = specApp((name) => (name === 'plan-compare-point' ? answerOf({ annotation: { id: 'a-1' } }) : picture))
    render(<PlanCompareView app={app} input={INPUT} result={compared(['New wall'])} hostContext={undefined} />)
    expect(screen.queryByTestId('plan-compare-point')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /New wall/ }))
    await userEvent.click(screen.getByTestId('ask-about'))
    expect(asked[0]).toContain('"New wall"')
    await userEvent.click(screen.getByTestId('plan-compare-point'))
    await userEvent.type(screen.getByTestId('plan-compare-point-body'), ': who ordered it?')
    await userEvent.click(screen.getByTestId('plan-compare-point-save'))
    expect(await screen.findByText('Kept as an open point')).toBeInTheDocument()
    expect(calls.find(([name]) => name === 'plan-compare-point')?.[1]).toMatchObject({ documentId: 'newer-1', page: 2, shape: 'region', body: 'New wall: who ordered it?', proposed: false })
    expect(told.at(-1)).toContain('open point')
  })

  it('keeps the words when the point could not be saved', async () => {
    const { app } = specApp((name) => (name === 'plan-compare-point' ? refusalWith(403) : picture))
    render(<PlanCompareView app={app} input={INPUT} result={compared(['New wall'])} hostContext={undefined} />)
    await userEvent.click(screen.getByRole('button', { name: /New wall/ }))
    await userEvent.click(screen.getByTestId('plan-compare-point'))
    await userEvent.click(screen.getByTestId('plan-compare-point-save'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByTestId('plan-compare-point-body')).toHaveValue('New wall')
  })

  it('compares the next page through the assistant’s own tool and tells the assistant', async () => {
    const { app, calls, told } = specApp((name) => (name === 'document-revision-compare' ? compared(['Door moved']) : picture))
    render(<PlanCompareView app={app} input={INPUT} result={compared(['New wall'])} hostContext={undefined} />)
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(await screen.findByRole('button', { name: /Door moved/ })).toBeInTheDocument()
    expect(calls).toContainEqual(['document-revision-compare', { params: { id: 'newer-1' }, body: { older: 'older-1', page: 3 } }])
    expect(told).toEqual([expect.stringContaining('to page 3')])
  })

  it('stays on the page when the next one cannot be compared, and says so', async () => {
    const { app } = specApp((name) => (name === 'document-revision-compare' ? refusalWith(404) : picture))
    render(<PlanCompareView app={app} input={INPUT} result={compared(['New wall'])} hostContext={undefined} />)
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(await screen.findByTestId('plan-compare-missing')).toHaveTextContent('Page 3')
    expect(screen.getByRole('button', { name: /New wall/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
  })

  it('still lists the changes when the sheets cannot be drawn', async () => {
    const { app } = specApp(() => refusalWith(413))
    render(<PlanCompareView app={app} input={INPUT} result={compared(['New wall'])} hostContext={undefined} />)
    expect(await screen.findByTestId('plan-compare-undrawn')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /New wall/ })).toBeInTheDocument()
  })

  it('offers the whole window only where the host has one', async () => {
    const { app, requestDisplayMode } = specApp(() => picture)
    render(<PlanCompareView app={app} input={INPUT} result={compared([])} hostContext={{ availableDisplayModes: ['inline', 'fullscreen'] }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Fill the window' }))
    expect(requestDisplayMode).toHaveBeenCalledWith({ mode: 'fullscreen' })
  })
})
