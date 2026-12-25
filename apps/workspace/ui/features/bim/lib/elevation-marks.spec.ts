// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { axesOnScreen, heightLabel, levelsOnScreen, looksLevel } from './elevation-marks'
import type { Vec3 } from './viewpoint'

const lookingNorth = ({ x, y }: Vec3) => ({ x: 100 + x * 10, y: 200 - y * 10 })
const box = { min: { x: -5, y: 0, z: -4 }, max: { x: 5, y: 6, z: 4 } }

describe('looksLevel', () => {
  it('holds for an elevation and fails for the Grundriss and a tilted 3D view', () => {
    expect(looksLevel({ position: { x: 0, y: 2, z: 20 }, target: { x: 0, y: 2, z: 0 }, up: { x: 0, y: 1, z: 0 } })).toBe(true)
    expect(looksLevel({ position: { x: 0, y: 20, z: 0 }, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: -1 } })).toBe(false)
    expect(looksLevel({ position: { x: 10, y: 10, z: 10 }, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } })).toBe(false)
  })
})

describe('heightLabel', () => {
  it('writes heights the way an elevation does', () => {
    expect(heightLabel(0, 'de')).toBe('±0,00')
    expect(heightLabel(2.8, 'de')).toBe('+2,80')
    expect(heightLabel(-1.2, 'en')).toBe('−1.20')
    expect(heightLabel(-0.001, 'de')).toBe('±0,00')
  })
})

describe('levelsOnScreen', () => {
  it('draws each storey across the model at its height above the storey base', () => {
    const levels = levelsOnScreen(
      [
        { name: 'OG', elevation: 3 },
        { name: 'EG', elevation: 0 },
        { name: 'Ohne Höhe', elevation: null },
      ],
      0.5,
      box,
      lookingNorth,
      'de'
    )
    expect(levels).toEqual([
      { name: 'OG', height: '+3,00', y: 165, left: 50, right: 150 },
      { name: 'EG', height: '±0,00', y: 195, left: 50, right: 150 },
    ])
  })
})

describe('axesOnScreen', () => {
  it('stands the axes the view looks along through the model height and skips the others', () => {
    const along = { tag: '1', start: { x: 2, y: 0, z: -4 }, end: { x: 2, y: 0, z: 4 } }
    const across = { tag: 'A', start: { x: -5, y: 0, z: 1 }, end: { x: 5, y: 0, z: 1 } }
    expect(axesOnScreen([along, across], box, lookingNorth)).toEqual([{ tag: '1', x: 120, top: 140, bottom: 200 }])
  })
})
