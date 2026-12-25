import { describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within } from '@/test-utils'
import { answerOf, refusalWith, specApp } from '../host/spec-app'
import { cutOf } from './building-stage'
import { inkOf, readInks } from './building-inks'
import { FIRST_LOOK, framing, onTheWay, viewMatrix, type Box } from './camera'
import { factsOfResult, modelOfResult, type NamedElement } from './model-of-result'
import { ModelView } from './model-view'

const MODEL = { id: 'm-1', filename: 'Haus B.ifc' }
const verdict = (globalId: string, name: string, reading: string) => ({ globalId, name, storeyName: 'EG', status: 'fail', reading })
const rule = (fields: object) => ({ clause: 'Pkt. 2.6.1', 'richtlinie': 'OIB-Richtlinie 4', titleDe: 'Türbreite', thresholdDe: 'mindestens 80 cm', applicable: true, failed: 0, undecidable: 0, failures: [], unknowns: [], ...fields })
const CHECK = {
  op: 'compliance',
  model: MODEL,
  summary: '',
  compliance: [
    rule({ failed: 3, failures: [verdict('d-1', 'Tür 1', '76 cm'), verdict('d-2', 'Tür 2', '70 cm')] }),
    rule({ titleDe: 'U-Wert', undecidable: 1, unknowns: [verdict('d-1', 'Tür 1', 'kein Wert')] }),
    rule({ titleDe: 'Gilt nicht', applicable: false, failed: 9 }),
  ],
}
const DOOR = { globalId: 'd-1', name: 'Tür 1', storeyName: 'EG', ifcType: 'IfcDoor', materials: ['Eiche'], quantities: { Qto: { Width: 760, Area: 1.6 } }, properties: { Pset_DoorCommon: { IsExternal: false }, Pset_Other: { Secret: 'x' } } }

const FACTS = answerOf({ op: 'element', model: MODEL, summary: '', element: DOOR, units: { length: { symbol: 'mm' }, area: { symbol: 'm²' }, volume: null } })

const show = (result: Record<string, unknown>, element = FACTS) => {
  const host = specApp((name) => (name === 'model-view-element' ? element : answerOf({})))
  render(<ModelView app={host.app} input={{}} result={answerOf(result)} hostContext={undefined} />)
  return host
}

describe('ModelView', () => {
  it('lists what fails by requirement, and says so where the browser cannot draw the building', async () => {
    show(CHECK)
    expect(screen.getByTestId('model-headline')).toHaveTextContent('3 elements fail')
    const [failing] = screen.getAllByTestId('model-group')
    expect(within(failing as HTMLElement).getByRole('heading')).toHaveTextContent('Türbreitemindestens 80 cm · OIB-Richtlinie 4, Pkt. 2.6.1')
    expect(failing).toHaveTextContent('The answer lists 2 of 3.')
    expect(screen.queryByText('Gilt nicht')).toBeNull()
    expect(await screen.findByTestId('model-undrawn')).toBeInTheDocument()
  })

  it('shows what the model says about a picked element, tells the assistant, and asks about it', async () => {
    const { calls, told, asked } = show(CHECK)
    await userEvent.click(screen.getAllByTestId('model-element')[0] as HTMLElement)
    const picked = screen.getByTestId('model-picked')
    await waitFor(() => expect(picked).toHaveTextContent('760 mm'))
    expect(picked).not.toHaveTextContent('Secret')
    expect(calls).toContainEqual(['model-view-element', { modelId: 'm-1', op: 'element', globalId: 'd-1' }])
    expect(told.at(-1)).toContain('GlobalId d-1')
    await userEvent.click(within(picked).getByTestId('ask-about'))
    expect(asked[0]).toContain('76 cm')
  })

  it('tells an element it could not read from one the model says nothing more about', async () => {
    show(CHECK, refusalWith(500))
    await userEvent.click(screen.getAllByTestId('model-element')[0] as HTMLElement)
    expect(await screen.findByTestId('model-facts-unread')).toHaveTextContent('could not be loaded')
    expect(screen.queryByText(/publishes nothing more/)).toBeNull()
  })

  it('sums the rooms in the unit of the model', () => {
    show({ op: 'schedule', model: MODEL, summary: '', schedule: { units: { area: 'sq ft' }, storeys: [{ storeyName: 'EG', netFloorArea: 12.5, rooms: [{ globalId: 'r-1', name: 'Bad', netFloorArea: 12.5 }] }], totals: { rooms: 1, netFloorArea: 12.5 } } })
    expect(screen.getByTestId('model-headline')).toHaveTextContent('1 room, 12.50 sq ft')
  })

  it('answers a figure with the figure, and says when it cannot read the result', () => {
    show({ op: 'aggregate', model: MODEL, summary: '24 doors.' })
    expect(screen.getByText('24 doors.')).toBeInTheDocument()
    show({ nothing: true })
    expect(screen.getByTestId('mcp-app-unreadable')).toBeInTheDocument()
  })
})

describe('the colours in the building', () => {
  const inks = readInks(false)
  const door: NamedElement = { globalId: 'd-1', name: null, storey: 'EG', type: null, says: null, area: null, standing: 'fail' }
  const marked = new Map([['d-1', door]])
  const wall = { globalId: 'w-1', ifcType: 'IfcWall' }

  it('let one see through the building to what the answer names, until a floor is cut open', () => {
    expect(inkOf({ globalId: 'd-1', ifcType: 'IfcDoor' }, inks, { marked, picked: null, cut: false })).toEqual(inks.marks.fail)
    expect(inkOf(wall, inks, { marked, picked: null, cut: false })).toEqual(inks.ghost)
    expect(inkOf(wall, inks, { marked, picked: null, cut: true })).toEqual(inks.clay)
    expect(inkOf(wall, inks, { marked: new Map(), picked: null, cut: false })).toEqual(inks.clay)
  })

  it('keep a failing element in its colour while it is picked, and show a room only when the answer names it', () => {
    expect(inkOf({ globalId: 'd-1', ifcType: 'IfcDoor' }, inks, { marked, picked: 'd-1', cut: true })).toEqual(inks.marks.fail)
    expect(inkOf({ globalId: 'r-1', ifcType: 'IfcSpace' }, inks, { marked, picked: null, cut: false })[3]).toBe(0)
  })
})

describe('the cut through a floor', () => {
  const storeys = [{ name: 'EG', floor: 0 }, { name: 'Podest', floor: 1.2 }, { name: 'OG', floor: 3 }]

  it('goes through the walls, and stays below the next floor', () => {
    expect(cutOf(storeys, 'OG')).toEqual({ from: 2.55, to: 4.4 })
    expect(cutOf(storeys, 'EG')?.to).toBeCloseTo(0.75)
    expect(cutOf(storeys, null)).toBeNull()
    expect(cutOf(storeys, 'Dach')).toBeNull()
  })
})

describe('the camera', () => {
  const box: Box = [-10, 0, -5, 10, 8, 5]

  it('holds the whole building in the frame, wide or tall', () => {
    for (const aspect of [0.6, 1.6]) {
      const matrix = viewMatrix(framing(box, aspect, FIRST_LOOK), aspect, 12)
      for (const x of [box[0], box[3]]) {
        for (const y of [box[1], box[4]]) {
          for (const z of [box[2], box[5]]) {
            const [cx, cy, , w] = [0, 1, 2, 3].map((row) => matrix[row]! * x + matrix[row + 4]! * y + matrix[row + 8]! * z + matrix[row + 12]!) as [number, number, number, number]
            expect(w).toBeGreaterThan(0)
            expect(Math.max(Math.abs(cx / w), Math.abs(cy / w))).toBeLessThanOrEqual(1)
          }
        }
      }
    }
  })

  it('turns the short way round', () => {
    const at = framing(box, 1, FIRST_LOOK)
    expect(onTheWay({ ...at, around: 0.1 }, { ...at, around: Math.PI * 2 - 0.1 }, 1).around).toBeCloseTo(-0.1)
  })
})

describe('the result it reads', () => {
  it('keeps an element of a rule that applies, and leaves out a rule that does not', () => {
    expect(modelOfResult(answerOf(CHECK))).toMatchObject({ kind: 'check', failed: 3, undecided: 1 })
    expect(modelOfResult({ ...answerOf(CHECK), isError: true })).toBeNull()
  })

  it('names no unit the model does not', () => {
    expect(factsOfResult(answerOf({ op: 'element', model: MODEL, summary: '', element: DOOR }))?.find((fact) => fact.name === 'Width')).toEqual({ name: 'Width', value: 760, unit: null })
  })
})
