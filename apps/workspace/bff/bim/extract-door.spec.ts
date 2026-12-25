/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { extractIfcModel } from './extract'

const ifc = (...lines: string[]): ArrayBuffer =>
  new TextEncoder().encode(
    ["ISO-10303-21;", 'HEADER;', "FILE_DESCRIPTION((''),'2;1');", "FILE_NAME('d.ifc','',(''),(''),'','','');", "FILE_SCHEMA(('IFC4'));", 'ENDSEC;', 'DATA;', ...lines, 'ENDSEC;', 'END-ISO-10303-21;'].join('\n'),
  ).buffer as ArrayBuffer

describe('what a door’s passage width follows from', () => {
  it('is read off the door, its type and its lining', async () => {
    const model = await extractIfcModel(
      ifc(
        "#1=IFCDOOR('1hOpnLZyf0pPZxw0TQm9aa',$,'T1',$,$,$,$,$,2.01,0.885,.DOOR.,$,$);",
        "#2=IFCDOORLININGPROPERTIES('2hOpnLZyf0pPZxw0TQm9aa',$,'Zarge',$,0.1,0.05,$,$,$,$,0.,$,$,$,$,$,$);",
        "#3=IFCDOORTYPE('3hOpnLZyf0pPZxw0TQm9aa',$,'Typ',$,$,(#2),$,$,$,.DOOR.,.SINGLE_SWING_LEFT.,$,$);",
        "#4=IFCRELDEFINESBYTYPE('4hOpnLZyf0pPZxw0TQm9aa',$,$,$,(#1),#3);",
      ),
      'd.ifc',
    )
    expect(model.elements[0]?.properties).toMatchObject({
      IfcDoor: { OverallWidth: 0.885 },
      IfcDoorType: { OperationType: 'SINGLE_SWING_LEFT' },
      IfcDoorLiningProperties: { LiningThickness: 0.05 },
    })
  })

  it('says how many leaves move, how many are fixed and what share the moving one takes', async () => {
    const panel = (id: number, operation: string, ratio: string) =>
      `#${id}=IFCDOORPANELPROPERTIES('${id}hOpnLZyf0pPZxw0TQm9aa',$,'P',$,0.04,.${operation}.,${ratio},.NOTDEFINED.,$);`
    const model = await extractIfcModel(
      ifc(
        "#1=IFCDOOR('1hOpnLZyf0pPZxw0TQm9aa',$,'T1',$,$,$,$,$,2.01,1.3,.DOOR.,$,$);",
        panel(5, 'SWINGING', '0.7'),
        panel(6, 'FIXEDPANEL', '0.3'),
        "#3=IFCDOORTYPE('3hOpnLZyf0pPZxw0TQm9aa',$,'Typ',$,$,(#5,#6),$,$,$,.DOOR.,.SINGLE_SWING_LEFT.,$,$);",
        "#4=IFCRELDEFINESBYTYPE('4hOpnLZyf0pPZxw0TQm9aa',$,$,$,(#1),#3);",
      ),
      'd.ifc',
    )
    expect(model.elements[0]?.properties.IfcDoorPanelProperties).toEqual({
      SwingingPanels: 1,
      FixedPanels: 1,
      PanelWidth: 0.7,
    })
  })
})
