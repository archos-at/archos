import { describe, expect, test } from 'bun:test'
import { classify, EXAMPLE_BUILDING, type Building } from './building-class'
import { cornerOf, edgesOf, lengthOf, resized, sizeAt, STAGE, zonesOf } from './class-landscape'

const house = EXAMPLE_BUILDING
const block: Building = { ...house, position: 'attached', accessThreeSides: false, dwellings: 9, businesses: 1 }

describe('the ground a building stands on', () => {
  test.each([[8, 1], [16, 2], [30, 3], [24.5, 4], [40, 9]])('the zone under its corner is its class, %d m with %d storeys', (length, storeys) => {
    const building = resized(block, length, storeys)
    const zone = zonesOf(building, 60).find((candidate) => candidate.storey === storeys && candidate.from < length && length <= candidate.to)
    expect(zone?.id).toBe(classify(building))
  })

  test('every storey is covered without a gap', () => {
    const zones = zonesOf(house, 60)
    for (let storey = 1; storey <= 9; storey += 1) {
      const own = zones.filter((zone) => zone.storey === storey)
      expect(own[0].from).toBe(0)
      expect(own.at(-1)?.to).toBe(60)
      own.slice(1).forEach((zone, i) => expect(zone.from).toBe(own[i].to))
    }
  })
})

describe('pulling the corner', () => {
  test('the corner lies where it was pulled to', () => {
    const pulled = sizeAt(block, STAGE, 700, 300)
    const corner = cornerOf(pulled, STAGE)
    expect(Math.abs(corner.x - 700)).toBeLessThan(10)
    expect(sizeAt(pulled, STAGE, corner.x, corner.y)).toEqual(pulled)
  })

  test('a building stays a building', () => {
    const smallest = sizeAt(block, STAGE, -50, 9999)
    expect(smallest.storeys).toBe(1)
    expect(lengthOf(smallest)).toBe(6)
  })
})

describe('what is next to the class', () => {
  test('names the class one storey away', () => {
    const building = resized(block, 26, 4)
    expect(classify(building)).toBe('GK4')
    expect(edgesOf(building)).toContainEqual({ way: 'higher', id: 'GK5', length: 26 })
    expect(edgesOf(building)).toContainEqual({ way: 'lower', id: 'GK3', length: 26 })
  })

  test('names the length at which a detached house leaves its class', () => {
    const building = resized(house, 12, 2)
    expect(classify(building)).toBe('GK1')
    const longer = edgesOf(building).find((edge) => edge.way === 'longer')!
    expect(classify(resized(building, longer.length, 2))).toBe(longer.id)
    expect(classify(resized(building, longer.length - 0.5, 2))).toBe('GK1')
  })
})
