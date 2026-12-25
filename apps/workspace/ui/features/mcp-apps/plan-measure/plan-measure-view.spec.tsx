import { describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, within } from '@/test-utils'
import type { DetectedRoom, TapeMeasurement } from '@/lib/drawing-tape/wire'
import { answerOf, refusalWith, specApp } from '../host/spec-app'
import { tagSeatOf } from './measured-of-result'
import { PlanMeasureView } from './plan-measure-view'

const PICTURE = { content: [{ type: 'resource' as const, resource: { uri: 'x', mimeType: 'image/jpeg', blob: 'QUJD' } }] }
const INPUT = { params: { id: 'd-1' }, body: { page: 2, operation: 'rooms_detected' } }
const SQUARE: Array<[number, number]> = [[0.1, 0.1], [0.3, 0.1], [0.3, 0.3], [0.1, 0.3]]

const reading = (value: number, fields: Partial<TapeMeasurement> = {}): TapeMeasurement => ({
  quantity: 'area', value, unit: 'm2', low: value - 0.08, high: value + 0.08, provenance: 'vector_estimated', scaleState: 'estimated', scaleRatio: 100, printed: null, verdict: null, reasons: [], points: SQUARE, ...fields,
})
const room = (name: string, agrees: boolean | null, fields: Partial<DetectedRoom> = {}): DetectedRoom => ({
  points: SQUARE, labelAt: [0.2, 0.2], name, stamp: [name], printedArea: '8,1 m²', stampsInside: 1, measurement: reading(8, { printedCheck: { text: '8,1 m²', agrees } }), ...fields,
})
const rooms = (...found: DetectedRoom[]) => answerOf({ rooms: { rooms: found, scales: [], capped: false, versionId: 'v-3' } })

function shows(result: ReturnType<typeof answerOf>, keep = answerOf({ kept: 2, annotationIds: [], skipped: [] })) {
  const door = specApp((name) => (name === 'plan-measure-page' ? PICTURE : keep))
  render(<PlanMeasureView app={door.app} input={INPUT} result={result} hostContext={undefined} />)
  return door
}
const shownRooms = () => screen.getAllByTestId('measured-room').map((row) => within(row).getByTestId('measured-room-show').textContent)

describe('PlanMeasureView', () => {
  it('puts the room its own stamp contradicts first, and says so', async () => {
    shows(rooms(room('Kitchen', true), room('Bath', false)))
    expect(shownRooms()[0]).toContain('Bath')
    expect(shownRooms()[0]).toContain('differs')
    expect(screen.getByTestId('measured-differing')).toHaveTextContent('1 room')
    expect(await screen.findByTestId('measured-marks')).toBeInTheDocument()
    expect(screen.getAllByTestId('measured-tag')).toHaveLength(2)
  })

  it('states a scale nobody confirmed as one', () => {
    shows(rooms(room('Kitchen', true)))
    expect(screen.getByText(/1:100.*not confirmed/)).toBeInTheDocument()
  })

  it('keeps the rooms by their place in the answer, not in the list, and tells the assistant', async () => {
    const { calls, told } = shows(rooms(room('Kitchen', true), room('Shaft', null, { measurement: undefined, points: [] }), room('Bath', false)))
    await userEvent.click(screen.getByTestId('measured-keep'))
    expect(await screen.findByTestId('measured-kept')).toHaveTextContent('2 rooms kept')
    expect(calls.at(-1)).toEqual([
      'plan-measure-keep-rooms',
      { documentId: 'd-1', page: 2, versionId: 'v-3', rooms: [{ index: 2, at: [0.2, 0.2], body: 'Bath' }, { index: 0, at: [0.2, 0.2], body: 'Kitchen' }] },
    ])
    expect(told).toEqual([expect.stringContaining('kept 2 rooms')])
  })

  it('says a newer version is there instead of keeping rooms of the old one', async () => {
    const { told } = shows(rooms(room('Kitchen', true)), refusalWith(409))
    await userEvent.click(screen.getByTestId('measured-keep'))
    expect(await screen.findByRole('alert')).toHaveTextContent('newer version')
    expect(told).toEqual([])
  })

  it('asks about the room that was picked, with both figures', async () => {
    const { asked } = shows(rooms(room('Bath', false)))
    await userEvent.click(screen.getByTestId('measured-room-show'))
    await userEvent.click(screen.getByTestId('ask-about'))
    expect(asked[0]).toMatch(/"Bath" on page 2.*8\.0 m².*8,1 m²|"Bath" on page 2.*8\.00 m².*8,1 m²/)
  })

  it('keeps a width as a line on the points the engine moved it to', async () => {
    const points: Array<[number, number]> = [[0.2, 0.4], [0.3, 0.4]]
    const { calls } = shows(answerOf({ measurement: reading(1.2, { quantity: 'distance', unit: 'm', low: 1.19, high: 1.21, points }) }))
    expect(screen.getByRole('heading')).toHaveTextContent('1.20 m ± 1 cm')
    await userEvent.click(screen.getByTestId('measured-keep'))
    expect(calls.at(-1)).toEqual(['plan-measure-keep', expect.objectContaining({ documentId: 'd-1', shape: 'line', x: 0.2, y: 0.4, points, proposed: false })])
  })

  it('draws the places a count is unsure of apart, and asks the person to look', async () => {
    shows(answerOf({ count: { total: 1, withExample: 1, example: null, boxes: [[0.1, 0.1, 0.05, 0.05]], unsure: [[0.5, 0.5, 0.05, 0.05]], lookedFor: 'Door' } }))
    expect(screen.getByTestId('measured-count')).toHaveTextContent('1 more place is uncertain')
    const marks = await screen.findByTestId('measured-marks')
    expect([...marks.querySelectorAll('path')].map((path) => path.dataset.tone)).toEqual(['plain', 'open'])
  })

  it('says what a count left out instead of passing it off as the count of the sheet', () => {
    shows(answerOf({ count: { total: 7, withExample: 7, example: null, boxes: [[0.1, 0.1, 0.05, 0.05]], unsure: [], lookedFor: 'Door', read: false, leftOut: 3, unread: [[0.5, 0, 0.5, 1]] } }))
    expect(screen.getByRole('heading')).toHaveTextContent('Door: at least 7')
    expect(screen.getByTestId('measured-count')).toHaveTextContent('One part of the sheet was not read in time')
    expect(screen.getByTestId('measured-count')).toHaveTextContent('3 more symbols were not looked at')
    expect(screen.queryByText('Every place counted is drawn.')).toBeNull()
  })

  it('gives no number for a sheet nobody looked at', () => {
    shows(answerOf({ count: { total: 0, withExample: 0, example: null, boxes: [], unsure: [], lookedFor: 'Door', read: false } }))
    expect(screen.getByRole('heading')).toHaveTextContent('No count yet')
    expect(screen.getByTestId('measured-count')).toHaveTextContent('That does not mean there is none')
  })

  it('gives the reason and no number where nothing could be measured', () => {
    shows(answerOf({ noNumber: { code: 'uncalibrated', reason: 'x', remedy: 'y', scaleState: 'uncalibrated', candidates: [] } }))
    expect(screen.getByTestId('measured-no-number')).toHaveTextContent('No scale is known')
    expect(screen.queryByTestId('measured-keep')).toBeNull()
  })

  it('never puts its tag over the figure the drawing prints', () => {
    const stamped = room('Bath', true)
    expect(tagSeatOf(stamped).seat).toBe('below')
    expect(tagSeatOf({ ...stamped, labelAt: [0.2, 0.29] }).seat).toBe('above')
    expect(tagSeatOf({ ...stamped, stamp: [], printedArea: null }).seat).toBe('on')
  })
})
