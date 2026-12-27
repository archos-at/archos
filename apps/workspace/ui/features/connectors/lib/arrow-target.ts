export type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

interface Reach {
  start: number
  end: number
  low: number
  high: number
}

/** Each arrow key turns the page so that its direction is towards larger numbers. */
const TOWARDS = {
  ArrowDown: ({ left, right, top, bottom }: Box): Reach => ({ start: top, end: bottom, low: left, high: right }),
  ArrowUp: ({ left, right, top, bottom }: Box): Reach => ({ start: -bottom, end: -top, low: left, high: right }),
  ArrowRight: ({ left, right, top, bottom }: Box): Reach => ({ start: left, end: right, low: top, high: bottom }),
  ArrowLeft: ({ left, right, top, bottom }: Box): Reach => ({ start: -right, end: -left, low: top, high: bottom }),
} as const

export type ArrowKey = keyof typeof TOWARDS

export const isArrowKey = (key: string): key is ArrowKey => Object.hasOwn(TOWARDS, key)

const ROUNDING = 1
const SIDEWAYS_WEIGHT = 2

const middle = ({ low, high }: Reach): number => (low + high) / 2

/** Which box the arrow key leads to: one straight ahead before one to the side, null at the edge. */
export function arrowTarget(from: Box, boxes: readonly Box[], key: ArrowKey): number | null {
  const origin = TOWARDS[key](from)
  const [nearest] = boxes
    .map((box, index) => ({ index, reach: TOWARDS[key](box) }))
    .filter(({ reach }) => reach.start >= origin.end - ROUNDING)
    .map(({ index, reach }) => ({
      index,
      aside: reach.low >= origin.high || reach.high <= origin.low,
      distance: reach.start - origin.end + SIDEWAYS_WEIGHT * Math.abs(middle(reach) - middle(origin)),
    }))
    .sort((a, b) => Number(a.aside) - Number(b.aside) || a.distance - b.distance)
  return nearest?.index ?? null
}
