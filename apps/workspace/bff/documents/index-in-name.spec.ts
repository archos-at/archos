/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { deliveredAs, indexDisagreement } from './index-in-name'

const HASH = 'sha256:aa'
const delivered = (name: string, revision: string) => ({
  filename: name,
  metadata: deliveredAs(name, HASH),
  contentHash: HASH,
  pageCount: 1,
  revisionFacts: { revision },
})

describe('indexDisagreement', () => {
  it.each([
    ['House_GF_Index_B.pdf', 'C', 'B', 'C'],
    ['House GF rev.2.pdf', '3', '2', '3'],
    ['Rev_2_2024-05-12.pdf', '3', '2', '3'],
    ['Index_B_2024-05-12.pdf', 'Index C', 'B', 'C'],
    ['House GF Index B 12.05.2024 M1-100.pdf', 'C', 'B', 'C'],
    ['house_index_b.pdf', 'C', null, null],
    ['Ground floor Index B.pdf', 'C', null, null],
    ['GR_EG_Rev_v_12-05-2024.pdf', 'C', null, null],
    ['Grundriss Rev. v. 12.05.2024.pdf', 'C', null, null],
    ['GR_Index_u_Legende.pdf', 'B', null, null],
    ['GR_Rev_f_Ausfuehrung.pdf', 'B', null, null],
    ['Rev_E-Plan_EG.pdf', 'B', null, null],
    ['Index E-Technik EG.pdf', 'B', null, null],
    ['Index A-101.pdf', 'C', null, null],
    ['Planvergleich_Index_A-B.pdf', 'B', null, null],
    ['Vergleich Rev A zu B.pdf', 'B', null, null],
    ['Plan_Rev_2_OG.pdf', '4', null, null],
    ['Plan Rev. 1. OG.pdf', '3', null, null],
    ['GR Index 2. OG.pdf', '1', null, null],
    ['Grundriss Rev 12. Mai.pdf', '3', null, null],
    ['Aenderungen seit Index B.pdf', 'C', null, null],
    ['Fragen zu Index B.pdf', 'C', null, null],
    ['Plan nach Rev B.pdf', 'C', null, null],
    ['House_GF_Index_C.pdf', 'c', null, null],
    ['House_rev_02.pdf', '2', null, null],
    ['A-101 B ground floor.pdf', 'C', null, null],
    ['House_GF_B.pdf', 'C', null, null],
    ['House_final_v2.pdf', '1', null, null],
    ['House_Index_B.pdf', '3', null, null],
    ['House_Index_B.pdf', 'P01', null, null],
    ['House_Index_B_rev_D.pdf', 'C', null, null],
    ['House_Reverb.pdf', 'C', null, null],
    ['House Rev 12.05.2024.pdf', '3', null, null],
    ['House Rev 12-05-24.pdf', '3', null, null],
    ['House Index 1 von 3.pdf', '2', null, null],
  ])('%s against a title block printing %s reads %s against %s', (name, revision, inName, titleBlock) => {
    expect(indexDisagreement(delivered(name, revision))).toEqual(inName && { name, inName, titleBlock })
  })

  it('answers the name shown now, and only while it still states the index the content arrived under', () => {
    const plan = delivered('Plan_Index_B.pdf', 'C')

    expect(indexDisagreement({ ...plan, displayName: 'EG Index B.pdf' })?.name).toBe('EG Index B.pdf')
    expect(indexDisagreement({ ...plan, displayName: 'EG.pdf' })).toBeNull()
    expect(indexDisagreement({ ...plan, displayName: 'EG Index C.pdf' })).toBeNull()
    expect(indexDisagreement({ ...plan, filename: 'EG.pdf' })).toBeNull()
  })

  it.each([
    ['other content stands under the name than it arrived with', { contentHash: 'sha256:bb' }],
    ['its arrival under a name was never recorded', { metadata: null }],
    ['it has two pages, one title block being one page’s', { pageCount: 2 }],
  ])('says nothing where %s', (_case, change) => {
    expect(indexDisagreement({ ...delivered('Plan_Index_B.pdf', 'C'), ...change })).toBeNull()
  })
})
