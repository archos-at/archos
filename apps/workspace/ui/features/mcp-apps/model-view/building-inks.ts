import type { ShapeElement } from '@/lib/bim/model-shape-wire'
import type { Ink } from './building'
import type { NamedElement, Standing } from './model-of-result'

export interface Inks {
  clay: Ink
  ghost: Ink
  glass: Ink
  ghostGlass: Ink
  line: Ink
  marks: Record<Standing, Ink>
}

const NOTHING: Ink = [0, 0, 0, 0]
const ROOM_SOLIDITY = 150

const LIGHT = { clay: [244, 241, 235, 255], ghost: [214, 209, 200, 34], glass: [168, 194, 206, 92], ghostGlass: [168, 194, 206, 20], line: [40, 38, 36, 255] } as const
const DARK = { clay: [124, 120, 114, 255], ghost: [150, 146, 140, 34], glass: [120, 160, 180, 92], ghostGlass: [120, 160, 180, 20], line: [18, 17, 16, 255] } as const

export const MARK_INKS: Record<Standing, Ink> = { fail: [203, 62, 50, 255], unknown: [222, 160, 48, 255], shown: [58, 112, 186, 255] }

export const readInks = (dark: boolean): Inks => ({ ...(dark ? DARK : LIGHT), marks: MARK_INKS })

export const cssOf = ([r, g, b]: Ink): string => `rgb(${r} ${g} ${b})`

interface Shown {
  marked: ReadonlyMap<string, NamedElement>
  picked: string | null
  /** A cut opens the building, so nothing has to be seen through. */
  cut: boolean
}

/** Marked elements in full colour inside a building one sees through; a room is a tint, and only when the answer names it. */
export function inkOf(element: Pick<ShapeElement, 'globalId' | 'ifcType' | 'glass'>, inks: Inks, { marked, picked, cut }: Shown): Ink {
  const id = element.globalId ?? ''
  const mark = marked.get(id)
  const room = element.ifcType === 'IfcSpace'
  if (mark || (picked !== null && picked === id)) {
    const ink = inks.marks[mark?.standing ?? 'shown']
    const beside = picked !== null && picked !== id
    if (room) return withSolidity(ink, beside ? 60 : ROOM_SOLIDITY)
    return beside ? paler(ink, inks.clay) : ink
  }
  if (room) return NOTHING
  const through = !cut && (marked.size > 0 || picked !== null)
  if (element.glass) return through ? inks.ghostGlass : inks.glass
  return through ? inks.ghost : inks.clay
}

const paler = (ink: Ink, clay: Ink): Ink => [0, 1, 2, 3].map((at) => Math.round((ink[at]! + clay[at]!) / 2)) as unknown as Ink

const withSolidity = ([r, g, b]: Ink, solidity: number): Ink => [r, g, b, solidity]
