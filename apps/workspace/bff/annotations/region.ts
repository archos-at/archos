import { boxOfPoints } from './measure-shapes'
import type { AnnotationView } from './types'

const POINT_BOX = 0.08

export function regionAround(place: { page: number; x: number; y: number; w?: number | null; h?: number | null }): {
  page: number
  x: number
  y: number
  w: number
  h: number
} {
  if (place.w && place.h) return { page: place.page, x: place.x, y: place.y, w: place.w, h: place.h }
  const round = (value: number) => Math.round(value * 10_000) / 10_000
  const start = (value: number) => round(Math.min(1 - POINT_BOX, Math.max(0, value - POINT_BOX / 2)))
  return { page: place.page, x: start(place.x), y: start(place.y), w: POINT_BOX, h: POINT_BOX }
}

export function annotationBox(
  annotation: Pick<AnnotationView, 'x' | 'y' | 'w' | 'h' | 'points'>
): [number, number, number, number] {
  if (annotation.points?.length) return boxOfPoints(annotation.points)
  return [annotation.x, annotation.y, annotation.x + (annotation.w ?? 0), annotation.y + (annotation.h ?? 0)]
}

export function markRegion(mark: Pick<AnnotationView, 'page' | 'x' | 'y' | 'w' | 'h' | 'points'>): [number, number, number, number] {
  const [x0, y0, x1, y1] = annotationBox(mark)
  if (x1 > x0 && y1 > y0) return [x0, y0, x1 - x0, y1 - y0]
  const around = regionAround(mark)
  return [around.x, around.y, around.w, around.h]
}
