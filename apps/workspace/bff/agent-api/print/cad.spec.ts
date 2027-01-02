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

describe('the open model print', () => {
  it('states what was shown and leaves what to say about it to the agent', () => {
    const text = said(cadShow({ shown: 0, found: 4, notFound: [], window: '3d', zoomed: false }))
    expect(text).toContain('not shown, hidden, cut away or outside this window: 4')
    expect(text).not.toMatch(/\b(say so|tell the person|offer)\b/i)
  })

  it('says of each element column whether it can be set, and where a new value would replace a formula', () => {
    const text = said(
      cadRead({
        rows: [{ guid: GUID, type: 'Wall', elementId: 'W-01', story: 2, values: { Fire: 'EI 30', General_Width: 0.2 } }],
        columns: [{ key: 'Fire', type: 'string', unit: null, editable: true, calculated: true }, { key: 'General_Width', type: 'length', unit: 'm', editable: false }],
        unknownColumns: [],
        total: 1,
      })
    )
    expect(text).toContain('can be set in `properties`: Fire')
    expect(text).toContain('read-only: General_Width')
    expect(text).toContain('calculated by a formula, which a new value would replace: Fire')
  })

  it('names the elements asked for that the open model does not have', () => {
    expect(said(cadRead({ rows: [], columns: [], unknownColumns: [], total: 0, notFound: [GUID] }))).toContain(`asked for, but not in the open model (1): "${GUID}"`)
  })

  it.each([
    ['a list', () => cadRead({ rows: [], columns: [], unknownColumns: [], total: 4, missedWithoutValue: ['Fire'] })],
    ['what was shown', () => cadShow({ shown: 4, found: 4, notFound: [], missedWithoutValue: ['Fire'] })],
    ['a change', () => cadChange({ id: GUID, title: 'x', cadProjectName: 'Haus', status: 'previewed', changes: [], missedWithoutValue: ['Fire'] })],
  ])('says of %s that an older connector left out the elements without a value', (_, printed) => {
    expect(said(printed())).toContain('INCOMPLETE: `ne` on "Fire" left out the elements without a value')
  })

  it('lists changes of earlier questions as history, not as an answer to this one', () => {
    const change = { id: GUID, title: 'AW 2. OG', status: 'previewed', createdAt: '2026-12-22T10:00:00.000Z', changes: [{ action: 'set', field: 'Fire', after: 'EI 30' }] }
    const text = said(cadRead({ models: [{ projectName: 'Haus', selection: { count: 0 } }], unlinked: [], check: null, changes: [change] }))
    expect(text).toContain('Changes of earlier questions')
    expect(text).toContain('only when it sets the same values on the same elements')
  })
})

describe('the change print', () => {
  const base = { id: GUID, title: 'Wände', cadProjectName: 'Haus', changes: [], outcome: null }

  it('says why these elements and what was left out', () => {
    const text = said(
      cadChange({
        ...base,
        status: 'previewed',
        reason: 'Position Außen im 2. OG.',
        leftOut: [{ guid: GUID, what: 'Liftwand W-09', why: 'hat keinen mehrschichtigen Aufbau' }],
        changes: [{ guid: GUID, type: 'Wall', elementId: 'W-01', story: 2, action: 'set', field: 'Construction_CompositeName', before: 'A', after: 'B' }],
      })
    )
    expect(text).toContain('reason: Position Außen im 2. OG.')
    expect(text).toContain('"Liftwand W-09" | hat keinen mehrschichtigen Aufbau')
  })

  it('reads back what the card warned of, before and after the person decided', () => {
    const cautions = ['Vor dem Lift bleiben 1,13 m.']
    expect(said(cadChange({ ...base, status: 'previewed', cautions }))).toContain(`the card warns above its button: ${cautions[0]}`)
    expect(said(cadChange({ ...base, status: 'applied', cautions }))).toContain(`the card warned before the person decided: ${cautions[0]}`)
  })

  it('says when typed values replace a formula, while the person has yet to decide', () => {
    const numbered = { guid: GUID, type: 'Door', elementId: 'T-01', story: 2, action: 'set', field: 'Doors/Number', before: '7', after: 'T2.01', afterStatus: 'own' }
    const printed = (status: string, beforeStatus: string) => said(cadChange({ ...base, status, changes: [{ ...numbered, beforeStatus }] }))
    expect(printed('previewed', 'calculated')).toContain('A formula gives Doors/Number now, and typed values would replace it on 1 element(s).')
    expect(printed('previewed', 'own')).not.toContain('formula')
    expect(printed('applied', 'calculated')).not.toContain('formula')
  })

  it('says what nobody has seen before the person decides, and what was not done after', () => {
    const open = { step: 1, command: 'elements_modify_doors', note: 'Die Tür EG wird breiter.', reason: 'Archicad cannot rehearse this command.' }
    const change = { ...base, rehearsed: false, unrehearsed: [open] }
    expect(said(cadChange({ ...change, status: 'previewed' }))).toContain('step 1, elements_modify_doors, not rehearsed: Archicad cannot rehearse this command.')
    const outcome = { verified: 1, unverified: 1, answered: 2, missed: [{ guid: null, field: null, message: 'This was not carried out.' }] }
    expect(said(cadChange({ ...change, status: 'applied', outcome }))).toContain('not done: This was not carried out.')
  })

  it('says what the person took out of an earlier change', () => {
    const preview = { ...base, status: 'previewed', takenOutBefore: [{ guid: GUID, elementId: 'W-12', wanted: 'AW03', times: 2 }] }
    expect(said(cadChange(preview))).toContain('person took out before: W-12 "AW03" 2×')
    expect(said(cadChange({ ...preview, takenOutBefore: undefined }))).not.toContain('took out')
  })

  it('says what the changed elements keep although their like have something else', () => {
    const wall = { guid: GUID, type: 'Wall', elementId: 'W-12', action: 'set', field: 'Construction_CompositeName', before: 'AW01', after: 'AW03' }
    const leftBehind = [{ property: 'Fire', has: 'EI 30', guids: [GUID.toLowerCase()], othersHave: 'EI 90', othersWithIt: 9, others: 9, nowLike: 'AW03' }]
    const preview = { ...base, status: 'previewed', changes: [wall], leftBehind }
    expect(said(cadChange(preview))).toContain('left behind: Fire "EI 30" on W-12; 0/9 others with "AW03" have it, 9 "EI 90"')
    expect(said(cadChange({ ...preview, leftBehind: undefined }))).not.toContain('left behind')
    const firstOfKind = [{ nowLike: 'AW03', others: 0, changed: 1, kept: [{ property: 'Fire', value: 'EI 30', count: 1 }] }]
    expect(said(cadChange({ ...preview, leftBehind: undefined, firstOfKind }))).toContain('others with "AW03": 0, too few to compare; kept: Fire "EI 30" 1/1')
  })

  it('keeps what Archicad works out along with a change out of what was asked, and never leaves it out by itself', () => {
    const sill = { guid: GUID, type: 'Window', elementId: 'F-1', story: 1, action: 'set', field: 'WindowDoor_SillHeightFromAnchor', before: 0.6, after: 0.9 }
    const head = { ...sill, action: 'modify', field: 'WindowDoor_HeadHeightFromAnchor', before: '2,10', after: '2,40', follows: true }
    const layout = cadChange({ ...base, status: 'previewed', changes: [sill, head] })
    expect(layout?.rows).toEqual([sill])
    expect(said(layout)).toContain('What Archicad works out along with it (1): not asked, never counted, and never left out by itself')
  })
})
