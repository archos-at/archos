// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { FOLD_COUNT_PX, layOutChangeLabels, TOUCH_PX, type LabelLayout, type LabelSpot, type MarkToLay, type PxBox } from './change-mark-layout'

const overlap = (a: PxBox, b: PxBox): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const finger = (box: PxBox): PxBox => {
  const w = Math.max(box.w, TOUCH_PX)
  const h = Math.max(box.h, TOUCH_PX)
  return { x: box.x + box.w / 2 - w / 2, y: box.y + box.h / 2 - h / 2, w, h }
}

const mouse = (box: PxBox): PxBox => ({ x: box.x - 1, y: box.y - 1, w: box.w + 2, h: box.h + 2 })

const withCount = (box: PxBox): PxBox => ({ x: box.x, y: box.y - FOLD_COUNT_PX, w: box.w + FOLD_COUNT_PX, h: box.h + FOLD_COUNT_PX })

const inside = (outer: PxBox, inner: PxBox): boolean =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h

type Reach = { press: (spot: LabelSpot) => PxBox; hit: (box: PxBox) => PxBox }
/** A mouse presses only what is drawn, a fold's count included; a finger takes 44 px, which holds the count. */
const BY_MOUSE: Reach = { press: (spot) => mouse(spot.ids.length > 1 ? withCount(spot.box) : spot.box), hit: mouse }
const BY_FINGER: Reach = { press: (spot) => finger(spot.box), hit: finger }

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
function collisions(layout: LabelLayout, pins: readonly PxBox[], reach: number, { press, hit }: Reach): string[] {
  const found: string[] = []
  layout.spots.forEach((spot, at) => {
    layout.spots.slice(at + 1).forEach((other) => {
      if (overlap(press(spot), press(other))) found.push(`${spot.ids.join('+')} covers ${other.ids.join('+')}`)
    })
    for (const pin of pins) if (overlap(press(spot), hit(pin))) found.push(`${spot.ids.join('+')} covers a pin`)
    for (const [id, patch] of layout.patches) {
      if (!spot.ids.includes(id) && overlap(press(spot), middleOf(patch, reach))) found.push(`${spot.ids.join('+')} covers ${id}`)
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

describe('where a change mark’s label stands', () => {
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
    expect(collisions(layout, [pinBox(PIN_SIX, size)], 20, BY_MOUSE)).toEqual([])
  })

  it('moves words that would cover the neighbour’s words to another side of their patch', () => {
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

  it('on a tablet at sheet zoom folds changes a finger cannot tell apart into one „△“, which keeps a finger’s room from pin 6 and holds its count', () => {
    const size = { width: 400, height: 280 }
    const layout = layOutChangeLabels({ marks: QA_CLUSTER, pins: [PIN_SIX], size, wordy: false, touch: true })

    expect(layout.spots.map((spot) => spot.ids)).toEqual([['dimension', 'lines', 'door']])
    expect(collisions(layout, [pinBox(PIN_SIX, size)], TOUCH_PX, BY_FINGER)).toEqual([])
    const [fold] = layout.spots
    expect(fold!.box.x).toBeGreaterThanOrEqual(0)
    expect(fold!.box.y).toBeGreaterThanOrEqual(0)
    expect(inside(finger(fold!.box), withCount(fold!.box))).toBe(true)
  })

  it('folds into a label held by its right edge at that edge, over the patch it belongs to', () => {
    const twins: MarkToLay[] = ['a', 'b'].map((id) => ({ id, box: { x: 0.9, y: 0.5, w: 0.07, h: 0.04 }, words: '2,30, war 1,20' }))
    const size = { width: 1000, height: 1000 }
    const pins = [
      { x: 0.9, y: 0.56 },
      { x: 0.95, y: 0.56 },
    ]
    const layout = layOutChangeLabels({ marks: twins, pins, size, wordy: true, touch: false })

    expect(layout.spots.map((spot) => [spot.ids, spot.wordy])).toEqual([[['a', 'b'], false]])
    const [fold] = layout.spots
    const patch = layout.patches.get('a')!
    expect(fold!.box.w).toBe(18)
    expect(fold!.box.x + fold!.box.w).toBeCloseTo(patch.x + patch.w)
    expect(fold!.box.x).toBeGreaterThanOrEqual(patch.x)
    expect(collisions(layout, pins.map((pin) => pinBox(pin, size)), 20, BY_MOUSE)).toEqual([])
  })

  it('with a mouse folds no change where the fold’s count would cover a pin, and gives it a „△“ of its own nearby', () => {
    const size = { width: 200, height: 50 }
    const pin = { x: 0.615, y: 0.4 }
    const layout = layOutChangeLabels({
      marks: [
        { id: 'door', box: { x: 0.5, y: 0.6, w: 0, h: 0 }, words: 'Tür' },
        { id: 'window', box: { x: 0.53, y: 0.6, w: 0, h: 0 }, words: 'Fenster' },
      ],
      pins: [pin],
      size,
      wordy: false,
      touch: false,
    })

    expect(layout.spots.map((spot) => spot.ids)).toEqual([['door'], ['window']])
    expect(collisions(layout, [pinBox(pin, size)], 20, BY_MOUSE)).toEqual([])
    const [door] = layout.spots
    expect(overlap(mouse(withCount(door!.box)), mouse(pinBox(pin, size)))).toBe(true)
  })

  it('on touch folds into a worded label inside the finger’s room checked for that label, so the fold keeps clear of a pin beside it', () => {
    const size = { width: 400, height: 100 }
    const pin = { x: 0.9775, y: 0.8 }
    const layout = layOutChangeLabels({
      marks: [
        { id: 'door', box: { x: 0.92, y: 0.6, w: 0, h: 0 }, words: 'Tür 80 → 90 cm' },
        { id: 'lines', box: { x: 0.97, y: 0.88, w: 0, h: 0 }, words: 'Linien neu' },
      ],
      pins: [pin],
      size,
      wordy: true,
      touch: true,
    })

    expect(layout.spots.map((spot) => [spot.ids, spot.wordy])).toEqual([[['door', 'lines'], false]])
    expect(collisions(layout, [pinBox(pin, size)], TOUCH_PX, BY_FINGER)).toEqual([])
    const [fold] = layout.spots
    expect(fold!.box.w).toBe(18)
    expect(fold!.box.x).toBeCloseTo(349)
  })

  it('leaves a change with no free place near it without a label rather than over a pin or in a far fold', () => {
    const size = { width: 400, height: 20 }
    const pin = { x: 0.88, y: 0.9 }
    const layout = layOutChangeLabels({
      marks: [
        { id: 'far', box: { x: 0.05, y: 0, w: 0, h: 0 }, words: 'Tür' },
        { id: 'boxed-in', box: { x: 0.9, y: 0, w: 0, h: 0 }, words: 'Fenster' },
      ],
      pins: [pin],
      size,
      wordy: false,
      touch: false,
    })

    expect(layout.spots.map((spot) => spot.ids)).toEqual([['far']])
    expect(layout.patches.has('boxed-in')).toBe(true)
    expect(collisions(layout, [pinBox(pin, size)], 20, BY_MOUSE)).toEqual([])
  })

  it('gives a change no label, never one off the page, when no place is free and no label stands to fold into', () => {
    const layout = layOutChangeLabels({
      marks: [{ id: 'door', box: { x: 0, y: 0, w: 0, h: 0 }, words: 'Tür' }],
      pins: [],
      size: { width: 20, height: 20 },
      wordy: false,
      touch: false,
    })

    expect(layout.spots).toEqual([])
  })

  it('keeps a label where it stood while that place is still free, though a first place opened again', () => {
    const marks: MarkToLay[] = [{ id: 'door', box: { x: 0.5, y: 0.5, w: 0, h: 0 }, words: 'Tür' }]
    const size = { width: 1000, height: 700 }
    const pinned = layOutChangeLabels({ marks, pins: [{ x: 0.5, y: 0.5 }], size, wordy: false, touch: false })
    expect(pinned.spots[0]!.box).toEqual({ x: 500, y: 364, w: 18, h: 18 })

    const kept = layOutChangeLabels({ marks, pins: [], size, wordy: false, touch: false, previous: pinned })
    const fresh = layOutChangeLabels({ marks, pins: [], size, wordy: false, touch: false })

    expect(kept.spots[0]!.box).toEqual({ x: 500, y: 364, w: 18, h: 18 })
    expect(fresh.spots[0]!.box).toEqual({ x: 500, y: 330, w: 18, h: 18 })
  })

  it('brings the words back on zooming in, though the label stood as „△“ at the same place before', () => {
    const marks: MarkToLay[] = [{ id: 'door', box: { x: 0.5, y: 0.5, w: 0, h: 0 }, words: 'Tür 80 → 90 cm' }]
    const sheet = layOutChangeLabels({ marks, pins: [], size: { width: 1000, height: 700 }, wordy: false, touch: false })
    expect(sheet.spots.map((spot) => spot.wordy)).toEqual([false])

    const zoomedIn = layOutChangeLabels({ marks, pins: [], size: { width: 2000, height: 1400 }, wordy: true, touch: false, previous: sheet })

    expect(zoomedIn.spots.map((spot) => spot.wordy)).toEqual([true])
  })

  it('keeps folded changes folded after a zoom until each has room to spare, so a label does not hop between the two', () => {
    const marks: MarkToLay[] = [
      { id: 'door', box: { x: 0.5, y: 0.5, w: 0, h: 0 }, words: 'Tür' },
      { id: 'window', box: { x: 0.54, y: 0.5, w: 0, h: 0 }, words: 'Fenster' },
    ]
    const pins = [{ x: 0.449, y: 0.5 }]
    const zoomedOut = layOutChangeLabels({ marks, pins, size: { width: 500, height: 500 }, wordy: false, touch: true })
    expect(zoomedOut.spots.map((spot) => spot.ids)).toEqual([['window', 'door']])

    const fresh = layOutChangeLabels({ marks, pins, size: { width: 1000, height: 1000 }, wordy: false, touch: true })
    const zoomedIn = layOutChangeLabels({ marks, pins, size: { width: 1000, height: 1000 }, wordy: false, touch: true, previous: zoomedOut })

    expect(fresh.spots.map((spot) => spot.ids)).toEqual([['door'], ['window']])
    expect(zoomedIn.spots.map((spot) => spot.ids)).toEqual([['window', 'door']])
  })

  it('gives every change its own label above its patch while the page is not measured yet', () => {
    const { spots } = layOutChangeLabels({ marks: QA_CLUSTER, pins: [PIN_SIX], size: { width: 0, height: 0 }, wordy: false, touch: false })

    expect(spots.map((spot) => spot.ids)).toEqual([['dimension'], ['lines'], ['door']])
  })
})
