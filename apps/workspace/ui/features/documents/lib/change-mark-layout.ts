export interface PxBox {
  x: number
  y: number
  w: number
  h: number
}

type Share = { x: number; y: number; w: number; h: number }

export const PATCH_MIN_PX = 12
export const TOUCH_PX = 44
const POINTER_REACH_PX = 20
export const LABEL_H_PX = 18
const SHORT_W_PX = 18
const GAP_PX = 2
const POINTER_CLEARANCE_PX = 2
const CHAR_PX = 6.6
const LABEL_PAD_PX = 10
export const LABEL_MAX_W_PX = 256
const PIN_ABOVE_POINT_PX = 24
const FOLD_REACH_PX = { pointer: 48, touch: 88 }

export interface MarkToLay {
  id: string
  box: Share
  words: string
}

/** Where one label stands; more than one id is a fold, one „△“ for changes too close to label apart. */
export interface LabelSpot {
  ids: string[]
  box: PxBox
  wordy: boolean
}

export interface LabelLayout {
  spots: LabelSpot[]
  patches: Map<string, PxBox>
}

const overlap = (a: PxBox, b: PxBox): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

const middle = (box: PxBox): { x: number; y: number } => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })

const around = (box: PxBox, size: number): PxBox => {
  const w = Math.max(box.w, size)
  const h = Math.max(box.h, size)
  const { x, y } = middle(box)
  return { x: x - w / 2, y: y - h / 2, w, h }
}

const core = (box: PxBox, size: number): PxBox => {
  const w = Math.min(box.w, size)
  const h = Math.min(box.h, size)
  const { x, y } = middle(box)
  return { x: x - w / 2, y: y - h / 2, w, h }
}

export const patchPx = (box: Share, size: { width: number; height: number }): PxBox => ({
  x: box.x * size.width,
  y: box.y * size.height,
  w: Math.max(box.w * size.width, PATCH_MIN_PX),
  h: Math.max(box.h * size.height, PATCH_MIN_PX),
})

export const wordsWidth = (words: string): number =>
  Math.min(LABEL_MAX_W_PX, Math.ceil(LABEL_PAD_PX + (words.length + 2) * CHAR_PX))

const slotsBeside = (patch: PxBox, w: number): PxBox[] => {
  const h = LABEL_H_PX
  const above = patch.y - h - GAP_PX
  const below = patch.y + patch.h + GAP_PX
  const right = patch.x + patch.w - w
  return [
    { x: patch.x, y: above, w, h },
    { x: right, y: above, w, h },
    { x: patch.x, y: below, w, h },
    { x: right, y: below, w, h },
    { x: patch.x - w - GAP_PX, y: patch.y, w, h },
    { x: patch.x + patch.w + GAP_PX, y: patch.y, w, h },
  ]
}

/** Each label beside its patch, clear of other labels, pins and patch middles (a finger's room on touch); else „△“; else a fold. */
export function layOutChangeLabels({
  marks,
  pins,
  size,
  wordy,
  touch,
}: {
  marks: readonly MarkToLay[]
  pins: readonly { x: number; y: number }[]
  size: { width: number; height: number }
  wordy: boolean
  touch: boolean
}): LabelLayout {
  const laid = marks.map((mark) => ({ id: mark.id, words: mark.words, patch: patchPx(mark.box, size) }))
  const patches = new Map(laid.map((one) => [one.id, one.patch]))
  if (size.width <= 0) {
    return { patches, spots: laid.map((one) => ({ ids: [one.id], box: slotsBeside(one.patch, SHORT_W_PX)[0], wordy: false })) }
  }
  const reach = touch ? TOUCH_PX : POINTER_REACH_PX
  const clear = POINTER_CLEARANCE_PX
  const hit = (box: PxBox): PxBox => (touch ? around(box, TOUCH_PX) : { x: box.x - clear, y: box.y - clear, w: box.w + 2 * clear, h: box.h + 2 * clear })
  const pinHits = pins.map((pin) =>
    hit({ x: pin.x * size.width, y: pin.y * size.height - PIN_ABOVE_POINT_PX, w: PIN_ABOVE_POINT_PX, h: PIN_ABOVE_POINT_PX })
  )
  const middles = laid.map((one) => ({ id: one.id, kept: core(one.patch, reach) }))
  const bottom = size.height > 0 ? size.height : Number.POSITIVE_INFINITY
  const onPage = (box: PxBox): boolean => box.x >= 0 && box.y >= 0 && box.x + box.w <= size.width && box.y + box.h <= bottom

  const spots: LabelSpot[] = []
  const blocked = (id: string, box: PxBox): number => {
    const area = hit(box)
    let covered = 0
    for (const pin of pinHits) covered += overlap(area, pin)
    for (const other of middles) if (other.id !== id) covered += overlap(area, other.kept)
    for (const spot of spots) covered += overlap(area, hit(spot.box))
    return covered
  }
  const free = (id: string, box: PxBox): boolean => onPage(box) && blocked(id, box) === 0

  const unplaced: typeof laid = []
  for (const one of laid) {
    const widths = wordy ? [wordsWidth(one.words), SHORT_W_PX] : [SHORT_W_PX]
    const found = widths
      .map((w) => ({ w, box: slotsBeside(one.patch, w).find((slot) => free(one.id, slot)) }))
      .find((tried) => tried.box !== undefined)
    if (found?.box) spots.push({ ids: [one.id], box: found.box, wordy: found.w !== SHORT_W_PX })
    else unplaced.push(one)
  }

  const foldReach = touch ? FOLD_REACH_PX.touch : FOLD_REACH_PX.pointer
  const offPatch = (one: (typeof laid)[number]): PxBox | undefined => {
    const from = middle(one.patch)
    const step = reach / 2
    const rings = Math.floor(foldReach / step)
    const tried: { box: PxBox; distance: number }[] = []
    for (let dx = -rings; dx <= rings; dx++) {
      for (let dy = -rings; dy <= rings; dy++) {
        const distance = Math.hypot(dx * step, dy * step)
        if (distance === 0 || distance > foldReach) continue
        tried.push({ box: { x: from.x + dx * step - SHORT_W_PX / 2, y: from.y + dy * step - LABEL_H_PX / 2, w: SHORT_W_PX, h: LABEL_H_PX }, distance })
      }
    }
    return tried.sort((a, b) => a.distance - b.distance).find((spot) => free(one.id, spot.box))?.box
  }
  for (const one of unplaced) {
    const from = middle(one.patch)
    const nearest = spots
      .map((spot) => ({ spot, distance: Math.hypot(middle(spot.box).x - from.x, middle(spot.box).y - from.y) }))
      .filter((near) => near.distance <= foldReach)
      .sort((a, b) => a.distance - b.distance)[0]
    if (nearest) {
      const { spot } = nearest
      spot.ids.push(one.id)
      spot.box = { ...spot.box, w: SHORT_W_PX }
      spot.wordy = false
      continue
    }
    const slots = slotsBeside(one.patch, SHORT_W_PX)
    const best = offPatch(one) ?? slots.filter(onPage).sort((a, b) => blocked(one.id, a) - blocked(one.id, b))[0] ?? slots[0]
    spots.push({ ids: [one.id], box: best, wordy: false })
  }
  return { spots, patches }
}
