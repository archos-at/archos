/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { deliveryOf, indexDisagreement } from './index-in-name'

const HASH = 'sha256:aa'
const stored = (name: string, revision: string) => ({
  filename: name,
  arrivedNameIndex: deliveryOf({ name }, HASH).arrivedNameIndex,
  contentHash: HASH,
  pageCount: 1,
  revisionFacts: { revision },
})

describe('indexDisagreement', () => {
  it.each([
    ['House_GF_Index_B.pdf', 'C', 'B', 'C'],
    ['gr_eg_index_b.pdf', 'C', 'b', 'C'],
    ['House GF rev.02.pdf', 'Index 03', '02', '03'],
    ['Rev_2_2024-05-12.pdf', '3', '2', '3'],
    ['House GF (Index B).pdf', 'C', 'B', 'C'],
    ['House GF Index B (12.05.2024).pdf', 'C', 'B', 'C'],
    ['House GF Index B v 12.05.2024 M1-100.pdf', 'C', 'B', 'C'],
    ['House_GF_Index_b_250312.pdf', 'C', 'b', 'C'],
    ['117_House_Ind-B_A1_1zu50.pdf', 'C', 'B', 'C'],
    ['House_Index_B_M50 (1).pdf', 'C', 'B', 'C'],
    ['House_Index_B 2.pdf', 'C', 'B', 'C'],
    ['House_Index_B - Kopie.pdf', 'C', 'B', 'C'],
    ['House_Index_B - Copy (2).pdf', 'C', 'B', 'C'],
    ['House_Index_C.pdf', 'c', null, null],
    ['House_rev_02.pdf', '2', null, null],
    ['House_Index_B.pdf', '3', null, null],
    ['House_Index_B.pdf', 'P01', null, null],
  ])('%s against a title block printing %s reads %s against %s', (name, revision, inName, titleBlock) => {
    expect(indexDisagreement(stored(name, revision))).toEqual(inName && { name, inName, titleBlock })
  })

  it.each([
    'GR_EG_Rev_v_12-05-2024.pdf', 'Grundriss Rev. V. 12.05.2024.pdf', 'GR_Index_u_Legende.pdf', 'GR_Rev_f_Ausfuehrung.pdf', 'Rev_E-Plan_EG.pdf',
    'Index E-Technik EG.pdf', 'Index A-101.pdf', 'Planvergleich_Index_A-B.pdf', 'Vergleich Rev A zu B.pdf', 'Plan_Rev_2_OG.pdf', 'Plan Rev. 1. OG.pdf',
    'GR Index 2. OG.pdf', 'Grundriss Rev 12. Mai.pdf', 'Gewerbepark Ind 2.pdf', 'A-101 B ground floor.pdf', 'House_GF_B.pdf', 'House_final_v2.pdf',
    'House_Index_B_final.pdf', 'House_Index_B_rev_D.pdf', 'House_Reverb.pdf', 'House Rev 12.05.2024.pdf', 'House Index 1 von 3.pdf', 'Index 1 2 3.pdf',
  ])('records nothing for %s, which states no index of its own', (name) => {
    expect(deliveryOf({ name }, HASH)).toEqual({})
  })

  it('reads a name built to stall the reading at once', () => {
    const marks = '_v.111111'.repeat(5_000)

    expect(deliveryOf({ name: `Plan_Index_B${marks}.pdf` }, HASH)).toEqual({ arrivedNameIndex: { index: 'B', contentHash: HASH } })
    expect(deliveryOf({ name: `Plan_Index_B${marks}x.pdf` }, HASH)).toEqual({})
  })

  it('records the stated index with the content and no name, and hands a copy what its source recorded', () => {
    const recorded = { arrivedNameIndex: { index: 'B', contentHash: HASH } }

    expect(deliveryOf({ name: 'Plan_Index_B.pdf' }, HASH)).toEqual(recorded)
    expect(deliveryOf({ name: 'Plan_Index_C.pdf', copyOf: { metadata: recorded } }, HASH)).toEqual(recorded)
    expect(deliveryOf({ name: 'Plan_Index_C.pdf', copyOf: { metadata: null } }, HASH)).toEqual({})
  })

  it('answers the name shown now, and only while it still states the index the content arrived under', () => {
    const plan = stored('Plan_Index_B.pdf', 'C')

    expect(indexDisagreement({ ...plan, displayName: 'EG Index B.pdf' })?.name).toBe('EG Index B.pdf')
    expect(indexDisagreement({ ...plan, displayName: 'EG.pdf' })).toBeNull()
    expect(indexDisagreement({ ...plan, displayName: 'EG Index C.pdf' })).toBeNull()
    expect(indexDisagreement({ ...plan, filename: 'EG.pdf' })).toBeNull()
  })

  it.each([
    ['other content stands under the name than it arrived with', { contentHash: 'sha256:bb' }],
    ['its arrival under a name was never recorded', { arrivedNameIndex: null }],
    ['it has two pages, one title block being one page’s', { pageCount: 2 }],
  ])('says nothing where %s', (_case, change) => {
    expect(indexDisagreement({ ...stored('Plan_Index_B.pdf', 'C'), ...change })).toBeNull()
  })
})
