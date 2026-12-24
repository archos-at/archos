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
      sections: [...(layout.opening ?? []), table(layout.rows, layout.columns).section, ...(layout.sections ?? [])],
      notes: layout.notes,
    },
    { limit: 20_000, page: 1, again: () => null }
  )
}

const GUID = 'A1B2C3D4-0000-4000-8000-000000000001'
const OTHER = 'A1B2C3D4-0000-4000-8000-000000000002'

describe('the open model print', () => {
  it('says in which window the elements are shown, and how many of those found the person does not see there', () => {
    expect(said(cadShow({ shown: 3, found: 3, notFound: [], window: '3d' }))).toContain('Shown in Archicad, in the 3D window: 3 elements.')
    expect(said(cadShow({ shown: 0, found: 4, notFound: [], window: '3d', zoomed: false }))).toContain('not shown, hidden, cut away or outside this window: 4')
    expect(said(cadShow({ shown: 1, notFound: [] }))).toContain('Shown in Archicad: 1 element.')
  })

  it('says which color stands for nothing', () => {
    expect(said(cadShow({ shown: 5, found: 5, notFound: [], window: '3d', matchedNothing: ['#d92d20'] }))).toContain('No element matches the group in #d92d20')
  })

  it('counts what was found on the stories the person does not look at now', () => {
    const text = said(cadShow({ shown: 12, found: 41, notFound: [], window: 'plan', onOtherStories: { 0: 9, 2: 20 } }))
    expect(text).toContain('Shown in Archicad, in the floor plan: 12 elements, of 41 found.')
    expect(text).toContain('9 on story 0, 20 on story 2')
    expect(text).not.toContain('hidden, cut away')
  })

  it('names the button that ends a highlight in the words the person reads on it', () => {
    expect(said(cadShow({ shown: 8, found: 8, notFound: [], window: 'plan', endedBy: 'Hervorhebung beenden' }))).toContain(
      'The highlight stays until the person presses "Hervorhebung beenden", or the next highlight replaces it.',
    )
    expect(said(cadShow({ shown: 8, found: 8, notFound: [], window: 'plan' }))).not.toContain('stays until')
  })

  it('states what was shown and leaves what to say about it to the agent', () => {
    const text = said(cadShow({ shown: 0, found: 2, notFound: [], window: 'plan', onOtherStories: { 2: 2 } }))
    expect(text).not.toMatch(/\b(say so|tell the person|offer)\b/i)
  })

  it('says how thick a wall really gets', () => {
    const change = { guid: GUID, type: 'Wall', action: 'set', field: 'Construction_CompositeName', before: 'A', after: 'B', section: { before: { thickness: 0.45 }, after: { thickness: 0.52 } } }
    const text = said(cadChange({ id: 'c', title: 't', cadProjectName: 'Haus', status: 'previewed', changes: [change, { ...change }] }))
    expect(text).toContain('from 0.45 m to 0.52 m on 2 element(s)')
  })

  it('says which layers of a wall change, and that a build-up is new', () => {
    const rows = [
      { guid: null, type: 'Composite', elementId: 'AW 38 + 14', action: 'create', field: null, kept: true },
      { guid: GUID, type: 'Wall', action: 'set', field: 'Construction_CompositeName', before: 'AW 25 + 18', after: 'AW 38 + 14' },
    ]
    const layers = (...ones: [string, number][]) => ones.map(([name, thickness]) => ({ name, thickness, core: false }))
    const composites = {
      'AW 25 + 18': { thickness: 0.45, layers: layers(['EPS', 0.18], ['Hochlochziegel', 0.25], ['Kalkputz', 0.02]) },
      'AW 38 + 14': { thickness: 0.54, layers: layers(['Holzwolle', 0.14], ['Hochlochziegel', 0.38], ['Kalkputz', 0.02]), isNew: true },
    }
    const change = { id: 'c', title: 't', cadProjectName: 'Haus', status: 'previewed', changes: rows, picture: { plan: null, composites } }
    const text = said(cadChange(change))
    expect(text).toContain('"EPS" 0.18 m → none, "Hochlochziegel" 0.25 m → 0.38 m, "Holzwolle" none → 0.14 m')
    expect(text).toContain('staying there after the change is taken back: Composite "AW 38 + 14"')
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

  it('says beside each height what it is measured from', () => {
    const sill = 'WindowDoor_SillHeightFromAnchor'
    const row = (guid: string, from: unknown, height = 0.97) => ({ guid, type: 'Window', elementId: 'F-1', story: 0, values: { [sill]: height, General_Width: 1.2 }, measuredFrom: { [sill]: from } })
    const columns = [{ key: sill, type: 'length', unit: 'm', editable: true }, { key: 'General_Width', type: 'length', unit: 'm', editable: false }]
    const read = (...rows: Record<string, unknown>[]) => said(cadRead({ rows, columns, unknownColumns: [], total: rows.length }))
    const printed = cadRead({ rows: [row(GUID, { point: 'wallBase' }), row(OTHER, { point: 'wallBase' })], columns, unknownColumns: [] })
    const { shared } = table(printed?.rows ?? [], printed?.columns ?? [])
    expect(shared).toContain(`${sill} measured from the base of its wall`)
    expect(shared.join(' ')).not.toContain('General_Width measured from')
    const unlike = read(row(GUID, { point: 'wallBase' }), row(OTHER, { point: 'story', story: 1, storyName: '1. OG' }, 0.2))
    expect(unlike).toContain(`guid | ${sill} [m] | ${sill} measured from`)
    expect(unlike).toContain('| 0.97 | the base of its wall')
    expect(unlike).toContain('| 0.2 | the level of story 1 "1. OG"')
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

  it('reads back what the card warned of, and says nothing where nobody wrote a caution', () => {
    const change = { id: GUID, title: 'Wände', cadProjectName: 'Haus', changes: [], outcome: null }
    const cautions = ['Vor dem Lift bleiben 1,13 m.', 'Zwei Beschriftungen nennen noch 45 cm.']
    expect(said(cadChange({ ...change, status: 'previewed', cautions }))).toContain(`the card warns above its button: ${cautions.join(' ')}`)
    expect(said(cadChange({ ...change, status: 'applied', cautions }))).toContain(`the card warned before the person decided: ${cautions.join(' ')}`)
    expect(said(cadChange({ ...change, status: 'previewed', cautions: [] }))).not.toContain('warn')
    const named = { text: 'Sieben davon heißen „Sonnensch_…".', elements: [`${GUID}1`, `${GUID}2`] }
    expect(said(cadChange({ ...change, status: 'previewed', cautions: [named] }))).toContain(`${named.text} [beside it a button leaves out its 2 element(s)]`)
  })

  it('says when typed values replace a formula', () => {
    const numbered = { guid: GUID, type: 'Door', elementId: 'T-01', story: 2, action: 'set', field: 'Doors/Number', before: '7', after: 'T2.01' }
    const change = { id: GUID, title: 'Türnummern', cadProjectName: 'Haus', leftOut: [], outcome: null }
    const printed = (status: string, beforeStatus: string) =>
      said(cadChange({ ...change, status, changes: [{ ...numbered, beforeStatus, afterStatus: 'own' }] }))
    expect(printed('previewed', 'calculated')).toContain('A formula gives Doors/Number now, and typed values would replace it on 1 element(s). The card warns of it')
    expect(printed('previewed', 'calculated')).not.toMatch(/tell the person/i)
    expect(printed('previewed', 'own')).not.toContain('formula')
    expect(printed('applied', 'calculated')).not.toContain('formula')
  })

  it('names the walls built unlike the others, which the person can leave out', () => {
    const wall = (at: number, elementId: string, before: string | null, thickness: number) => ({
      guid: `${GUID}${at}`, type: 'Wall', elementId, story: 2, action: 'set', field: 'Construction_CompositeName', before, after: 'AW 50', section: { before: { thickness } },
    })
    const changes = [wall(1, 'AW_1', 'AW 25', 0.38), wall(2, 'AW_2', 'AW 25', 0.38), wall(3, 'AW_3', 'AW 25', 0.38), wall(4, 'Lift_4', null, 0.2)]
    const picture = { plan: null, composites: {}, unlike: [changes[3].guid] }
    const change = { id: GUID, title: 'AW', cadProjectName: 'Haus', status: 'previewed', changes, picture, outcome: null }
    expect(said(cadChange(change))).toContain('1 of the elements differ from most others of their type in build or name and are part of the change: Lift_4 (no composite, 0.2 m)')
    expect(said(cadChange({ ...change, picture: null }))).not.toContain('differ from most others')
  })

  it('says what moves along with its host', () => {
    const moved = { guid: GUID, type: 'Wall', elementId: 'IW-01', story: 0, action: 'set', field: 'begCoordinate', before: 'a', after: 'b' }
    const change = { id: GUID, title: 'Wand', cadProjectName: 'Haus', status: 'previewed', changes: [moved], outcome: null }
    const picture = { plan: null, composites: {}, carried: [{ type: 'Door', count: 1 }] }
    expect(said(cadChange({ ...change, picture }))).toContain('moves along with its host, without a value of its own here: 1 Door.')
    expect(said(cadChange(change))).not.toContain('moves along')
  })

  it('says what nobody has seen before the person decides, and what could not be read back after', () => {
    const open = { step: 1, command: 'elements_modify_doors', note: 'Die Tür EG wird breiter.', reason: 'Archicad cannot rehearse this command.' }
    const change = { id: GUID, title: 'Tür', cadProjectName: 'Haus', changes: [], rehearsed: false, unrehearsed: [open], outcome: null }
    const text = said(cadChange({ ...change, status: 'previewed' }))
    expect(text).toContain('step 1, elements_modify_doors, not rehearsed: Archicad cannot rehearse this command. The card tells the person: "Die Tür EG wird breiter."')
    const touches = [{ does: 'reads', what: 'C:\\Büro\\Türen.prf' }]
    const reaching = said(cadChange({ ...change, status: 'previewed', unrehearsed: [{ ...open, touches }] }))
    expect(reaching).toContain('"Die Tür EG wird breiter." and names by itself: reads "C:\\Büro\\Türen.prf"')
    const outcome = { verified: 1, unverified: 1, answered: 2, missed: [{ guid: null, field: null, message: 'This was not carried out.' }] }
    const after = said(cadChange({ ...change, status: 'applied', outcome }))
    expect(after).toContain('by Archicad\'s own word, which cannot be read back: 2 step(s)')
    expect(after).toContain('not done: This was not carried out.')
    expect(after).not.toContain('The card tells the person')
  })

  it('says of a command whether it can be tried out before', () => {
    const text = said(cadRead({ commands: [{ name: 'elements_modify_doors', access: 'change', rehearsed: false, description: 'Modifies doors.' }, { name: 'elements_modify_walls', access: 'change', description: 'Modifies walls.' }] }))
    expect(text).toContain('elements_modify_doors | no | Modifies doors.')
    expect(text).toContain('Give its step a `note`')
  })

  it('prints what Archicad works out along with it apart from what was asked, with the library parts and what the elements are', () => {
    const sill = { guid: GUID, type: 'Window', elementId: 'F-1', story: 1, action: 'set', field: 'WindowDoor_SillHeightFromAnchor', before: 0.6, after: 0.9, part: 'Fenster 25' }
    const head = { ...sill, action: 'modify', field: 'WindowDoor_HeadHeightFromAnchor', before: '2,10', after: '2,40', follows: true }
    const picture = {
      plan: null,
      composites: {},
      fields: { WindowDoor_HeadHeightFromAnchor: { name: 'Sturzhöhe', measure: null }, Category_StructuralFunction: { name: 'Tragende Funktion', measure: null } },
      identities: { [GUID]: { Category_StructuralFunction: 'Nicht tragend' } },
    }
    const change = { id: GUID, title: '1 Fenster', cadProjectName: 'Haus', status: 'previewed', changes: [sill, head], picture, outcome: null }
    const layout = cadChange(change)
    expect(layout?.rows).toEqual([sill])
    const text = said(layout)
    expect(text).toContain('What Archicad works out along with it (1): not asked, never counted, and never left out by itself')
    expect(text).toContain('WindowDoor_HeadHeightFromAnchor "Sturzhöhe"')
    expect(text).toContain('library parts of the elements: 1 × "Fenster 25"')
    expect(text).toContain('Category_StructuralFunction "Tragende Funktion": "Nicht tragend" 1')
    expect(said(cadChange({ ...change, changes: [sill], picture: null }))).not.toContain('works out along')
    expect(text).not.toContain('values were read for')
    const partly = said(cadChange({ ...change, picture: { ...picture, valuesRead: { elements: 80, of: 200 } } }))
    expect(partly).toContain("Archicad's own values were read for 80 of 200 elements; what Archicad works out for the rest is not on the card")
  })

  it('says what each value before and after is in, for asked values and for what Archicad works out', () => {
    const sill = { guid: GUID, type: 'Window', elementId: 'F-1', story: 1, action: 'set', field: 'WindowDoor_SillHeightFromAnchor', before: 0.6, after: 0.9, unit: 'm' }
    const turned = { ...sill, field: 'Türen/Öffnungswinkel', before: 90, after: 110, unit: 'deg' }
    const head = { ...sill, action: 'modify', field: 'WindowDoor_HeadHeightFromAnchor', before: '210,0', after: '240,0', unit: 'cm', follows: true }
    const text = said(cadChange({ id: GUID, title: '1 Fenster', cadProjectName: 'Haus', status: 'previewed', changes: [sill, turned, head], outcome: null }))
    expect(text).toContain('| before | after | unit')
    expect(text).toContain('| 0.6 | 0.9 | m')
    expect(text).toContain('| 90 | 110 | deg')
    expect(text).toContain('| 210,0 | 240,0 | cm')
  })

  it('says what a changed height and one Archicad works out along with it are measured from', () => {
    const sill = { guid: GUID, type: 'Window', elementId: 'F-1', story: 1, action: 'set', field: 'WindowDoor_SillHeightFromAnchor', before: 0.6, after: 0.9, unit: 'm', measuredFrom: { point: 'wallBase' } }
    const level = { ...sill, action: 'modify', field: 'General_ElevationToProjectZero', before: 3.6, after: 3.9, follows: true, measuredFrom: { point: 'projectZero' } }
    const text = said(cadChange({ id: GUID, title: '1 Fenster', cadProjectName: 'Haus', status: 'previewed', changes: [sill, level], outcome: null }))
    expect(text).toContain('| before | after | unit | measured from')
    expect(text).toContain('| 0.6 | 0.9 | m | the base of its wall')
    expect(text).toContain('| 3.6 | 3.9 | m | project zero')
  })

  it('says which rooms go along with it, so that nobody asks the person to update them', () => {
    const zones = (count: number) => Array.from({ length: count }, (_, at) => ({ guid: `${GUID}${at}` }))
    const change = { id: GUID, title: 'AW dicker', cadProjectName: 'Haus', changes: [], outdatedZones: zones(3), outcome: null }
    expect(said(cadChange({ ...change, status: 'previewed' }))).toContain('zones that applying it updates along with it, with their area as the card shows it: 3 (')
    const outcome = { verified: 1, unverified: 0, updatedZones: zones(2), outdatedZones: zones(1) }
    const text = said(cadChange({ ...change, status: 'applied', outcome }))
    expect(text).toContain('zones updated along with it, with their area: 2 (')
    expect(text).toContain('zones that could NOT be updated, which the card names and asks the person to update in Archicad: 1 (')
    expect(text).not.toMatch(/tell the person/i)
    expect(said(cadChange({ ...change, status: 'applied', outcome: { ...outcome, zonesFollow: true } }))).toContain('zones being updated right now: 1 (')
    expect(said(cadChange({ ...change, status: 'applying', waiting: 'drawing' }))).toContain('the person is drawing in Archicad')
  })

  it('names each room with its area before and after, and only the area before where no face of a moving wall reaches it', () => {
    const outdatedZones = [
      { guid: `${GUID}1`, number: 'E02.22', name: 'Zimmer', area: { before: 18.4, after: 17.1 } },
      { guid: `${GUID}2`, number: 'E02.23', name: 'Zimmer', area: { before: 14, after: null } },
    ]
    const text = said(cadChange({ id: GUID, title: 'Wand verschieben', cadProjectName: 'Haus', changes: [], outdatedZones, outcome: null, status: 'previewed' }))
    expect(text).toContain('E02.22 Zimmer')
    expect(text).toContain('18.4 m² → 17.1 m²')
    expect(text).toContain('14 m² before')
  })
})
