import { describe, expect, it } from 'vitest'
import { layOutChangeLabels, TOUCH_PX, type LabelLayout, type MarkToLay, type PxBox } from './change-mark-layout'

const overlap = (a: PxBox, b: PxBox): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const finger = (box: PxBox): PxBox => {
  const w = Math.max(box.w, TOUCH_PX)
  const h = Math.max(box.h, TOUCH_PX)
  return { x: box.x + box.w / 2 - w / 2, y: box.y + box.h / 2 - h / 2, w, h }
}

const middleOf = (patch: PxBox, size: number): PxBox => {
  const w = Math.min(patch.w, size)
  const h = Math.min(patch.h, size)
  return { x: patch.x + patch.w / 2 - w / 2, y: patch.y + patch.h / 2 - h / 2, w, h }
}

const pinBox = (pin: { x: number; y: number }, size: { width: number; height: number }): PxBox => ({
  x: pin.x * size.width,
  y: pin.y * size.height - 24,
  w: 24,
  h: 24,
})

/** What a person sees go wrong when two labels, a label and a pin, or a label and another change's middle take one place. */
function collisions(layout: LabelLayout, pins: readonly PxBox[], reach: number, hit: (box: PxBox) => PxBox): string[] {
  const found: string[] = []
  layout.spots.forEach((spot, at) => {
    layout.spots.slice(at + 1).forEach((other) => {
      if (overlap(hit(spot.box), hit(other.box))) found.push(`${spot.ids.join('+')} covers ${other.ids.join('+')}`)
    })
    for (const pin of pins) if (overlap(hit(spot.box), hit(pin))) found.push(`${spot.ids.join('+')} covers a pin`)
    for (const [id, patch] of layout.patches) {
      if (!spot.ids.includes(id) && overlap(hit(spot.box), middleOf(patch, reach))) found.push(`${spot.ids.join('+')} covers ${id}`)
    }
  })
  return found
}

const QA_CLUSTER: MarkToLay[] = [
  { id: 'dimension', box: { x: 0.3, y: 0.4, w: 0.02, h: 0.02 }, words: '2,30, war 1,20' },
  { id: 'lines', box: { x: 0.33, y: 0.41, w: 0.02, h: 0.02 }, words: 'Linien neu' },
  { id: 'door', box: { x: 0.31, y: 0.44, w: 0.02, h: 0.02 }, words: 'Um 1,1 m verschoben' },
]
const PIN_SIX = { x: 0.36, y: 0.47 }

describe('where a change mark\'s label stands', () => {
  it('takes the place above its patch, at its left edge, where nothing else is', () => {
    const { spots } = layOutChangeLabels({
      marks: [{ id: 'door', box: { x: 0.5, y: 0.5, w: 0, h: 0 }, words: 'Tür 80 → 90 cm' }],
      pins: [],
      size: { width: 1000, height: 700 },
      wordy: false,
      touch: false,
    })

    expect(spots).toEqual([{ ids: ['door'], box: { x: 500, y: 330, w: 18, h: 18 }, wordy: false }])
  })

  it('at 200 % gives each of three neighbouring changes its own label, clear of each other, of pin 6 and of the other patches', () => {
    const size = { width: 2000, height: 1400 }
    const layout = layOutChangeLabels({ marks: QA_CLUSTER, pins: [PIN_SIX], size, wordy: false, touch: false })

    expect(layout.spots.map((spot) => spot.ids)).toEqual([['dimension'], ['lines'], ['door']])
    const pointer = (box: PxBox): PxBox => ({ x: box.x - 1, y: box.y - 1, w: box.w + 2, h: box.h + 2 })
    expect(collisions(layout, [pinBox(PIN_SIX, size)], 20, pointer)).toEqual([])
  })

  it('moves words that would cover the neighbour\'s words to another side of their patch', () => {
    const size = { width: 1400, height: 1000 }
    const layout = layOutChangeLabels({
      marks: [
        { id: 'dimension', box: { x: 0.3, y: 0.4, w: 0.02, h: 0.012 }, words: '2,30, war 1,20' },
        { id: 'lines', box: { x: 0.32, y: 0.4, w: 0.02, h: 0.012 }, words: 'Linien neu' },
      ],
      pins: [],
      size,
      wordy: true,
      touch: false,
    })

    expect(layout.spots.map((spot) => [spot.ids, spot.wordy])).toEqual([
      [['dimension'], true],
      [['lines'], true],
    ])
    const [dimension, lines] = layout.spots
    expect(overlap(dimension!.box, lines!.box)).toBe(false)
    expect(lines!.box.y).toBeGreaterThan(layout.patches.get('lines')!.y)
  })

  it('on a tablet at sheet zoom folds changes a finger cannot tell apart into one „△", which keeps a finger\'s room from pin 6', () => {
    const size = { width: 400, height: 280 }
    const layout = layOutChangeLabels({ marks: QA_CLUSTER, pins: [PIN_SIX], size, wordy: false, touch: true })

    expect(layout.spots.map((spot) => spot.ids)).toEqual([['dimension', 'lines', 'door']])
    expect(collisions(layout, [pinBox(PIN_SIX, size)], TOUCH_PX, finger)).toEqual([])
    const [fold] = layout.spots
    expect(fold!.box.x).toBeGreaterThanOrEqual(0)
    expect(fold!.box.y).toBeGreaterThanOrEqual(0)
  })

  it('gives every change its own label above its patch while the page is not measured yet', () => {
    const { spots } = layOutChangeLabels({ marks: QA_CLUSTER, pins: [PIN_SIX], size: { width: 0, height: 0 }, wordy: false, touch: false })

    expect(spots.map((spot) => spot.ids)).toEqual([['dimension'], ['lines'], ['door']])
  })
})
