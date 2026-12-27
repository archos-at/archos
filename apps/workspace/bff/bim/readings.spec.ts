// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ifcTypeVariants } from './ifc-type-variants'
import { canonicalBimRuleId, LEGACY_BIM_RULE_IDS } from './legacy-rule-ids'
import { renderBimReadings } from './reading-report'
import { missingPropertyShoppingList, summarizeReadings } from './reading-summary'
import type { BimSubjectReadings } from './reading-types'
import { BIM_SUBJECTS, readBimSubjects } from './readings'
import { element, readSubject, STOREYS } from './readings.fixtures'
import type { BimElement } from './types'

const STAIR = 'oib4-stair-rise-run-ratio'
const DOOR = 'oib4-door-clear-width'
const ROOM = 'oib3-room-height'
const FIRE = 'oib2-fire-resistance-load-bearing'
const WALL_U = 'oib6-u-value-external-wall'
const WINDOW_U = 'oib6-u-value-window'
const SOUND = 'oib5-sound-insulation-declared'

const said = (subject: BimSubjectReadings) => [...subject.readings, ...subject.unknowns].map(({ reading }) => reading)
const missingPaths = (subject: BimSubjectReadings) => subject.missing.map(({ path }) => path)
const door = (quantities: Record<string, number>, name = 'T-14') =>
  element({ ifcType: 'IfcDoor', name, quantities: { Qto_DoorBaseQuantities: quantities } })
const room = (quantities: Record<string, number>, overrides: Partial<BimElement> = {}) =>
  element({ ifcType: 'IfcSpace', name: 'Wohnen', predefinedType: 'INTERNAL', quantities: { Qto_SpaceBaseQuantities: quantities }, ...overrides })
const wall = (properties: Record<string, string | number | boolean>, name = 'W1') =>
  element({ ifcType: 'IfcWall', name, properties: { Pset_WallCommon: properties } })

describe('the subjects', () => {
  it('have unique ids, and every id written before the English names still finds one', () => {
    const ids = BIM_SUBJECTS.map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const legacy of Object.keys(LEGACY_BIM_RULE_IDS)) expect(ids).toContain(canonicalBimRuleId(legacy))
    expect(canonicalBimRuleId(ROOM)).toBe(ROOM)
    expect(canonicalBimRuleId('oib9-unknown')).toBe('oib9-unknown')
  })

  it('stay in the list when the model holds no such element', () => {
    const results = readBimSubjects([], {})
    expect(results).toHaveLength(BIM_SUBJECTS.length)
    expect(summarizeReadings(results)).toMatchObject({ subjectsWithoutElements: BIM_SUBJECTS.length, elementsRead: 0, elementsUnread: 0 })
  })

  it('give no value for an element that publishes none', () => {
    const bare = [
      element({ ifcType: 'IfcStairFlight', name: 'T1' }),
      element({ ifcType: 'IfcDoor', name: 'D1' }),
      element({ ifcType: 'IfcSpace', name: 'Wohnen' }),
      wall({ LoadBearing: true, IsExternal: true }),
      wall({ LoadBearing: false, IsExternal: false }, 'W2'),
      element({ ifcType: 'IfcWindow', name: 'F1' }),
    ]
    for (const subject of readBimSubjects(bare, {})) {
      expect([subject.ruleId, subject.read, subject.unread]).toEqual([subject.ruleId, 0, 1])
      expect(subject.missing).toHaveLength(1)
    }
  })

  it('read the subtypes an IFC4 exporter may have written', () => {
    expect(ifcTypeVariants('IfcWall')).toEqual(['ifcwall', 'ifcwallstandardcase', 'ifcwallelementedcase'])
    expect(ifcTypeVariants('IfcDoorStandardCase')).toContain('ifcdoor')
    expect(readSubject(DOOR, [{ ...door({ ClearWidth: 0.7 }), ifcType: 'IfcDoorStandardCase' }]).read).toBe(1)
    expect(readSubject(WALL_U, [{ ...wall({ IsExternal: true, ThermalTransmittance: 0.5 }), ifcType: 'IfcWallElementedCase' }]).read).toBe(1)
  })

  it('group equal values, smallest first, with their storeys', () => {
    const doors = [door({ ClearWidth: 0.9 }, 'a'), door({ ClearWidth: 0.7 }, 'b'), { ...door({ ClearWidth: 0.9 }, 'c'), storeyName: 'Obergeschoss' }]
    const subject = readSubject(DOOR, doors)
    expect(subject.readings.map(({ reading, total }) => [reading, total])).toEqual([
      ['Lichte Durchgangsbreite 0,70 m', 1],
      ['Lichte Durchgangsbreite 0,90 m', 2],
    ])
    expect(renderBimReadings([subject])).toContain('  - 2 × Lichte Durchgangsbreite 0,90 m [Erdgeschoss, Obergeschoss]')
  })

  it('keep every value and count when the elements are capped', () => {
    const many = Array.from({ length: 60 }, (_, index) => door({ ClearWidth: 0.7 + index / 100 }, `D${index}`))
    const subject = readSubject(DOOR, [...many, ...Array.from({ length: 30 }, (_, index) => door({}, `N${index}`))])
    expect(subject).toMatchObject({ read: 60, unread: 30, truncated: true })
    expect(subject.readings).toHaveLength(60)
    expect(subject.unknowns).toHaveLength(25)
    expect(subject.missing).toEqual([{ path: 'Qto_DoorBaseQuantities.ClearWidth', elements: 30 }])
  })
})

describe('the printed list', () => {
  it('says that it holds values and no verdict', () => {
    const rendered = renderBimReadings(readBimSubjects([door({ ClearWidth: 0.7 }), door({}, 'T-15')], {}))
    expect(rendered).toContain('Türen: lichte Durchgangsbreite: 1 mit Wert, 1 ohne Wert im Modell')
    expect(rendered).toContain('  - 1 × ohne Qto_DoorBaseQuantities.ClearWidth')
    expect(rendered).toContain('kein Urteil')
    expect(rendered).not.toMatch(/nicht erfüllt|Schwellwert|erforderlich/)
  })
})

describe('missingPropertyShoppingList', () => {
  it('is the to-do list: one property, how many elements, which subjects it serves', () => {
    const list = missingPropertyShoppingList(
      readBimSubjects([wall({ LoadBearing: true, IsExternal: false }), wall({ LoadBearing: true, IsExternal: false }, 'W2'), door({})], {})
    )
    expect(list.find(({ path }) => path.includes('FireRating'))).toMatchObject({ elements: 2, rules: [FIRE] })
    const counts = list.map(({ elements }) => elements)
    expect(counts).toEqual([...counts].sort((a, b) => b - a))
  })
})

describe('units', () => {
  it('take the declared scale, and guess from the magnitude only without one', () => {
    const width = (value: number, lengthScale?: number) => said(readSubject(DOOR, [door({ ClearWidth: value })], { lengthScale }))
    expect(width(700)).toEqual(['Lichte Durchgangsbreite 0,70 m'])
    expect(width(0.7)).toEqual(['Lichte Durchgangsbreite 0,70 m'])
    expect(width(700, 0.001)).toEqual(['Lichte Durchgangsbreite 0,70 m'])
    expect(width(900, 1)).toEqual(['Lichte Durchgangsbreite 900,00 m'])
  })

  it('read an unmeasured zero as missing', () => {
    expect(readSubject(DOOR, [door({ ClearWidth: 0 })], { lengthScale: 0.001 })).toMatchObject({ read: 0, unread: 1 })
    expect(readSubject(ROOM, [room({ FinishCeilingHeight: 0 })], { lengthScale: 1 })).toMatchObject({ read: 0, unread: 1 })
  })

  it('show the digits that a rounded value would hide', () => {
    expect(said(readSubject(DOOR, [door({ ClearWidth: 0.795 })]))[0]).toContain('0,795 m')
    expect(said(readSubject(ROOM, [room({ FinishCeilingHeight: 2.496 })]))[0]).toContain('2,496 m')
    expect(said(readSubject(WALL_U, [wall({ IsExternal: true, ThermalTransmittance: 0.3549 })]))[0]).toContain('0,355')
    expect(said(readSubject(STAIR, [element({ ifcType: 'IfcStairFlight', properties: { Pset_StairFlightCommon: { RiserHeight: 0.1804, TreadLength: 0.28 } } })]))[0]).toContain('Steigung 18,04 cm')
  })

  it('drop float noise', () => {
    expect(said(readSubject(ROOM, [room({ FinishCeilingHeight: 2.6 - 0.1 - 1e-12 })]))).toEqual(['Lichte Raumhöhe 2,50 m'])
  })
})

describe('stairs', () => {
  it('show riser, tread and the step rule', () => {
    const stair = element({ ifcType: 'IfcStairFlight', properties: { Pset_StairFlightCommon: { RiserHeight: 0.17, TreadLength: 0.29 } } })
    expect(said(readSubject(STAIR, [stair]))).toEqual(['Steigung 17,0 cm, Auftritt 29,0 cm, 2h + b = 63,0 cm'])
  })
})

describe('doors', () => {
  const swing = (overallWidth: number, operation = 'SINGLE_SWING_LEFT', panels?: Record<string, number>): BimElement =>
    element({
      ifcType: 'IfcDoor',
      name: 'T-1',
      properties: {
        IfcDoor: { OverallWidth: overallWidth },
        IfcDoorType: { OperationType: operation },
        IfcDoorLiningProperties: { LiningThickness: 0.05 },
        ...(panels ? { IfcDoorPanelProperties: panels } : {}),
      },
    })
  const passage = (one: BimElement) => said(readSubject(DOOR, [one]))[0]

  it('read the clear width, not the nominal one, when both are published', () => {
    expect(passage(door({ Width: 0.9, ClearWidth: 0.78 }))).toBe('Lichte Durchgangsbreite 0,78 m')
  })

  it('say that a nominal width is only an upper bound', () => {
    expect(passage(door({ Width: 0.9 }))).toBe('Nur Nennbreite 0,90 m, die lichte Durchgangsbreite ist kleiner')
  })

  it('take the lining off the door’s own width, never off a looser one', () => {
    expect(passage(swing(0.885))).toBe('Lichte Durchgangsbreite 0,785 m (aus der Zarge: 0,885 − 2 × 0,050 m)')
    expect(passage({ ...swing(0.885), quantities: { Qto_DoorBaseQuantities: { Width: 1.01 } } })).toContain('0,785 m')
    const loose = element({
      ifcType: 'IfcDoor',
      quantities: { Qto_DoorBaseQuantities: { Width: 1.01 } },
      properties: { IfcDoorType: { OperationType: 'SINGLE_SWING_LEFT' }, IfcDoorLiningProperties: { LiningThickness: 0.05 } },
    })
    expect(passage(loose)).toContain('Nur Nennbreite 1,01 m')
  })

  it.each(['SLIDING_TO_LEFT', 'REVOLVING', 'NOTDEFINED'])('derive no passage from the lining of a %s door', (operation) => {
    expect(passage(swing(1.01, operation))).toContain('Nur Nennbreite')
  })

  it('say that a double door’s width is both leaves together', () => {
    const reading = passage(swing(1.3, 'DOUBLE_DOOR_SINGLE_SWING'))
    expect(reading).toContain('beide Flügel zusammen 1,20 m')
    expect(reading).toContain('der Gehflügel allein ist nicht angegeben')
  })

  it('count only the leaf’s share of a door with a fixed part', () => {
    const single = (panels: Record<string, number>) => passage(swing(1.3, 'SINGLE_SWING_LEFT', panels))
    expect(single({ SwingingPanels: 1, FixedPanels: 1, PanelWidth: 0.6 })).toContain('Lichte Durchgangsbreite 0,72 m')
    expect(single({ SwingingPanels: 1, FixedPanels: 0, PanelWidth: 1 })).toContain('Lichte Durchgangsbreite 1,20 m')
    expect(single({ SwingingPanels: 1, FixedPanels: 1 })).toContain('Nur Nennbreite 1,30 m')
  })
})

describe('a long list', () => {
  const windows = Array.from({ length: 60 }, (_, index) =>
    element({ globalId: `w${index}`, ifcType: 'IfcWindow', properties: { Pset_WindowCommon: { ThermalTransmittance: 0.7 + index * 0.03 } } })
  )

  it('keeps every value, and its text shows both ends and how many lie between', () => {
    const subject = readSubject('oib6-u-value-window', windows)
    expect(subject.readings).toHaveLength(60)
    const text = renderBimReadings([subject])
    expect(text).toContain('U = 0,70 W/m²K')
    expect(text).toContain('U = 2,47 W/m²K')
    expect(text).toContain('… 36 weitere Werte dazwischen')
  })
})

describe('room heights', () => {
  it('prefer the clear height, and say that a gross height is only an upper bound', () => {
    expect(said(readSubject(ROOM, [room({ Height: 2.9, FinishCeilingHeight: 2.4 })]))).toEqual(['Lichte Raumhöhe 2,40 m'])
    expect(said(readSubject(ROOM, [room({ Height: 2.65 })]))).toEqual(['Nur Brutto-Raumhöhe 2,65 m, die lichte Raumhöhe ist kleiner'])
    expect(readSubject(ROOM, [room({ Height: 2.65 })])).toMatchObject({
      read: 1,
      unread: 0,
      missing: [{ path: 'Qto_SpaceBaseQuantities.FinishCeilingHeight', elements: 1 }],
    })
  })

  it('believe a PredefinedType only where it says something', () => {
    const count = (predefinedType: string | null) => readSubject(ROOM, [room({ FinishCeilingHeight: 2.3 }, { predefinedType })]).read
    expect(['NOTDEFINED', 'SPACE', 'USERDEFINED', null].map(count)).toEqual([1, 1, 1, 1])
    expect(['PARKING', 'EXTERNAL', 'GFA'].map(count)).toEqual([0, 0, 0])
  })

  const isRead = (name: string) => readSubject(ROOM, [room({ FinishCeilingHeight: 2.3 }, { name })]).read === 1

  it.each([
    'Level 2 Storey Plan Office',
    'Upstairs Bedroom',
    'Showcase',
    'Implantologie',
    'Badminton-Halle',
    'Besprechung Bad Gastein',
    'Büro Keller',
    'Store (Verkauf)',
    'Gangküche',
    'Küche mit Abstellraum',
    'Stiege 2 Wohnküche',
    'Kellerbüro',
    'Kinderzimmer Wohnung 3',
  ])('read %s, which a substring match would drop', (name) => {
    expect(isRead(name)).toBe(true)
  })

  it.each([
    'Flur',
    'Gang',
    'WC',
    'WC-Vorraum',
    'Technikraum',
    'TR 01 Stiegenhaus',
    'Treppenhaus',
    'Abstellraum',
    'Installationsschacht',
    'Tiefgarage',
    'Lagerraum',
    'Badezimmer',
    'Corridor',
    'Plant Room',
    'Storage 03',
    'Stair Core',
    'Hallway',
    'WC Wohnung 3',
    '01.04 WC Büro',
    'Bad Wohnung 1',
    'Abstellraum Wohnung 2',
    'Abstellraum Küche',
    'Kinderwagenabstellraum',
    'Kinderwagenraum',
    'Wohnungsflur',
    'Büroabstellräume',
    'Praxislager',
  ])('leave out %s', (name) => {
    expect(isRead(name)).toBe(false)
  })
})

describe('fire resistance', () => {
  it('gives the rating as written, with the storey’s position', () => {
    const column = element({ ifcType: 'IfcColumn', name: 'Stütze', properties: { Pset_ColumnCommon: { LoadBearing: true, FireRating: 'R 90' } } })
    expect(said(readSubject(FIRE, [column], { storeys: STOREYS }))[0]).toMatch(/^Feuerwiderstand R 90 \(/)
  })

  it('says so where nobody stated whether the wall is load-bearing, and leaves out one that is not', () => {
    expect(said(readSubject(FIRE, [wall({ FireRating: 'REI 90' })], { storeys: STOREYS }))[0]).toContain('nicht angegeben, ob tragend')
    expect(readSubject(FIRE, [wall({ FireRating: 'REI 90', LoadBearing: false })])).toMatchObject({ read: 0, unread: 0 })
  })
})

describe('U-values', () => {
  it.each(['0,35 W/m2K', '0.35 W/m²K', '0,35', 0.35, '0.35 W/(m2.K)'])('read %s', (written) => {
    expect(said(readSubject(WALL_U, [wall({ IsExternal: true, ThermalTransmittance: written })]))).toEqual(['U = 0,35 W/m²K'])
  })

  it('refuse a text that does not start with a number, and a zero', () => {
    expect(readSubject(WALL_U, [wall({ IsExternal: true, ThermalTransmittance: 'Klasse 2 gemäß ÖNORM' })])).toMatchObject({ read: 0, unread: 1 })
    expect(readSubject(WALL_U, [wall({ IsExternal: true, ThermalTransmittance: 0 })])).toMatchObject({ read: 0, unread: 1 })
    const window = element({ ifcType: 'IfcWindow', properties: { Pset_WindowCommon: { ThermalTransmittance: 0 } } })
    expect(readSubject(WINDOW_U, [window])).toMatchObject({ read: 0, unread: 1 })
  })
})

describe('sound insulation', () => {
  const rated = (AcousticRating: string | number) => readSubject(SOUND, [wall({ IsExternal: false, AcousticRating })])

  it.each(['Rw 53 dB', "R'w = 55 dB", 'DnT,w 52', 'gemäß ÖNORM B 8115-2, Rw 55 dB'])('passes on %s as written', (rating) => {
    expect(said(rated(rating))).toEqual([`Schalldämm-Maß ${rating}`])
  })

  it('gives a bare number its unit', () => {
    expect(said(rated(52))).toEqual(['Schalldämm-Maß 52 dB'])
  })

  it.each(['siehe Beilage', 'ÖNORM B 8115-2'])('passes on %s too, for the reader to judge', (rating) => {
    expect(said(rated(rating))).toEqual([`Schalldämm-Maß ${rating}`])
  })

  it.each(['0', 0, '0 dB'])('reads %s as not set', (zero) => {
    expect(rated(zero)).toMatchObject({ read: 0, unread: 1 })
    expect(said(rated(zero))[0]).toContain('vermutlich nicht gesetzt')
  })
})

describe('the IsExternal flag', () => {
  const both = (flag?: string | boolean) => {
    const one = wall({ ThermalTransmittance: 0.5, AcousticRating: 'Rw 55 dB', ...(flag === undefined ? {} : { IsExternal: flag }) })
    return [readSubject(WALL_U, [one]), readSubject(SOUND, [one])] as const
  }

  it.each([true, 'TRUE'])('%s puts a wall into the envelope only', (flag) => {
    expect(both(flag).map(({ read }) => read)).toEqual([1, 0])
  })

  it.each([false, 'FALSE'])('%s puts a wall among the separating elements only', (flag) => {
    expect(both(flag).map(({ read }) => read)).toEqual([0, 1])
  })

  it.each([undefined, 'Wahr'])('%s keeps the wall in both lists and says what is not known', (flag) => {
    for (const subject of both(flag)) {
      expect(subject.read).toBe(1)
      expect(said(subject)[0]).toContain('nicht angegeben, ob das Bauteil außen liegt')
    }
  })
})

describe('what is missing', () => {
  it('is named by its exact property', () => {
    expect(missingPaths(readSubject(DOOR, [door({})]))).toEqual(['Qto_DoorBaseQuantities.ClearWidth'])
    expect(missingPaths(readSubject(ROOM, [room({})]))).toEqual(['Qto_SpaceBaseQuantities.FinishCeilingHeight'])
    expect(missingPaths(readSubject(FIRE, [wall({ LoadBearing: true })]))[0]).toContain('FireRating')
  })
})
