/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { indexDisagreement, withIndexInName } from './index-in-name'

describe('indexDisagreement', () => {
  it.each([
    ['House_GF_Index_B.pdf', 'C', { fileName: 'B', titleBlock: 'C' }],
    ['House GF rev.2.pdf', '3', { fileName: '2', titleBlock: '3' }],
    ['Index_b.pdf', 'Index C', { fileName: 'B', titleBlock: 'C' }],
  ])('%s against a title block printing %s', (filename, revision, expected) => {
    expect(indexDisagreement(filename, { revision })).toEqual(expected)
  })

  it.each([
    ['House_GF_Index_C.pdf', 'c'],
    ['House_rev_02.pdf', '2'],
    ['A-101 B ground floor.pdf', 'C'],
    ['House_GF_B.pdf', 'C'],
    ['House_final_v2.pdf', '1'],
    ['House_Index_B.pdf', '3'],
    ['House_Index_B.pdf', 'P01'],
    ['House_Index_B_rev_D.pdf', 'C'],
    ['House_Reverb.pdf', 'C'],
  ])('says nothing for %s with %s', (filename, revision) => {
    expect(indexDisagreement(filename, { revision })).toBeNull()
  })

  it('adds what the name says to the facts only where they disagree', () => {
    expect(withIndexInName('Plan_Index_B.pdf', { revision: 'C', page: 1 })).toEqual({ revision: 'C', page: 1, fileNameSaysIndex: 'B' })
    expect(withIndexInName('Plan_Index_C.pdf', { revision: 'C' })).toEqual({ revision: 'C' })
    expect(withIndexInName('Plan_Index_B.pdf', null)).toBeNull()
  })
})
