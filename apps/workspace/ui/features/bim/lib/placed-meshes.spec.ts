import { describe, expect, it } from 'vitest'
import { placedMeshes } from './placed-meshes'

describe('placedMeshes', () => {
  it('leaves out the shape of a type whose occurrences are drawn', () => {
    const wall = { ifcType: 'IfcWall', geometryClass: 0 }
    const layer = { ifcType: 'IfcWall', geometryClass: 3 }
    const roomType = { ifcType: 'IfcSpaceType', geometryClass: 2 }
    expect(placedMeshes([wall, roomType, layer])).toEqual([wall, layer])
  })

  it('keeps a type nothing places, and a mesh that carries no class', () => {
    const library = { ifcType: 'IfcDoorType', geometryClass: 1 }
    const untagged = { ifcType: 'IfcSlab', geometryClass: undefined }
    expect(placedMeshes([library, untagged])).toEqual([library, untagged])
  })
})
