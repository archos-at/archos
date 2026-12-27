import { DRAWING_UNITS } from '@/lib/plan-drawings/wire'

type Skeleton = Record<string, unknown>

const scaled = (value: unknown, by: number): unknown => (typeof value === 'number' ? value * by : value)

/** A skeleton written in shares of the page, in the scene's own unit, the page width; its seed keeps its hand the same at every look. */
export function onPage(skeleton: Skeleton, aspect: number, index: number): Skeleton {
  const { points } = skeleton
  return {
    ...skeleton,
    y: scaled(skeleton.y, aspect),
    ...('height' in skeleton && { height: scaled(skeleton.height, aspect) }),
    ...(Array.isArray(points) && { points: (points as [number, number][]).map(([x, y]) => [x, y * aspect]) }),
    seed: index + 1,
  }
}

export interface PageView {
  left: number
  top: number
  width: number
}

export const zoomOf = (page: PageView): number => page.width / DRAWING_UNITS

/** Where Excalidraw has to stand for its scene to lie on the page. */
export const scrollOn = (page: PageView): { zoom: number; scrollX: number; scrollY: number } => {
  const zoom = zoomOf(page)
  return { zoom, scrollX: page.left / zoom, scrollY: page.top / zoom }
}

/** What moves a canvas painted for one place of the page to another, until it is painted again. */
export function carriedTo(painted: PageView, now: PageView): string {
  const scale = now.width / painted.width
  return `matrix(${scale}, 0, 0, ${scale}, ${now.left - painted.left * scale}, ${now.top - painted.top * scale})`
}

export const samePlace = (a: PageView | null, b: PageView): boolean => a !== null && a.left === b.left && a.top === b.top && a.width === b.width

export const standing = <T extends { readonly isDeleted?: boolean }>(elements: readonly T[]): T[] => elements.filter((element) => !element.isDeleted)
