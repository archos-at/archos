// @vitest-environment node
// @disk-inputs: ../../packages/ifc-spatial-py/tests/fixtures/Ifc4_SampleHouse.ifc
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { makeEntityKey } from '@ifc-lite/drawing-2d'
import { planOpeningsOf, stepArguments } from './plan-openings'

const step = (text: string) => new TextEncoder().encode(text)

describe('stepArguments', () => {
  it('keeps quoted commas and nested lists whole', () => {
    expect(stepArguments("'a,(b',#42,(#1,#2),$,.X.")).toEqual(["'a,(b'", '#42', '(#1,#2)', '$', '.X.'])
  })
})

describe('planOpeningsOf', () => {
  it('reads the door operations of the sample house', () => {
    const house = readFileSync(join(__dirname, '../../../../../../packages/ifc-spatial-py/tests/fixtures/Ifc4_SampleHouse.ifc'))
    const openings = planOpeningsOf(new Uint8Array(house))
    expect(openings.get(makeEntityKey(0, 10993))).toEqual({ operationType: 'DOUBLE_DOOR_SINGLE_SWING' })
    expect(openings.get(makeEntityKey(0, 21827))).toEqual({ operationType: 'SINGLE_SWING_RIGHT' })
  })

  it("takes the type's operation when the door states none, IFC4 type or IFC2x3 style, a semicolon in a name included", () => {
    const openings = planOpeningsOf(
      step(
        [
          "#1=IFCDOOR('a',#9,'D;1',$,$,#5,#6,$,2.1,0.9,.DOOR.,.NOTDEFINED.,$);",
          "#2=IFCDOORTYPE('b',#9,$,$,$,$,$,$,$,.DOOR.,.SINGLE_SWING_LEFT.,.F.,$);",
          "#3=IFCRELDEFINESBYTYPE('c',#9,$,$,(#1,#4),#2);",
          "#4=IFCDOOR('d',#9,'D2',$,$,#5,#6,$,2.1,0.9);",
          "#7=IFCDOOR('e',#9,'D3',$,$,#5,#6,$,2.1,0.9);",
          "#8=IFCDOORSTYLE('f',#9,$,$,$,$,$,$,.DOUBLE_SWING_RIGHT.,.WOOD.,.F.,.F.);",
          "#10=IFCRELDEFINESBYTYPE('g',#9,$,$,(#7),#8);",
          "#12=IFCDOOR('i',#9,$,$,$,#5,#6,$,2.1,0.9,.DOOR.,.NOTDEFINED.,$);",
          "#11=IFCWINDOW('h',#9,$,$,$,#5,#6,$,1.2,1.0,.WINDOW.,.DOUBLE_PANEL_VERTICAL.,$);",
        ].join('\n')
      ),
      2
    )
    expect(openings.get(makeEntityKey(2, 4))).toEqual({ operationType: 'SINGLE_SWING_LEFT' })
    expect(openings.get(makeEntityKey(2, 7))).toEqual({ operationType: 'DOUBLE_SWING_RIGHT' })
    expect(openings.get(makeEntityKey(2, 11))).toEqual({ partitioningType: 'DOUBLE_PANEL_VERTICAL' })
    expect(openings.get(makeEntityKey(2, 1))).toEqual({ operationType: 'SINGLE_SWING_LEFT' })
    expect(openings.has(makeEntityKey(2, 12))).toBe(false)
  })
})
