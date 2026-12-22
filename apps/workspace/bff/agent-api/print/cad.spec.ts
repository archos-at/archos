/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { cadChange, cadRead, cadShow } from './cad'
import { layOut } from './page'
import { table } from './table'

type Printed = NonNullable<ReturnType<typeof cadRead>>

function said(layout: Printed | null): string {
  if (!layout) throw new Error('no layout')
  return layOut(
    {
      head: [...(layout.head ?? []), ...(layout.facts ?? [])],
      sections: [...(layout.before ?? []), table(layout.rows, layout.columns).section, ...(layout.sections ?? [])],
      notes: layout.notes,
    },
    { limit: 20_000, page: 1, again: () => null }
  )
}

const GUID = 'A1B2C3D4-0000-4000-8000-000000000001'

describe('the open model print', () => {
  it('says in which window the elements are shown, and that the person does not see them there', () => {
    expect(said(cadShow({ shown: 3, notFound: [], window: '3d', zoomed: true }))).toContain('Shown in Archicad, in the 3D window: 3 elements.')
    expect(said(cadShow({ shown: 0, notFound: [], window: 'plan', zoomed: false }))).toContain('does not see them there')
    expect(said(cadShow({ shown: 1, notFound: [] }))).toContain('Shown in Archicad: 1 element.')
  })

  it('counts what is marked on the stories the person does not see now', () => {
    const text = said(cadShow({ shown: 12, notFound: [], window: 'plan', zoomed: true, marked: 41, alsoMarkedOnStories: { 0: 9, 2: 20 } }))
    expect(text).toContain('marked in all: 41')
    expect(text).toContain('9 on story 0, 20 on story 2')
  })

  it('says how thick a wall really gets', () => {
    const change = { guid: GUID, type: 'Wall', action: 'set', field: 'Construction_CompositeName', before: 'A', after: 'B', section: { before: { thickness: 0.45 }, after: { thickness: 0.52 } } }
    const text = said(cadChange({ id: 'c', title: 't', cadProjectName: 'Haus', status: 'previewed', changes: [change, { ...change }] }))
    expect(text).toContain('from 0.45 m to 0.52 m on 2 element(s)')
  })

  it('says which layers of a wall change, and that a build-up is new', () => {
    const rows = [{ guid: GUID, type: 'Wall', action: 'set', field: 'Construction_CompositeName', before: 'AW 25 + 18', after: 'AW 38 + 14' }]
    const layers = (...ones: [string, number][]) => ones.map(([name, thickness]) => ({ name, thickness, core: false }))
    const composites = {
      'AW 25 + 18': { thickness: 0.45, layers: layers(['EPS', 0.18], ['Hochlochziegel', 0.25], ['Kalkputz', 0.02]) },
      'AW 38 + 14': { thickness: 0.54, layers: layers(['Holzwolle', 0.14], ['Hochlochziegel', 0.38], ['Kalkputz', 0.02]), isNew: true },
    }
    const change = { id: 'c', title: 't', cadProjectName: 'Haus', status: 'previewed', changes: rows, picture: { plan: null, plans: [], composites } }
    const text = said(cadChange(change))
    expect(text).toContain('"EPS" 0.18 m → none, "Hochlochziegel" 0.25 m → 0.38 m, "Holzwolle" none → 0.14 m')
    expect(text).toContain('"AW 38 + 14" is a new composite')
    expect(text).not.toContain('Kalkputz')
    expect(said(cadChange({ ...change, picture: null }))).not.toContain('layers that change')
  })

  it('names in the overview everything a change can name', () => {
    const text = said(
      cadRead({
        projectName: 'Haus',
        stories: [{ index: 2, name: '2. Obergeschoss', elevation: 6 }],
        elementCounts: { Wall: 42 },
        selection: { count: 1, rows: [{ guid: GUID, type: 'Wall', elementId: 'W-01', story: 2, values: {} }] },
        composites: ['AW 38, verputzt', 'IW 12'],
        compositeThicknesses: { 'IW 12': 0.12 },
        compositeLayers: { 'IW 12': [{ name: 'Ziegel', thickness: 0.12 }] },
        layers: [{ name: 'Wände', elements: 42 }, { name: 'Raster', elements: 0 }],
        zoneCategories: ['Wohnen'],
        choices: { Category_Position: ['Außen', 'Innen'] },
      })
    )
    expect(text).toContain('composites with their whole thickness and their layers from the outside in (2): "AW 38, verputzt", "IW 12" 0.12 m ("Ziegel" 0.12)')
    expect(text).toContain('layers with elements (1): "Wände" 42')
    expect(text).toContain('empty layers (1): "Raster"')
    expect(text).toContain('zone categories (1): "Wohnen"')
    expect(text).toContain('Category_Position (2): "Außen", "Innen"')
    expect(text).toContain('2 | 2. Obergeschoss | 6')
    expect(text).toContain(GUID)
  })

  it('says of each element column whether it can be set', () => {
    const text = said(
      cadRead({
        rows: [{ guid: GUID, type: 'Wall', elementId: 'W-01', story: 2, values: { Fire: 'EI 30', General_Width: 0.2 } }],
        columns: [{ key: 'Fire', type: 'string', unit: null, editable: true, calculated: true }, { key: 'General_Width', type: 'length', unit: 'm', editable: false }],
        unknownColumns: [],
        groups: [
          { type: 'Wall', idPrefix: 'AW', composite: 'AW 38', thickness: 0.38, count: 10 },
          { type: 'Wall', idPrefix: 'AW_Lift', composite: null, thickness: 0.2, count: 4 },
        ],
        total: 14,
      })
    )
    expect(text).toContain('can be set in `properties`: Fire')
    expect(text).toContain('read-only: General_Width')
    expect(text).toContain('calculated by a formula, which a new value would replace: Fire')
    expect(text).toContain('All 14 matched elements by what they are now, all with type Wall')
    expect(text).toContain('4 | AW_Lift | none | 0.2')
  })

  it('shows the options and the localized name of a property', () => {
    const text = said(cadRead({ properties: [{ key: 'Category_Position', label: 'Position', type: 'singleEnum', unit: null, editable: true, options: ['Außen', 'Innen'] }], total: 1 }))
    expect(text).toContain('Category_Position | Position | singleEnum | yes | ')
    expect(text).toContain('Außen')
  })

  it('gives the reason of a command that cannot run', () => {
    expect(said(cadRead({ commands: [{ name: 'elements_create_labels', access: 'refused', description: 'It cannot be undone.' }] }))).toContain(
      'elements_create_labels | refused | It cannot be undone.'
    )
  })

  it('says what the drawing no longer says, and what it looked at', () => {
    const finding = { kind: 'labelTextTyped', guid: GUID, type: 'Label', elementId: null, story: 2, layer: 'Text', related: [], detail: { text: 'EI 30' } }
    const text = said(cadRead({ findings: [finding], total: 1, counts: { labelTextTyped: 1 }, looked: { Label: 14, Layout: 5 } }))
    expect(text).toContain('1 findings in the drawing: labelTextTyped 1.')
    expect(text).toContain('looked at: Label 14, Layout 5')
    expect(text).toContain('EI 30')
  })

  it('lists changes of earlier questions as history, not as an answer to this one', () => {
    const change = { id: GUID, title: 'AW 2. OG', status: 'previewed', createdAt: '2026-12-22T10:00:00.000Z', changes: [{ action: 'set', field: 'Fire', after: 'EI 30' }, { action: 'set', field: 'Fire', after: 'EI 30' }] }
    const text = said(cadRead({ models: [{ projectName: 'Haus', selection: { count: 0 } }], unlinked: [], check: null, changes: [change] }))
    expect(text).toContain('Changes of earlier questions')
    expect(text).toContain('2 × Fire = EI 30')
    expect(text).toContain('only when it sets the same values on the same elements')
  })
})

describe('the change print', () => {
  it('says why these elements and what was left out', () => {
    const text = said(
      cadChange({
        id: GUID,
        title: 'Außenwände 2. OG',
        cadProjectName: 'Haus',
        status: 'previewed',
        reason: 'Position Außen im 2. OG.',
        leftOut: [{ guid: GUID, what: 'Liftwand W-09', why: 'hat keinen mehrschichtigen Aufbau' }],
        changes: [{ guid: GUID, type: 'Wall', elementId: 'W-01', story: 2, action: 'set', field: 'Construction_CompositeName', before: 'A', after: 'B' }],
        outcome: null,
      })
    )
    expect(text).toContain('reason: Position Außen im 2. OG.')
    expect(text).toContain('"Liftwand W-09" | hat keinen mehrschichtigen Aufbau')
  })

  it('gives the reason for walls unlike the others, and says when typed values replace a formula', () => {
    const numbered = { guid: GUID, type: 'Door', elementId: 'T-01', story: 2, action: 'set', field: 'Doors/Number', before: '7', after: 'T2.01' }
    const change = { id: GUID, title: 'Türnummern', cadProjectName: 'Haus', leftOut: [{ guid: GUID, what: 'W-09', unlike: 'no_composite' }], outcome: null }
    const printed = (status: string, beforeStatus: string) =>
      said(cadChange({ ...change, status, changes: [{ ...numbered, beforeStatus, afterStatus: 'own' }] }))
    expect(printed('previewed', 'calculated')).toContain('A formula gives Doors/Number now, and typed values would replace it on 1 element(s)')
    expect(printed('previewed', 'own')).not.toContain('formula')
    expect(printed('applied', 'calculated')).not.toContain('formula')
    expect(printed('previewed', 'own')).toContain('it has no layered build-up')
  })

  it('says which rooms go along with it, so that nobody asks the person to update them', () => {
    const zones = (count: number) => Array.from({ length: count }, (_, at) => ({ guid: `${GUID}${at}` }))
    const change = { id: GUID, title: 'AW dicker', cadProjectName: 'Haus', changes: [], outdatedZones: zones(3), outcome: null }
    expect(said(cadChange({ ...change, status: 'previewed' }))).toContain('zones that applying it updates along with it: 3. The person has nothing to do for them')
    const outcome = { verified: 1, unverified: 0, updatedZones: zones(2), outdatedZones: zones(1) }
    const text = said(cadChange({ ...change, status: 'applied', outcome }))
    expect(text).toContain('zones updated along with it: 2')
    expect(text).toContain('zones that could NOT be updated, tell the person: 1')
    expect(said(cadChange({ ...change, status: 'applied', outcome: { ...outcome, zonesFollow: true } }))).toContain('zones being updated right now: 1')
    expect(said(cadChange({ ...change, status: 'applying', waiting: 'drawing' }))).toContain('the person is drawing in Archicad')
  })
})
