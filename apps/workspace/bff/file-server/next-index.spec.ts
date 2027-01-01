import { describe, expect, it } from 'vitest'
import { lastNameOf } from './mount'
import { mayBeCopyOf, mayBeNextStateInProject, nextIndexAmong, samePlan } from './next-index'

const COPIED = new Date('2026-12-01T08:00:00Z')
const LATER = new Date('2026-12-20T08:00:00Z')
const beside = (...names: string[]) => names.map((name) => ({ path: `Plans/${name}`, modified: LATER }))
const nextOf = (name: string, ...names: string[]): string | null => {
  const found = nextIndexAmong(name, COPIED, beside(...names), lastNameOf)
  return found && lastNameOf(found.path)
}

describe('the next index of a sheet beside it', () => {
  it.each([
    ['RG8-105_A.pdf', 'RG8-105_B.pdf'],
    ['RG8-105_A_Top floor.pdf', 'RG8-105_B_Top floor.pdf'],
    ['RG8-105.pdf', 'RG8-105_A.pdf'],
    ['Ground floor Index A.pdf', 'Ground floor Index B.pdf'],
    ['Section AA_rev01.pdf', 'Section AA_rev02.pdf'],
    ['Section AA_v9.pdf', 'Section AA_V10.PDF'],
    ['Plan 12 (Index C).pdf', 'Plan 12 (Index D).pdf'],
  ])('knows that %s is followed by %s', (name, next) => {
    expect(nextOf(name, next)).toBe(next)
  })

  it.each([
    ['another sheet', 'RG8-105_A.pdf', 'RG8-106_B.pdf'],
    ['another building, side or type', 'Section A.pdf', 'Section B.pdf'],
    ['the index before', 'RG8-105_B.pdf', 'RG8-105_A.pdf'],
    ['the same plan as another kind of file', 'RG8-105_A.pdf', 'RG8-105_B.dwg'],
    ['another title behind the index', 'RG8-105_A_Top floor.pdf', 'RG8-105_B_Cellar.pdf'],
    ['a number that is no index', 'Minutes 14.pdf', 'Minutes 15.pdf'],
  ])('takes %s for something else', (_, name, other) => {
    expect(nextOf(name, other)).toBeNull()
  })

  it('names the last one, and none that was saved before the copy was made', () => {
    expect(nextOf('RG8-105_A.pdf', 'RG8-105_B.pdf', 'RG8-105_D.pdf', 'RG8-105_C.pdf')).toBe('RG8-105_D.pdf')
    expect(nextIndexAmong('RG8-105_A.pdf', LATER, beside('RG8-105_B.pdf'), lastNameOf)).toBeNull()
  })
})

describe('one plan under two names', () => {
  it.each([
    ['LG12_AP_EG_Grundriss_Index_C.pdf', 'EG_Grundriss_Index_C.pdf', { own: 3, other: 3, isSameSheet: false }],
    ['EG_Grundriss_Index_B.pdf', 'LG12_AP_EG_Grundriss_Index_C.pdf', { own: 2, other: 3, isSameSheet: false }],
    ['S-101_D.pdf', 'S-101_C.pdf', { own: 4, other: 3, isSameSheet: true }],
    ['LG12_AP_EG_Grundriss_Index_C.pdf', 'OG_Grundriss_Index_C.pdf', null],
    ['LG12_AP_EG_Grundriss_Index_C.pdf', 'Grundriss_Index_C.pdf', null],
    ['LG12_AP_EG_Grundriss_Index_C.pdf', 'EG_Grundriss_Index_C.dwg', null],
    ['LG12_AP_EG_Grundriss_Index_C.pdf', 'EG_Grundriss.pdf', null],
    ['LG12_AP_XEG_Grundriss_Index_C.pdf', 'EG_Grundriss_Index_C.pdf', null],
  ])('%s and %s: %j', (name, other, expected) => {
    expect(samePlan(name, other)).toEqual(expected)
  })
})

describe('a file that may be the next state of one without an index', () => {
  it.each([
    ['Fire concept.pdf', 'Fire concept_v2.pdf', true],
    ['Fire concept.pdf', 'Fire concept_Mill Lane_v2.pdf', true],
    ['Fire concept.pdf', 'Fire concept_Mill Lane.pdf', false],
    ['Fire concept.pdf', 'Fire concept_v1.pdf', false],
    ['Fire concept.pdf', 'Fire concept_draft_v2.pdf', false],
    ['Fire concept.pdf', 'Fire concept_v2.docx', false],
    ['Ground floor.pdf', 'Electrics_Ground floor_Index C.pdf', false],
    ['Fire concept_v3.pdf', 'Fire concept_v2.pdf', false],
  ])('after %s comes %s: %s', (name, other, follows) => {
    expect(mayBeNextStateInProject(name, other, 'House Mill Lane')).toBe(follows)
  })
})

describe('two names that likely stand for one file', () => {
  it.each([
    ['GR_EG_IndexB.pdf', 'GR_EG_IndexB_from-mail.pdf', true],
    ['LG12_GR_EG_IndexB.pdf', 'GR_EG_IndexB.pdf', true],
    ['GR_EG_IndexB.pdf', 'GR_EG_IndexC.pdf', false],
    ['GR_EG_IndexB.pdf', 'GR_OG_IndexB.pdf', false],
    ['GR_EG_IndexB.pdf', 'GR_EG_IndexB_from-mail.dwg', false],
    ['Protokoll 14.pdf', 'Protokoll 15.pdf', false],
  ])('%s and %s: %s', (one, other, alike) => {
    expect(mayBeCopyOf(one, other)).toBe(alike)
    expect(mayBeCopyOf(other, one)).toBe(alike)
  })
})
