import { describe, expect, it } from 'vitest'
import { withWholeNames } from './whole-names'
import type { CadChangeRow } from './wire'

const row = (before: string, after: string) => ({ guid: 'A', field: 'Construction_CompositeName', before, after }) as CadChangeRow

describe('the build-up in the title of a change', () => {
  it('is the one that is set, where a shorter name is another one', () => {
    expect(withWholeNames('17 Außenwände auf AW 38 HLZ + 14 WDVS (52 cm)', [row('AW 25', 'AW 38 HLZ + 14 WDVS-oP')])).toBe('17 Außenwände auf AW 38 HLZ + 14 WDVS-oP (52 cm)')
  })

  it('stays as it is when whole, when only a short word for it, or when it names what was there', () => {
    const rows = [row('AW 38 HLZ + 14 WDVS', 'AW 38 HLZ + 14 WDVS-oP')]
    for (const title of ['Auf AW 38 HLZ + 14 WDVS-oP', 'Alle Wände auf AW 38', 'AW 38 HLZ + 14 WDVS ablösen']) expect(withWholeNames(title, rows)).toBe(title)
  })
})
