import { describe, expect, it } from 'vitest'
import type { CallToolResult } from '@modelcontextprotocol/client'
import userEvent from '@testing-library/user-event'
import { RECORDS_META_KEY } from '@/lib/agent-api/records-meta'
import { render, screen } from '@/test-utils'
import { refusalWith, specApp } from '../host/spec-app'
import { barOf, parcelsWithRoomForNumber, type Point, type Setback, type SitePlan } from './plan-of-result'
import { SitePlanView } from './site-plan-view'

const lot = (x: number): Point[] => [[x, 5], [x + 20, 5], [x + 20, 45], [x, 45]]
const parcel = (number: string, x: number) => ({ number, areaM2: 800, rings: [lot(x)], seat: [x + 10, 25] as Point })
const gap = (building: number, neighbour: string, metres: number): Setback => ({ building, neighbour, metres, from: [10, 20], to: [10 + metres, 20] })

const PLAN: SitePlan = {
  width: 60,
  height: 50,
  basis: 'graphic',
  parcels: [parcel('123/4', 5), parcel('123/5', 25)],
  buildings: [{ number: 1, areaM2: 143, rings: [[[9, 13], [20, 13], [20, 26]]] }],
  subject: { number: '123/4', areaM2: 800, builtM2: 143, edges: [{ neighbour: '123/5', metres: 40 }, { neighbour: '', metres: 80 }], setbacks: [gap(1, '123/5', 2.5), gap(2, '123/5', 9), gap(1, '', 4)] },
  buildable: null,
  distance: null,
}
const buildable = (areaM2: number): SitePlan => ({ ...PLAN, buildable: { areaM2, rings: [lot(8)], footprintLimitM2: 100, floorLimitM2: 960 } })
const resultOf = (plan: SitePlan | null, text = 'File: K.dxf'): CallToolResult => ({ content: [{ type: 'text', text }], ...(plan ? { _meta: { [RECORDS_META_KEY]: { plan } } } : {}) })
const INPUT = { projectId: 'p-1', operation: 'buildable', document: 'K.dxf', parcel: '123/4', setback_m: 3, setbacks: { '123/5': 4 }, density_limit: 1.2 }

function shows(plan: SitePlan | null, { input = INPUT as Record<string, unknown>, answer = resultOf(buildable(420)) } = {}) {
  const door = specApp(() => answer)
  render(<SitePlanView app={door.app} input={input} result={resultOf(plan)} hostContext={undefined} />)
  return door
}

describe('SitePlanView', () => {
  it('leads with what remains buildable and says how far the boundary can be trusted', () => {
    shows(buildable(476))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Parcel 123/4: 476.0 m² inside the setbacks')
    expect(screen.getByText(/not legally binding/)).toBeInTheDocument()
    expect(screen.getByTestId('site-buildable')).toBeInTheDocument()
    expect(screen.getByTestId('site-figures')).toHaveTextContent('over by 43.0 m²')
  })

  it('draws the shortest distance per neighbour, and marks one under the setback asked for there', () => {
    shows(buildable(476))
    expect(screen.getAllByTestId('site-gap-figure').map((figure) => figure.textContent)).toEqual(['2.50 m'])
    expect(screen.getByTestId('site-gap')).toHaveAttribute('stroke', 'var(--paper-error)')
  })

  it('measures again with the person’s own setback on every side, keeping the file and the density', async () => {
    const { calls, told } = shows(buildable(476))
    await userEvent.click(screen.getByTestId('site-setback-more'))
    const { setbacks: _setbacks, ...sameSite } = INPUT
    expect(calls).toEqual([['dxf-measure', { ...sameSite, operation: 'buildable', parcel: '123/4', setback_m: 3.5 }]])
    expect(await screen.findByText(/420\.0 m² inside the setbacks/)).toBeInTheDocument()
    expect(told).toEqual([expect.stringMatching(/3\.5 m .* 420 m² remain.*not a rule/)])
  })

  it('opens a neighbour without the setbacks that named this parcel’s own neighbours', async () => {
    const { calls } = shows(buildable(476))
    await userEvent.click(screen.getByTestId('site-parcel-open'))
    const { setbacks: _setbacks, ...sameSite } = INPUT
    expect(calls).toEqual([['dxf-measure', { ...sameSite, parcel: '123/5' }]])
  })

  it('keeps the plan and says so when the next measurement is refused', async () => {
    const { told } = shows(buildable(476), { answer: refusalWith(500) })
    await userEvent.click(screen.getByTestId('site-setback-less'))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be measured')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('476.0 m²')
    expect(told).toEqual([])
  })

  it('lists the parcels of an extract, each opened by a press', async () => {
    const { calls } = shows({ ...PLAN, subject: null }, { input: { operation: 'parcels', parcels: ['123/4', '123/5'] } })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('2 parcels, 1 building')
    await userEvent.click(screen.getAllByTestId('site-parcel-open')[1])
    expect(calls).toEqual([['dxf-measure', { operation: 'parcel', parcel: '123/5' }]])
  })

  it('gives the words of an answer that has nothing to draw', () => {
    shows(null)
    expect(screen.getByTestId('site-text')).toHaveTextContent('File: K.dxf')
  })

  it('draws a scale bar of a round length', () => {
    expect([1, 5, 9, 30].map(barOf)).toEqual([100, 20, 10, 2])
  })
})

describe('parcelsWithRoomForNumber', () => {
  const close: SitePlan = { ...PLAN, parcels: [{ ...parcel('123/5', 25), seat: [28, 25] }, { ...parcel('123/4', 5), seat: [23, 25] }, parcel('130', 45)] }
  const numbersAt = (perMetre: number) => parcelsWithRoomForNumber(close, perMetre).map((one) => one.number)

  it('leaves out a neighbour’s number that would lie on the one asked about', () => {
    expect(numbersAt(7)).toEqual(['123/4', '130'])
  })

  it('shows it again once the plan is enlarged', () => {
    expect(numbersAt(14)).toEqual(['123/4', '123/5', '130'])
  })

  it('keeps the number asked about where nothing else has room', () => {
    expect(numbersAt(1)).toEqual(['123/4'])
  })
})
