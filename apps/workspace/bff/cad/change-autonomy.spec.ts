/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { AskReason } from '@/lib/autonomy/wire'
import { measureChange, weighChange } from './change-autonomy'
import type { CadChangeRow, CadChangeView } from './wire'

const row = (over: Partial<CadChangeRow> = {}): CadChangeRow => ({
  guid: 'w-1',
  type: 'Wall',
  elementId: 'AW-01',
  story: 0,
  action: 'modify',
  field: 'height',
  before: 2.8,
  after: 3,
  ...over,
})

type Previewed = Parameters<typeof weighChange>[0]
const SAFE: Previewed = { status: 'previewed', changes: [row()], rehearsed: true, unrehearsed: [], takeBack: 'whole', outcome: null }
const plus = (extra: CadChangeRow) => (safe: Previewed): Previewed => ({ ...safe, changes: [...safe.changes, extra] })

const REASONS: readonly [AskReason['code'], string, (safe: Previewed) => Previewed][] = [
  ['outdated', 'the preview is over', (safe) => ({ ...safe, status: 'superseded' })],
  ['deletes_elements', 'one element goes', plus(row({ guid: 'w-2', action: 'delete', field: null, before: null, after: null }))],
  ['not_rehearsed', 'one step was not rehearsed', (safe) => ({ ...safe, unrehearsed: [{ step: 1, command: 'x', note: 'x', reason: null }] as unknown as Previewed['unrehearsed'] })],
  ['overwrites_formulas', 'one value was calculated so far', plus(row({ guid: 'w-3', beforeStatus: 'calculated', afterStatus: 'set' } as unknown as Partial<CadChangeRow>))],
  ['no_way_back', 'nobody promised a way back', (safe) => ({ ...safe, takeBack: 'not' })],
]

const codes = (previewed: Previewed) => weighChange(previewed).asks.map(({ code }) => code)
const PAIRS = REASONS.flatMap((first, at) => REASONS.slice(at + 1).map((second) => [first, second] as const))

describe('whether a change to the open model may run on its own', () => {
  it('may when everything it needs was established', () => {
    expect(weighChange(SAFE)).toMatchObject({ asks: [], facts: { elements: 1, rehearsed: true, takeBack: 'whole', deleted: 0, formulas: 0 } })
  })

  it.each(REASONS)('%s alone is enough to ask: %s', (code, _what, make) => {
    expect(codes(make(SAFE))).toEqual([code])
  })

  it.each(PAIRS.map(([first, second]) => [first[0], second[0], first[2], second[2]] as const))('%s and %s are both said', (first, second, makeFirst, makeSecond) => {
    expect(codes(makeSecond(makeFirst(SAFE))).sort()).toEqual([first, second].sort())
  })

  it.each<[string, Partial<Previewed>, AskReason['code']]>([
    ['nothing in it', { changes: [] }, 'outdated'],
    ['an error noted on it', { outcome: { error: { code: 'drift', message: '', changed: 'none' } } as Previewed['outcome'] }, 'outdated'],
    ['a rehearsal that failed as a whole', { rehearsed: false }, 'not_rehearsed'],
    ['only part of a way back', { takeBack: 'partly' }, 'no_way_back'],
    ['a calculated value nobody says is kept', { changes: [row({ beforeStatus: 'calculated' } as Partial<CadChangeRow>)] }, 'overwrites_formulas'],
  ])('asks with %s', (_what, over, code) => {
    expect(codes({ ...SAFE, ...over })).toEqual([code])
  })

  it('counts each deleted element once and names the kind only where all are of one', () => {
    const gone = (guid: string, type: string, field: string | null = null) => row({ guid, type, action: 'delete', field })
    const asked = (...changes: CadChangeRow[]) => weighChange({ ...SAFE, changes }).asks[0]
    expect(asked(gone('a', 'Wall'), gone('a', 'Wall', 'id'), gone('b', 'Wall'))).toEqual({ code: 'deletes_elements', count: 2, type: 'Wall' })
    expect(asked(gone('a', 'Wall'), gone('b', 'Door'))).toEqual({ code: 'deletes_elements', count: 2, type: null })
  })
})

describe('what became of a change that ran on its own', () => {
  type After = Parameters<typeof measureChange>[0]
  const after = (outcome: object | null, over: Partial<After> = {}): After => ({ status: 'applied', changes: [row()], takeBack: 'whole', outcome: outcome as CadChangeView['outcome'], ...over })
  const FINE = { verified: 1, unverified: 0 }

  it('is as announced when every value reads back and the way back is there', () => {
    expect(measureChange(after(FINE))).toEqual({ measured: 'as_announced', differs: [] })
  })

  it.each<[string, object, Partial<After>, string]>([
    ['a value that did not read back', { ...FINE, unverified: 2 }, {}, 'not_confirmed'],
    ['an element that was missed', { ...FINE, missed: [{ guid: 'w-1' }] }, {}, 'not_confirmed'],
    ['a value read back as something else', { ...FINE, notConfirmed: [{ guid: 'w-1', found: 2 }] }, {}, 'not_confirmed'],
    ['an element nobody announced', { ...FINE, alsoChanged: [row({ guid: 'c-1', type: 'Column' })] }, {}, 'touched_more'],
    ['a way back that is gone', FINE, { takeBack: 'not' }, 'no_way_back'],
    ['something that stays when it is taken back', { ...FINE, zonesFollow: false }, { takeBack: 'partly' }, 'no_way_back'],
  ])('is not as announced with %s', (_what, outcome, over, code) => {
    const { measured, differs } = measureChange(after(outcome, over))
    expect([measured, differs.map((one) => one.code)]).toEqual(['otherwise', [code]])
  })

  const ALONG = { alsoChanged: ['referenceLineLocation', 'offset'].map((field) => row({ field })) }
  const ROOMS = { outdatedZones: [{ guid: 'z-1' }] }

  it.each<[string, object]>([
    ['other fields the program adjusted on the same elements', ALONG],
    ['a room that kept its old area', { ...ROOMS, zonesFollow: false }],
    ['a room still being worked out when the time to wait is over', { ...ROOMS, zonesFollow: true }],
    ['all of these', { ...ALONG, ...ROOMS }],
  ])('stays as announced with %s', (_what, outcome) => {
    expect(measureChange(after({ ...FINE, ...outcome }))).toEqual({ measured: 'as_announced', differs: [] })
  })

  it('finds a miss beside them, and says only the miss', () => {
    const other = row({ guid: 'c-1', type: 'Column', field: 'referenceLineLocation' })
    expect(measureChange(after({ ...FINE, ...ROOMS, alsoChanged: [...ALONG.alsoChanged, other] })).differs).toEqual([{ code: 'touched_more', count: 1, type: 'Column' }])
    expect(measureChange(after({ ...FINE, ...ROOMS, ...ALONG, unverified: 1 })).differs).toEqual([{ code: 'not_confirmed', count: 1 }])
  })

  it('is never called done without a measurement', () => {
    expect(measureChange(after(null)).measured).toBe('unknown')
    expect(measureChange(after(FINE, { status: 'applying' })).measured).toBe('unknown')
    expect(measureChange(after(FINE, { status: 'unknown' })).measured).toBe('unknown')
    expect(measureChange(after(null, { status: 'refused' })).measured).toBe('nothing_changed')
  })
})
