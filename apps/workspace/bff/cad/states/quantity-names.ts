type Measure = 'IfcQuantityLength' | 'IfcQuantityArea' | 'IfcQuantityVolume' | 'IfcQuantityCount'
type Naming = Readonly<Record<string, readonly [name: string, measure: Measure]>>

const VOLUME: Naming = { volume: ['NetVolume', 'IfcQuantityVolume'] }

const FLAT: Naming = {
  ...VOLUME,
  topSurface: ['NetArea', 'IfcQuantityArea'],
  perimeter: ['Perimeter', 'IfcQuantityLength'],
  thickness: ['Width', 'IfcQuantityLength'],
}

const BY_TYPE: Readonly<Record<string, Naming>> = {
  Wall: {
    ...VOLUME,
    length: ['Length', 'IfcQuantityLength'],
    maxHeight: ['Height', 'IfcQuantityLength'],
    thickness: ['Width', 'IfcQuantityLength'],
    area: ['NetFootprintArea', 'IfcQuantityArea'],
  },
  Slab: FLAT,
  Roof: FLAT,
  Column: {
    coreVolume: ['NetVolume', 'IfcQuantityVolume'],
    maxHeight: ['Length', 'IfcQuantityLength'],
    crossSectionAreaCutBegin: ['CrossSectionArea', 'IfcQuantityArea'],
  },
  Beam: {
    ...VOLUME,
    leftLength: ['Length', 'IfcQuantityLength'],
    crossSectionAreaCutBegin: ['CrossSectionArea', 'IfcQuantityArea'],
  },
  Zone: {
    ...VOLUME,
    netArea: ['NetFloorArea', 'IfcQuantityArea'],
    height: ['Height', 'IfcQuantityLength'],
    netPerimeter: ['NetPerimeter', 'IfcQuantityLength'],
  },
  Morph: VOLUME,
  Stair: { height: ['Height', 'IfcQuantityLength'] },
}

export interface NamedQuantity {
  name: string
  measure: Measure
  value: number
}

/** Gross walls and the sizes of doors and windows are left out: compared 2026-12-22, an export computes them differently. */
export function namedQuantities(type: string, quantities: Readonly<Record<string, number>>): NamedQuantity[] {
  return Object.entries(BY_TYPE[type] ?? {}).flatMap(([key, [name, measure]]) => {
    const value = quantities[key]
    return value === undefined ? [] : [{ name, measure, value }]
  })
}
