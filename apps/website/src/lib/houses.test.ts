import { describe, expect, test } from 'bun:test'
import copy from '../i18n/pages/three-houses'
import { compare, type Elements } from './house-differences'
import { DRAWN_STEPS, STEPS, firstOrder, secondOrder } from './houses'
import { sheet } from './plan-sheet'

const elementsOf = (houses: typeof firstOrder.order): Elements[] => houses.map(({ elements }) => elements)
const [a, b, c] = elementsOf(firstOrder.order)
const [aOffice, bOffice, cOffice] = elementsOf(firstOrder.knowledge)

const named = (house: Elements, name: string) => {
  const found = Object.values(house).find(({ facts }) => facts.name === name)
  if (!found) throw new Error(`no ${name}`)
  return found.facts
}
const sizeOf = ([west, south, sill, east, north, head]: number[]) => [Math.max(east - west, north - south), head - sill].map((metres) => Math.round(metres * 100)).join('x')
const westEdge = (house: Elements, name: string): number => (named(house, name).place as number[])[0]

describe('comparing houses', () => {
  const wall = (x: number, fire: string | null = null): Elements => ({ wall: { kind: 'Wall', facts: { place: [x, 0], fire } } })

  test('counts an element once, however many of its facts differ', () => {
    expect(compare([wall(0), wall(1, 'EI 90')])).toEqual({ elements: 1, differences: [{ id: 'wall', facts: ['place', 'fire'] }] })
  })

  test('takes a centimetre of rounding for the same place', () => {
    expect(compare([wall(0), wall(0.01)]).differences).toEqual([])
  })

  test('counts an element that one house lacks', () => {
    expect(compare([wall(0), {}]).differences).toEqual([{ id: 'wall', facts: ['present'] }])
  })
})

describe('what the page says about the houses', () => {
  test('knowledge and then a check bring the houses together', () => {
    expect(DRAWN_STEPS.map((step) => compare(elementsOf(firstOrder[step])).differences.length)).toEqual([23, 13, 1])
    expect([secondOrder.order, secondOrder.knowledge].map((houses) => compare(elementsOf(houses)).differences.length)).toEqual([6, 1])
  })

  test('what the program finds in each house', () => {
    const findings = (houses: typeof firstOrder.order) => houses.map(({ findings }) => findings)
    expect(STEPS.map((step) => findings(firstOrder[step]))).toEqual([[30, 8, 13], [17, 2, 1], [9, 0, 1], [1, 0, 0]])
    expect([findings(secondOrder.order), findings(secondOrder.knowledge)]).toEqual([[13, 11], [0, 0]])
  })

  test('only one AI keeps the wall out of the window without the page, all three with it', () => {
    const clear = [a, b, c, aOffice, bOffice, cOffice].map((house) => westEdge(house, 'EG IW Wohnen/Büro') - (named(house, 'EG F04 Wohnen Süd').place as number[])[3] >= 0.19)
    expect(clear).toEqual([false, true, false, true, true, true])
  })

  test('the fire class of the wall to the bathroom', () => {
    expect([a, b, c, aOffice, bOffice, cOffice].map((house) => named(house, 'EG IW Stiege/Bad').fire)).toEqual(['REI 90', 'EI 90', 'EI 90', 'EI 90', 'EI 90', 'EI 90'])
  })

  test('how far fire protection reaches', () => {
    expect([a, b, c].map((house) => [named(house, 'Stiege EG-OG').fire, named(house, 'EG AW Nord').fire ?? null])).toEqual([['R 90', null], ['R 60', null], ['R 90', 'REI 90']])
    expect([aOffice, bOffice, cOffice].map((house) => [named(house, 'Stiege EG-OG').fire, named(house, 'EG AW Nord').fire ?? null])).toEqual([['R 60', null], ['R 60', null], ['R 60', null]])
  })

  test('the names of the merged room', () => {
    const answers = copy.de.decisions.rows.at(-1)?.answers.map((name) => name.replaceAll('\u00a0', ' ')) ?? []
    answers.forEach((name, i) => expect(named([a, b, c][i], name).name).toBe(name))
    for (const house of [aOffice, bOffice, cOffice]) expect(named(house, 'Zimmer 1').name).toBe('Zimmer 1')
  })

  test('four doors of AI A open into the wall and six windows carry another size than they have', () => {
    const swings = Object.values(aOffice).filter(({ kind }) => kind === 'Door')
    const turned = swings.filter(({ facts }) => JSON.stringify(facts.swing) !== JSON.stringify(named(bOffice, facts.name as string).swing))
    const labels = Object.values(aOffice).filter(({ kind, facts }) => kind === 'Window' && facts.type !== `Fenster ${sizeOf(facts.place as number[])}`)
    expect([turned.length, labels.length]).toEqual([4, 6])
  })

  test('in the end two houses are the same and the third differs in one flight of the stair', () => {
    const [aChecked, bChecked, cChecked] = elementsOf(firstOrder.checked)
    expect(compare([bChecked, cChecked]).differences).toEqual([])
    expect(compare([aChecked, bChecked]).differences.map(({ id }) => aChecked[id].facts.name)).toEqual(['Lauf 2'])
  })

  test('the window the office decided on sits 8 cm from the opening of the shaft', () => {
    const [, house] = elementsOf(firstOrder.checked)
    const shaftOpeningEast = 8.52
    expect(westEdge(house, 'EG F07 Bad Nord') - shaftOpeningEast).toBeCloseTo(0.08)
  })

  test('AI A calls the build-up corrected and enters another board than the office names', () => {
    const [house] = elementsOf(firstOrder.firstCheck)
    const boards = (wall: Elements) => new Set((named(wall, 'EG IW Stiege/Bad').buildUp as [string, number][]).map(([material]) => material))
    expect([...boards(house)]).toContain('Gipskarton')
    expect([...boards(bOffice)]).toContain('Feuerschutzplatte')
  })

  test('AI A enters the class with the page and leaves the old build-up', () => {
    expect(named(aOffice, 'EG IW Stiege/Bad').buildUp).toEqual(named(a, 'EG IW Stiege/Bad').buildUp)
    expect(named(bOffice, 'EG IW Stiege/Bad').buildUp).not.toEqual(named(a, 'EG IW Stiege/Bad').buildUp)
  })

  test('the entrance door is the one element left in the second order', () => {
    const second = elementsOf(secondOrder.knowledge)
    expect(second.map((house) => westEdge(house, 'EG T01 Haustür'))).toEqual([4.3, 4.25])
  })

  test('every room on the drawing has a name in English', () => {
    const rooms = new Set(STEPS.flatMap((step) => firstOrder[step]).flatMap(({ storeys }) => storeys.flatMap(({ rooms }) => rooms.map(({ name }) => name))))
    rooms.delete('Stiege')
    expect([...rooms].filter((name) => !(name in copy.en.sheet.rooms))).toEqual([])
  })
})

describe('the drawing', () => {
  const storeys = firstOrder.order.map((house) => house.storeys[0])

  test('puts what differs on its own layer', () => {
    const [wall] = storeys[0].walls
    const drawn = sheet(storeys, new Set([wall.id]), true)
    expect(drawn.wallsApart).not.toBe('')
    expect(drawn.walls).not.toContain(drawn.wallsApart)
  })

  test('draws one line where all houses agree', () => {
    expect(sheet([storeys[0], storeys[0]], new Set(), true)).toEqual(sheet([storeys[0]], new Set(), true))
  })
})
