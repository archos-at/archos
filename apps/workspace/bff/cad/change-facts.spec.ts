import { describe, expect, it } from 'vitest'
import { changeFact, type DecidedChange } from './change-facts'
import type { CadChangeRow } from './wire'

const row = (at: number, over: Partial<CadChangeRow> = {}): CadChangeRow => ({
  guid: `g${at}`, type: 'Wall', elementId: `W-${at}`, story: 0, action: 'modify', field: 'Höhe', before: 2.8, after: 3, ...over,
})
const change = (over: Partial<DecidedChange> = {}): DecidedChange => ({
  id: 'c1', title: 'Wände höher', status: 'previewed', changes: [row(1), row(1, { field: 'Dicke' }), row(2)], leftOutRows: [], outcome: null, supersededBy: null, stays: [], ...over,
})
const applied = { status: 'applied', outcome: { verified: 3, unverified: 0 } } as const

describe('changeFact', () => {
  it('tells what was done on the standing yes from what the person pressed', () => {
    expect(changeFact(change(applied))).toContain('applied to 2 element(s)')
    expect(changeFact(change(applied), change({ status: 'applied' }))).toContain('TAKEN BACK')
  })

  it('says what was applied, left out and changed along with it', () => {
    const fact = changeFact(change({ ...applied, outcome: { verified: 3, unverified: 0, alsoChanged: [row(9)] }, leftOutRows: [row(3), row(3, { field: 'Dicke' })] }))
    expect(fact).toBe('c1 · "Wände höher" · applied to 2 element(s) · 3 of 3 value(s) read back as asked · left out by the person and NOT changed: W-3 · changed along with it, unannounced: W-9')
  })

  it('says which rooms were updated along with it, and names those that were not', () => {
    const zone = (guid: string, elementId: string | null = null) => ({ guid, elementId, story: 0, name: 'Bad', number: '02' })
    const fact = changeFact(change({ ...applied, outcome: { verified: 3, unverified: 0, updatedZones: [zone('a')], outdatedZones: [zone('b', 'R-01'), zone('c')] } }))
    expect(fact).toContain('1 zone(s) beside it updated along with it: nothing left to do there · 2 zone(s) could NOT be updated')
    expect(fact).toContain('old outline: R-01, 02 Bad')
  })

  it('says that rooms are still being updated, so that nobody is asked to do it', () => {
    const zones = [{ guid: 'a', elementId: 'R-01', story: 0, name: 'Bad', number: '02' }]
    const fact = changeFact(change({ ...applied, outcome: { verified: 3, unverified: 0, outdatedZones: zones, zonesFollow: true } }))
    expect(fact).toContain('1 zone(s) beside it are being updated right now')
    expect(fact).not.toContain('could NOT')
  })

  it('names what the machine could not write', () => {
    const missed = [{ guid: 'g1', field: 'Höhe', message: 'The label shows: EI 60' }]
    expect(changeFact(change({ ...applied, outcome: { verified: 2, unverified: 1, missed } }))).toContain('NOT written: W-1 (The label shows: EI 60)')
    const step = [{ guid: null, field: null, message: 'No such layout.', note: 'Der Grundriss kommt auf das Blatt.' }]
    expect(changeFact(change({ ...applied, outcome: { verified: 1, unverified: 1, missed: step } }))).toContain('NOT written: Der Grundriss kommt auf das Blatt. (No such layout.)')
  })

  it.each([
    ['waits', change(), 'NOT applied: waits for the person'],
    ['dismissed', change({ status: 'dismissed' }), 'dismissed by the person'],
    ['replaced', change({ status: 'superseded', supersededBy: 'c2' }), 'replaced by the newer preview c2'],
    ['withdrawn', change({ status: 'withdrawn' }), 'you withdrew it'],
    ['refused', change({ status: 'refused', outcome: { error: { code: 'drift', message: 'W-1 changed.', changed: 'none' } } }), 'nothing was changed · W-1 changed.'],
    ['unknown', change({ status: 'unknown' }), 'UNKNOWN whether it was written'],
  ])('never lets a change that is %s pass for applied', (_, one, words) => {
    expect(changeFact(one)).toContain(words)
    expect(changeFact(one)).not.toContain('applied to')
  })

  it('says a change was taken back, and that a failed try to take it back left it applied', () => {
    expect(changeFact(change(applied), change({ status: 'applied' }))).toContain('TAKEN BACK')
    expect(changeFact(change({ ...applied, stays: ['Ordner „Einreichung“'] }), change({ status: 'applied' }))).toContain('still there: Ordner „Einreichung“')
    expect(changeFact(change(applied), change({ status: 'refused' }))).toContain('applied to 2')
  })
})
