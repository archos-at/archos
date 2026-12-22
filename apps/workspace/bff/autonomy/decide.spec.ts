import { describe, expect, it } from 'vitest'
import { askedByRecord, isBackToAsking, mayStandAlone, resultOf, type PastDecision } from './decide'

const past = (over: Partial<PastDecision> = {}): PastDecision => ({ operation: 'cad-change-apply', through: 'mode', measured: 'as_announced', ...over })
const missed = past({ measured: 'otherwise', takenBack: 'by_mode' })
const codes = (operation: string, decisions: PastDecision[]) => askedByRecord(operation, decisions).map(({ code }) => code)

describe('whether anything may stand alone', () => {
  it.each([
    ['report', true, true],
    ['report', false, false],
    ['ask', true, false],
    ['ask', false, false],
  ] as const)('%s, office allows %s: %s', (mode, officeAllows, expected) => {
    expect(mayStandAlone({ mode, officeAllows })).toBe(expected)
  })
})

describe('what a conversation has shown so far', () => {
  it('asks for nothing while everything came out as announced', () => {
    expect(codes('cad-change-apply', [past(), past()])).toEqual([])
  })

  it('asks for the next one of the same kind after one miss, and for no other', () => {
    expect(codes('cad-change-apply', [missed])).toEqual(['missed_before'])
    expect(codes('document-rename', [missed])).toEqual([])
  })

  it('clears the miss once the person said yes to one like it', () => {
    expect(codes('cad-change-apply', [past({ through: 'person', measured: undefined }), missed])).toEqual([])
  })

  it('goes back to asking for everything after the second miss, whatever came between', () => {
    expect(codes('document-rename', [missed, past(), missed])).toEqual(['back_to_asking'])
  })

  it.each([
    ['could not be taken back', past({ measured: 'otherwise', takenBack: 'failed' })],
    ['could not be read back', past({ measured: 'unknown' })],
  ])('goes back to asking after a single one that %s', (_what, wrong) => {
    expect(isBackToAsking([wrong])).toBe(true)
  })

  it('counts neither what the person decided nor what never happened', () => {
    const none = [past({ through: 'person', measured: 'otherwise' }), past({ measured: 'nothing_changed' }), past({ measured: 'nothing_changed' })]
    expect(isBackToAsking(none)).toBe(false)
    expect(codes('cad-change-apply', none)).toEqual([])
  })
})

describe('a measured result', () => {
  it('is as announced only without any difference', () => {
    expect(resultOf([]).measured).toBe('as_announced')
    expect(resultOf([{ code: 'not_as_asked' }]).measured).toBe('otherwise')
  })
})
