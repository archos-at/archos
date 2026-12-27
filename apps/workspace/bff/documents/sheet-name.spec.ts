// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { sharedSheetName } from './sheet-name'

describe('sharedSheetName', () => {
  it('names the plan both Fassungen are of, without what tells them apart', () => {
    expect(sharedSheetName('Grundriss_1OG_B.pdf', 'Grundriss_1OG_C.pdf')).toBe('Grundriss 1OG')
    expect(sharedSheetName('EG_Grundriss_Index_C.pdf', 'EG_Grundriss_Index_D.pdf')).toBe('EG Grundriss')
    expect(sharedSheetName('Schnitt A-A rev3.pdf', 'Schnitt A-A rev4.pdf')).toBe('Schnitt A-A')
  })

  it('never cuts a word in half', () => {
    expect(sharedSheetName('Ansicht_Nord_v12.pdf', 'Ansicht_Nord_v13.pdf')).toBe('Ansicht Nord')
    expect(sharedSheetName('Lageplan.pdf', 'Lagerhalle.pdf')).toBeNull()
  })

  it('keeps a long name whole up to where the Fassungen differ', () => {
    expect(
      sharedSheetName(
        'Wohnanlage-Schlosspark_Haus-B_Grundriss_1OG_Index_B_2026-09-14.pdf',
        'Wohnanlage-Schlosspark_Haus-B_Grundriss_1OG_Index_C_2026-10-02.pdf',
      ),
    ).toBe('Wohnanlage-Schlosspark Haus-B Grundriss 1OG')
  })

  it('has no name for files that share nothing, or a missing one', () => {
    expect(sharedSheetName('A.pdf', 'B.pdf')).toBeNull()
    expect(sharedSheetName(null, 'Grundriss.pdf')).toBeNull()
  })
})
