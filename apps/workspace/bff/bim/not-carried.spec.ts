/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { NOT_CARRIED, askOnlyForCarried, notCarriedBy, notCarriedCaveat, notCarriedOption } from './not-carried'
import { missingPropertyShoppingList } from './reading-summary'
import { readBimSubjects } from './readings'
import { element } from './readings.fixtures'

const written = { description: ['ViewDefinition [ReferenceView_V1.2]', notCarriedOption(NOT_CARRIED)] }

describe('a file that says what it does not carry', () => {
  it('is read back as it was written, and an ordinary export says nothing', () => {
    expect(notCarriedBy(written)).toEqual([...NOT_CARRIED])
    expect(notCarriedBy({ description: ['ViewDefinition [CoordinationView]'] })).toEqual([])
    expect(notCarriedBy(null)).toEqual([])
    expect(notCarriedCaveat([])).toBeNull()
  })

  it('leaves a door without a width unread, without asking anyone to enter it', () => {
    const doors = readBimSubjects([element({ ifcType: 'IfcDoor' })], {}).filter(({ missing }) => missing.some(({ path }) => path.endsWith('ClearWidth')))
    expect(doors).not.toHaveLength(0)
    const told = askOnlyForCarried(doors, notCarriedBy(written))
    expect(told.map(({ unread }) => unread)).toEqual(doors.map(({ unread }) => unread))
    expect(missingPropertyShoppingList(told)).toEqual([])
    expect(told[0].unknowns[0].reading).toContain('überträgt diesen Wert nicht')
    expect(askOnlyForCarried(doors, [])).toEqual(doors)
  })

  it('still asks for a fire rating nobody entered, since the file would carry it', () => {
    const rated = { path: 'Pset_DoorCommon.FireRating', elements: 3 }
    const [first] = readBimSubjects([element({ ifcType: 'IfcDoor' })], {})
    expect(askOnlyForCarried([{ ...first, missing: [rated] }], [...NOT_CARRIED])[0].missing).toEqual([rated])
  })
})
