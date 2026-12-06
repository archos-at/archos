/**
 * @vitest-environment node
 *
 * The match key of "the same finding" a later check does not raise again.
 */
import { describe, expect, it } from 'vitest'
import { PLACE_TOLERANCE, sameFinding, samePlace, subjectKey, type FindingKey } from './set-aside-match'

const region: FindingKey = { finding: 'deviation', subject: 'Room 0.12', page: 1, x: 0.4, y: 0.3, w: 0.1, h: 0.08 }
const point = (x: number, y: number) => ({ page: 1, x, y, w: null, h: null })

describe('the subject', () => {
  it('ignores case, separators and leading zeros of a number', () => {
    expect(subjectKey('Raum 1.04')).toBe(subjectKey('raum 1-4'))
    expect(subjectKey(' Room  0.12 ')).toBe(subjectKey('room 0/12'))
    expect(subjectKey('Row 012')).toBe('row 12')
    expect(subjectKey('Room 000')).toBe('room 0')
  })

  it('keeps long numbers apart that a floating-point number would merge', () => {
    expect(subjectKey('Door 9007199254740993')).not.toBe(subjectKey('Door 9007199254740992'))
    expect(subjectKey('Door 009007199254740993')).toBe(subjectKey('door 9007199254740993'))
  })

  it('keeps 1.04 and 1.40 apart, and reads an empty subject as none', () => {
    expect(subjectKey('1.04')).not.toBe(subjectKey('1.40'))
    expect(subjectKey('  ')).toBeNull()
    expect(subjectKey(undefined)).toBeNull()
  })
})

describe('the place', () => {
  it('is another place on another page', () => {
    expect(samePlace(region, { ...region, page: 2 })).toBe(false)
  })

  it('holds for two regions that overlap by half of the smaller, or whose centres are within the tolerance', () => {
    expect(samePlace(region, { ...region, x: 0.44 })).toBe(true)
    expect(samePlace(region, { ...region, x: 0.47 })).toBe(false)
    expect(samePlace(region, { ...region, x: 0.4 + PLACE_TOLERANCE / 2, w: 0.3 })).toBe(true)
    expect(samePlace(region, { ...region, x: 0.7 })).toBe(false)
  })

  it('holds for a point inside a region grown by the tolerance', () => {
    expect(samePlace(point(0.45, 0.34), region)).toBe(true)
    expect(samePlace(region, point(0.51, 0.39))).toBe(true)
    expect(samePlace(point(0.6, 0.34), region)).toBe(false)
  })

  it('holds for two points within the tolerance', () => {
    expect(samePlace(point(0.5, 0.5), point(0.51, 0.51))).toBe(true)
    expect(samePlace(point(0.5, 0.5), point(0.53, 0.5))).toBe(false)
  })
})

describe('the same finding', () => {
  it('needs the same state, the same subject and the same place', () => {
    expect(sameFinding({ ...region, subject: 'room 0-12' }, region)).toBe(true)
    expect(sameFinding({ ...region, finding: 'undecidable' }, region)).toBe(false)
    expect(sameFinding({ ...region, subject: 'Room 0.14' }, region)).toBe(false)
    expect(sameFinding({ ...region, subject: null }, region)).toBe(false)
    expect(sameFinding({ ...region, y: 0.6 }, region)).toBe(false)
  })

  it('matches on state and place alone when neither names a subject', () => {
    expect(sameFinding({ ...region, subject: null }, { ...region, subject: null })).toBe(true)
  })
})
