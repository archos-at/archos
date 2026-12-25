/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { deliveredAs, indexDisagreement, withIndexInName } from './index-in-name'

const HASH = 'sha256:aa'
const delivered = (name: string, revision: string) => ({
  metadata: deliveredAs(name, HASH),
  contentHash: HASH,
  pageCount: 1,
  revisionFacts: { revision },
})

describe('indexDisagreement', () => {
  it.each([
    ['House_GF_Index_B.pdf', 'C', { name: 'House_GF_Index_B.pdf', inName: 'B', titleBlock: 'C' }],
    ['House GF rev.2.pdf', '3', { name: 'House GF rev.2.pdf', inName: '2', titleBlock: '3' }],
    ['Index_b_2024-05-12.pdf', 'Index C', { name: 'Index_b_2024-05-12.pdf', inName: 'B', titleBlock: 'C' }],
  ])('%s against a title block printing %s', (name, revision, expected) => {
    expect(indexDisagreement(delivered(name, revision))).toEqual(expected)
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
    ['House Rev 12.05.2024.pdf', '3'],
    ['House Rev 12-05-24.pdf', '3'],
    ['House Index 1 von 3.pdf', '2'],
    ['House_Index_B_of_D.pdf', 'C'],
  ])('says nothing for %s with %s', (name, revision) => {
    expect(indexDisagreement(delivered(name, revision))).toBeNull()
  })

  it('says nothing once other content stands under the name than the one it arrived with', () => {
    expect(indexDisagreement({ ...delivered('Plan_Index_B.pdf', 'C'), contentHash: 'sha256:bb' })).toBeNull()
  })

  it('says nothing for a file whose arrival under a name was never recorded', () => {
    expect(indexDisagreement({ ...delivered('Plan_Index_B.pdf', 'C'), metadata: null })).toBeNull()
  })

  it.each([2, null])('says nothing for a file of %s pages, one title block being one page’s', (pageCount) => {
    expect(indexDisagreement({ ...delivered('Plan_Index_B.pdf', 'C'), pageCount })).toBeNull()
  })

  it('adds what the name says to the facts only where they disagree', () => {
    expect(withIndexInName(delivered('Plan_Index_B.pdf', 'C'))).toEqual({ revision: 'C', fileNameSaysIndex: 'B' })
    expect(withIndexInName(delivered('Plan_Index_C.pdf', 'C'))).toEqual({ revision: 'C' })
    expect(withIndexInName({ ...delivered('Plan_Index_B.pdf', 'C'), revisionFacts: null })).toBeNull()
  })
})
