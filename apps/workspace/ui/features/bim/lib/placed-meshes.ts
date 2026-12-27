import type { MeshData } from '@ifc-lite/geometry'
import { GEOM_CLASS_INSTANCED_TYPE, geometryClassOf } from '@ifc-lite/geometry/geometry-class'

/** What stands in the building: a type's own shape repeats its occurrences, and a room type's would fill every cut black. */
export const placedMeshes = <T extends Pick<MeshData, 'geometryClass'>>(meshes: readonly T[]): T[] =>
  meshes.filter((mesh) => geometryClassOf(mesh) !== GEOM_CLASS_INSTANCED_TYPE)
