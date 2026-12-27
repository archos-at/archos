import { describe, expect, it } from 'vitest'
import type { BimConfirmedReadings } from '@/lib/bim/rule-confirmations'
import { checkCut, floorToCutOver, judgedFindings, listedLines, readingLines, subjectFindings, topicName, valueRange } from './check-stage'
import { judgementIn } from './judgement'

const element = (globalId: string, storeyName = 'EG') => ({ globalId, name: globalId, storeyName })
const line = (value: string, ...ids: string[]) => ({ reading: `Breite ${value}`, value, total: ids.length, elements: ids.map((id) => element(id)) })
const subject = (overrides: Partial<BimConfirmedReadings>): BimConfirmedReadings => ({
  ruleId: 'doors',
  titleDe: 'Türen: lichte Durchgangsbreite',
  read: 0,
  unread: 0,
  readings: [],
  unknowns: [],
  missing: [],
  truncated: false,
  confirmation: null,
  confirmationStale: false,
  ...overrides,
})

const FLOORS: Record<string, number> = { EG: 0, OG: 3 }
const BUILDING = [
  { globalId: 'dach', ifcType: 'IfcSlab', predefinedType: 'ROOF' },
  { globalId: 'gaube', ifcType: 'IfcRoof', predefinedType: null },
  { globalId: 'decke', ifcType: 'IfcSlab', predefinedType: 'FLOOR' },
]
const floorOf = floorToCutOver(BUILDING, (storey) => (storey === null ? null : (FLOORS[storey] ?? null)))

describe('the lines of a subject', () => {
  const doors = subject({ readings: [line('0,70 m', 'a'), line('0,90 m', 'b', 'c')], unread: 3, unknowns: [{ ...element('d'), reading: 'Keine Breite' }] })

  it('gives every value one number, and what carries none the last', () => {
    expect(readingLines(doors).map(({ number, value, total }) => [number, value, total])).toEqual([
      [1, '0,70 m', 1],
      [2, '0,90 m', 2],
      [3, null, 3],
    ])
  })

  it('counts the lines with dots through, before the crowds that show none yet', () => {
    const crowd = subject({ readings: [line('0,70 m', 'a'), line('0,90 m', ...'bcdefgh'), line('1,00 m', 'i')] })
    expect(readingLines(crowd).map(({ number, value }) => [number, value])).toEqual([[1, '0,70 m'], [3, '0,90 m'], [2, '1,00 m']])
  })

  it('names the element and its value on the dot, and passes no verdict', () => {
    const found = subjectFindings(doors, 'fehlt')
    expect(found.map(({ number, words }) => [number, words])).toEqual([
      [1, 'a · 0,70 m'],
      [2, 'b · 0,90 m'],
      [2, 'c · 0,90 m'],
      [3, 'd · fehlt'],
    ])
    expect(new Set(found.map(({ status }) => status))).toEqual(new Set(['info']))
  })

  it('keeps both ends and the gaps in view, and leaves a crowd without dots', () => {
    const many = subject({
      readings: [...Array.from({ length: 8 }, (_, index) => line(`${index}`, `e${index}`)), line('9', ...'abcdefgh')],
      unread: 1,
      unknowns: [{ ...element('gap'), reading: 'Keine Breite' }],
    })
    const { low, between, high } = listedLines(readingLines(many))
    expect([low.length, between, high.map(({ value }) => value)]).toEqual([3, 3, ['6', '7', '9', null]])
    expect(subjectFindings(many, '').filter(({ dotted }) => dotted).map(({ globalId }) => globalId)).toEqual(['e0', 'e1', 'e2', 'e6', 'e7', 'gap'])
  })
})

describe('a judgement', () => {
  const doors = { ruleId: 'doors', status: 'fail' as const, label: 'Türen unter 0,80 m', globalIds: ['a', 'gone'] }
  const walls = { status: 'warning' as const, label: 'Feuerwiderstand fehlt', globalIds: ['w'] }

  it('is what carries words and a verdict, what fails first', () => {
    expect(judgementIn({ highlights: [walls, doors] }).map(({ label }) => label)).toEqual([doors.label, walls.label])
    expect(judgementIn({ highlights: [{ status: 'fail', globalIds: ['a'] }] })).toEqual([])
    expect(judgementIn({ highlights: [{ status: 'info', label: 'Tragende Wände', globalIds: ['w'] }] })).toEqual([])
  })

  it('counts its elements through, with the value of the reading the verdict is about and no other', () => {
    const subjects = [subject({ readings: [line('0,70 m', 'a'), line('0,18', 'w')] }), subject({ ruleId: 'sound', readings: [line('53 dB', 'w', 'a')] })]
    const elements = new Map([element('a'), element('w', 'OG')].map((one) => [one.globalId, one]))
    const found = judgedFindings(judgementIn({ highlights: [walls, doors] }), elements, subjects)
    expect(found.map(({ number, words, note }) => [number, words, note])).toEqual([
      [1, 'a · 0,70 m', 'a, EG: Türen unter 0,80 m, 0,70 m.'],
      [2, 'w · Feuerwiderstand fehlt', 'w, OG: Feuerwiderstand fehlt.'],
    ])
  })

  it('shows the value the answer states before the one the model has, and says it once', () => {
    const subjects = [subject({ readings: [line('0,885 m', 'a')] })]
    const elements = new Map([['a', element('a')]])
    const found = (label: string) => judgedFindings(judgementIn({ highlights: [{ ...doors, label, value: '0,785 m' }] }), elements, subjects)
    expect(found('Zu schmal')).toMatchObject([{ words: 'a · 0,785 m', note: 'a, EG: Zu schmal, 0,785 m.' }])
    expect(found('Nur 0,785 m breit')).toMatchObject([{ note: 'a, EG: Nur 0,785 m breit.' }])
    expect(found('Unter 10,785 m')).toMatchObject([{ note: 'a, EG: Unter 10,785 m, 0,785 m.' }])
    expect(found('Nur 0,785 m² frei')).toMatchObject([{ note: 'a, EG: Nur 0,785 m² frei, 0,785 m.' }])
  })
})

describe('topicName', () => {
  it('leads with what is read', () => {
    expect(topicName('Türen: lichte Durchgangsbreite')).toEqual({ subject: 'Türen', read: 'Lichte Durchgangsbreite' })
  })
})

describe('valueRange', () => {
  it('says a shared unit once', () => {
    expect(valueRange('0,18 W/m²K', '0,42 W/m²K')).toEqual(['0,18', '0,42 W/m²K'])
    expect(valueRange('REI 30', 'REI 90')).toEqual(['REI 30', 'REI 90'])
  })
})

describe('checkCut', () => {
  it('cuts just over the floor the findings share', () => {
    expect(checkCut([element('a', 'OG')], floorOf)).toEqual({ atMetres: 4, flipped: false })
  })

  it('leaves the building whole over several floors, or when the floor is not known', () => {
    expect(checkCut([element('a'), element('b', 'OG')], floorOf)).toBeNull()
    expect(checkCut([element('a', 'KG')], floorOf)).toBeNull()
    expect(checkCut([], floorOf)).toBeNull()
  })

  it('never cuts away the roof it is to show', () => {
    expect(checkCut([element('dach', 'OG'), element('gaube', 'OG')], floorOf)).toBeNull()
    expect(checkCut([element('dach', 'OG'), element('a', 'OG')], floorOf)).toBeNull()
    expect(checkCut([element('decke', 'OG')], floorOf)).toEqual({ atMetres: 4, flipped: false })
  })
})
