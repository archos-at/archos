/** Pins closer than this on screen cover each other's number. */
export const STACK_PX = 20

interface Placed {
  id: string
  number: number
  x: number
  y: number
}

/** Neighbours that would cover each other become one stack, led by its lowest number; what is kept apart never stacks. */
export function pinStacks<T extends Placed>(
  pins: readonly T[],
  size: { width: number; height: number },
  apart: ReadonlySet<string>
): { stacks: T[][]; stacked: ReadonlySet<string> } {
  if (size.width <= 0 || size.height <= 0) return { stacks: [], stacked: new Set() }
  const groups: T[][] = []
  for (const pin of [...pins].sort((a, b) => a.number - b.number)) {
    if (apart.has(pin.id)) continue
    const near = groups.find(([lead]) => Math.hypot((lead.x - pin.x) * size.width, (lead.y - pin.y) * size.height) < STACK_PX)
    if (near) near.push(pin)
    else groups.push([pin])
  }
  const stacks = groups.filter((group) => group.length > 1)
  return { stacks, stacked: new Set(stacks.flat().map((pin) => pin.id)) }
}
