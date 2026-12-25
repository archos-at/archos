import { describe, expect, it } from 'vitest'
import { changeFact, type DecidedChange } from './change-facts'
import type { CadChangeRow } from './wire'

const row = (at: number): CadChangeRow => ({ guid: `g${at}`, type: 'Wall', elementId: `W-${at}`, story: 0, action: 'modify', field: 'Höhe', before: 2.8, after: 3 })
const change = (over: Partial<DecidedChange> = {}): DecidedChange => ({
  id: 'c1', title: 'Wände höher', status: 'previewed', changes: [row(1), row(2)], leftOutRows: [], outcome: null, supersededBy: null, stays: [], ...over,
})
const applied = { status: 'applied', outcome: { verified: 2, unverified: 0 } } as const

describe('what the agent is told of a change', () => {
  it('names what the person left out and what the machine could not write as NOT changed', () => {
    const missed = [{ guid: 'g1', field: 'Höhe', message: 'The label shows: EI 60' }]
    const fact = changeFact(change({ ...applied, outcome: { verified: 1, unverified: 1, missed }, leftOutRows: [row(3)] }))
    expect(fact).toContain('left out by the person and NOT changed: W-3')
    expect(fact).toContain('NOT written: W-1')
  })

  it('never lets a change the person has not applied pass for applied', () => {
    const undecided = [
      change(),
      change({ status: 'dismissed' }),
      change({ status: 'superseded', supersededBy: 'c2' }),
      change({ status: 'withdrawn' }),
      change({ status: 'refused', outcome: { error: { code: 'drift', message: 'W-1 changed.', changed: 'none' } } }),
      change({ status: 'unknown' }),
    ]
    for (const one of undecided) expect(changeFact(one)).not.toContain('applied by the person')
    expect(changeFact(change({ status: 'unknown' }))).toContain('UNKNOWN whether it was written')
  })

  it('says a change was taken back, and that a failed try to take it back left it applied', () => {
    expect(changeFact(change(applied), change({ status: 'applied' }))).toContain('TAKEN BACK')
    expect(changeFact(change(applied), change({ status: 'refused' }))).toContain('applied by the person')
  })
})
